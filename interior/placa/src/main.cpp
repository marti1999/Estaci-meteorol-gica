// Temperatura i humitat interiors: M5Stack NanoC6 + unitat ENV III (sensor SHT30, port Grove).
// Mesura cada minut i ho envia cada 5. Si no hi ha connexió, ho desa a la flash i ho envia quan torna.
#include <Arduino.h>
#include <HTTPClient.h>
#include <LittleFS.h>
#include <NetworkClientSecure.h>
#include <Preferences.h>
#include <WiFi.h>
#include <Wire.h>
#include <esp_task_wdt.h>
#include <vector>

// No és cap secret: sense la clau no s'hi pot enviar ni llegir res.
constexpr char API_URL[] = "https://estaci-meteorol-gica.withered-scene-5508.workers.dev/v1/readings";
constexpr uint32_t MEASURE_EVERY = 60, SEND_EVERY = 300;  // segons
constexpr uint32_t OFFLINE_RESTART = 3600;                // sense enviar res durant 1 h: reinicia
constexpr uint32_t LATE = 900;                            // 15 min sense cap enviament acceptat: avisa amb la llum
constexpr size_t RAM_MAX = 1000;                          // més de 16 h, si encara no sap l'hora
constexpr size_t FLASH_MAX = 7 * 1440;                    // 7 dies
constexpr size_t BATCH = 240;
constexpr time_t VALID_TIME = 1767225600;  // 1-1-2026: abans d'això el rellotge no està posat
constexpr uint8_t SHT30 = 0x44, PIN_SDA = 2, PIN_SCL = 1, PIN_LED = 7;
const char *QUEUE = "/cua.bin", *QUEUE_TMP = "/cua.tmp";

struct Reading {  // 8 bytes, tal com es desa a la flash
  uint32_t t;     // hora real; a la RAM, segons des que s'ha engegat
  int16_t temp;   // centèsimes de grau
  uint16_t hum;   // centèsimes de %
};
static_assert(sizeof(Reading) == 8);

std::vector<Reading> ram;
uint32_t nextMeasure = 0, nextSend = 20, lastOk = 0;
bool sensorOk = false, cutOff = false, reject = false;

// El wifi i la clau es guarden a la memòria de la placa (NVS), no al programa. S'hi escriuen amb eina.py.
struct {
  String ssid, pass, key;
  bool complete() const { return ssid.length() && key.length(); }
} settings;

uint32_t uptime() { return esp_timer_get_time() / 1000000; }
/** El servei no accepta lectures, encara que el wifi vagi bé. En engegar n'hi ha prou amb un minut. */
bool late() { return uptime() - lastOk > (lastOk ? LATE : 60); }
bool timeKnown() { return time(nullptr) > VALID_TIME; }

uint8_t crc8(const uint8_t *p) {
  uint8_t crc = 0xFF;
  for (int i = 0; i < 2; i++) {
    crc ^= p[i];
    for (int b = 0; b < 8; b++) crc = crc & 0x80 ? (crc << 1) ^ 0x31 : crc << 1;
  }
  return crc;
}

bool readOnce(float &temp, float &hum) {
  Wire.beginTransmission(SHT30);
  Wire.write(0x24);  // una mesura, precisió alta
  Wire.write(0x00);
  if (Wire.endTransmission() != 0) return false;
  delay(20);
  uint8_t b[6];
  if (Wire.requestFrom(SHT30, (uint8_t)6) != 6) return false;
  for (uint8_t &x : b) x = Wire.read();
  if (crc8(b) != b[2] || crc8(b + 3) != b[5]) return false;
  temp = -45 + 175.0f * ((b[0] << 8) | b[1]) / 65535;
  hum = 100.0f * ((b[3] << 8) | b[4]) / 65535;
  return true;
}

float middle(float a, float b, float c) { return max(min(a, b), min(max(a, b), c)); }

/** Tres mesures i es queda la del mig: una lectura estranya no hi passa. */
void measure() {
  float t[3], h[3];
  sensorOk = true;
  for (int i = 0; i < 3 && sensorOk; i++) {
    sensorOk = readOnce(t[i], h[i]) || (delay(50), readOnce(t[i], h[i]));
    delay(50);
  }
  if (!sensorOk) {
    Serial.println("El sensor no respon: revisa el cable");
    return;
  }
  Reading r{uptime(), (int16_t)lroundf(middle(t[0], t[1], t[2]) * 100), (uint16_t)lroundf(middle(h[0], h[1], h[2]) * 100)};
  if (ram.size() >= RAM_MAX) ram.erase(ram.begin());
  ram.push_back(r);
  Serial.printf("%.2f C, %.1f %%\n", r.temp / 100.0, r.hum / 100.0);
}

/** Treu les lectures més antigues de la cua de la flash. */
bool dropFirst(size_t count) {
  File in = LittleFS.open(QUEUE, "r");
  if (!in) return false;
  if (count * sizeof(Reading) >= in.size()) {
    in.close();
    return LittleFS.remove(QUEUE);
  }
  in.seek(count * sizeof(Reading));
  File out = LittleFS.open(QUEUE_TMP, "w");
  uint8_t buf[512];
  bool ok = (bool)out;
  while (ok && in.available()) {
    size_t n = in.read(buf, sizeof buf);
    ok = n > 0 && out.write(buf, n) == n;
  }
  in.close();
  out.close();
  return ok && LittleFS.rename(QUEUE_TMP, QUEUE);
}

size_t queued() {
  File f = LittleFS.open(QUEUE, "r");
  return f ? f.size() / sizeof(Reading) : 0;
}

/** Passa la RAM a la flash. Les que es queden a la RAM es tornen a provar després. */
void flushToFlash() {
  if (ram.empty()) return;
  if (queued() + ram.size() > FLASH_MAX) dropFirst(1440);
  File f = LittleFS.open(QUEUE, "a");
  if (!f) return;
  size_t bytes = ram.size() * sizeof(Reading);
  if (f.write((const uint8_t *)ram.data(), bytes) == bytes) ram.clear();
}

bool post(const Reading *r, size_t count) {
  if (reject) return (void)Serial.printf("Enviament de %u lectures rebutjat a proposit\n", (unsigned)count), false;
  String body = "{\"sensor\":\"interior\",\"readings\":[";
  body.reserve(40 + count * 28);
  char item[40];
  for (size_t i = 0; i < count; i++) {
    snprintf(item, sizeof item, "%s[%lu,%.2f,%.2f]", i ? "," : "", (unsigned long)r[i].t, r[i].temp / 100.0, r[i].hum / 100.0);
    body += item;
  }
  body += "]}";
  NetworkClientSecure client;
  client.useBuiltinCACertBundle();  // comprova que parla de debò amb Cloudflare
  client.setHandshakeTimeout(15);
  HTTPClient http;
  http.setConnectTimeout(10000);
  http.setTimeout(15000);
  if (!http.begin(client, API_URL)) return false;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", "Bearer " + settings.key);
  int code = http.POST(body);
  http.end();
  const char *meaning = code == 200 ? "correcte" : code == 401 ? "la clau no coincideix amb la de Cloudflare" : code < 0 ? "no s'hi ha pogut connectar" : "el servei ho ha rebutjat";
  Serial.printf("Enviades %u lectures: %d, %s\n", (unsigned)count, code, meaning);
  return code == 200;
}

void send() {
  if (!timeKnown()) return;  // sense hora no es pot dir de quan és cada lectura: esperen a la RAM
  uint32_t boot = time(nullptr) - uptime();
  std::vector<Reading> now = ram;
  for (Reading &r : now) r.t += boot;

  bool online = settings.complete() && WiFi.status() == WL_CONNECTED;
  if (online && queued() == 0) {
    bool ok = true;
    for (size_t i = 0; ok && i < now.size(); i += BATCH) {
      ok = post(&now[i], min(BATCH, now.size() - i));
      esp_task_wdt_reset();
    }
    if (ok) {
      ram.clear();
      lastOk = uptime();
      return;
    }
  }
  // Res a la flash fins que falla un enviament: així no es gasta.
  ram.swap(now);
  flushToFlash();
  if (!ram.empty()) {  // la flash ha fallat: torna a l'hora relativa
    for (Reading &r : ram) r.t -= boot;
  }
  while (online && queued() > 0) {
    std::vector<Reading> batch(min(BATCH, queued()));
    File f = LittleFS.open(QUEUE, "r");
    size_t bytes = batch.size() * sizeof(Reading);
    bool ok = f && f.read((uint8_t *)batch.data(), bytes) == bytes;
    f.close();
    if (!ok || !post(batch.data(), batch.size()) || !dropFirst(batch.size())) break;
    lastOk = uptime();
    esp_task_wdt_reset();
  }
}

void connectWifi() {
  if (!settings.complete()) {
    Serial.println("Falta configurar el wifi i la clau: executa eina.py configura");
    return;
  }
  Serial.println("Connectant al wifi...");
  WiFi.setAutoReconnect(true);
  WiFi.begin(settings.ssid.c_str(), settings.pass.c_str());
}

void onWifi(arduino_event_id_t event, arduino_event_info_t info) {
  if (event == ARDUINO_EVENT_WIFI_STA_GOT_IP) {
    Serial.printf("Wifi connectat, senyal %d dBm\n", WiFi.RSSI());
  } else if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
    uint8_t why = info.wifi_sta_disconnected.reason;
    const char *text = why == WIFI_REASON_NO_AP_FOUND ? "no troba la xarxa (ha de ser de 2,4 GHz)"
                       : why == WIFI_REASON_AUTH_FAIL || why == WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT || why == WIFI_REASON_HANDSHAKE_TIMEOUT ? "la contrasenya del wifi no sembla correcta"
                       : "connexio perduda";
    Serial.printf("Wifi: %s (motiu %u)\n", text, why);
  }
}

/**
 * Llum blava, de més greu a menys: ràpida, el sensor no respon; lenta, no hi ha wifi;
 * dos flaixos i una pausa, hi ha wifi però el servei no accepta les lectures; apagada, tot bé.
 */
bool light() {
  uint32_t ms = millis();
  if (!sensorOk) return (ms / 200) % 2;
  if (WiFi.status() != WL_CONNECTED) return (ms / 1000) % 2;
  if (!late()) return false;
  ms %= 2500;
  return ms < 150 || (ms >= 350 && ms < 500);
}

void printStatus() {
  Serial.printf("ESTAT: configurada %s, wifi %s, hora %s, a la RAM %u, a la flash %u, ultim enviament fa %lu s, llum %s\n", settings.complete() ? "si" : "no",
                WiFi.status() == WL_CONNECTED ? "connectat" : "desconnectat", timeKnown() ? "correcta" : "desconeguda", (unsigned)ram.size(), (unsigned)queued(),
                lastOk ? (unsigned long)(uptime() - lastOk) : 0UL,
                !sensorOk ? "rapida (sensor)" : WiFi.status() != WL_CONNECTED ? "lenta (sense wifi)" : late() ? "dos flaixos (no accepten els enviaments)" : "apagada (tot be)");
}

/** Ordres que arriben pel cable USB. Els secrets no es tornen a escriure mai. */
void command(const String &line) {
  if (line.startsWith("CONFIG\t")) {  // CONFIG, wifi, contrasenya i clau, separats per tabuladors
    int a = line.indexOf('\t', 7), b = a < 0 ? -1 : line.indexOf('\t', a + 1);
    if (b < 0) return (void)Serial.println("CONFIG incorrecta");
    settings.ssid = line.substring(7, a);
    settings.pass = line.substring(a + 1, b);
    settings.key = line.substring(b + 1);
    Preferences store;
    bool ok = store.begin("estacio") && store.putString("ssid", settings.ssid) && store.putString("key", settings.key);
    store.putString("pass", settings.pass);  // una xarxa oberta no en té
    store.end();
    Serial.println(ok ? "CONFIG desada" : "CONFIG: no s'ha pogut desar");
    WiFi.disconnect();
    delay(200);
    connectWifi();
    nextSend = uptime() + 10;
  } else if (line == "ESTAT") {
    printStatus();
  } else if (line == "TALLA") {  // per provar què passa sense internet
    cutOff = true;
    WiFi.setAutoReconnect(false);
    WiFi.disconnect();
    Serial.println("Wifi tallat a proposit. Escriu TORNA per recuperar-lo.");
  } else if (line == "FALLA") {  // per provar què passa si Cloudflare no accepta les lectures
    reject = true;
    Serial.println("Enviaments rebutjats a proposit. Escriu TORNA per recuperar-los.");
  } else if (line == "TORNA") {
    cutOff = reject = false;
    connectWifi();
    nextSend = uptime() + 10;
  }
}

void readCommands() {
  static String line;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') {
      command(line);
      line = "";
    } else if (c != '\r' && line.length() < 400) {
      line += c;
    }
  }
}

void setup() {
  Serial.setRxBufferSize(512);
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  Wire.begin(PIN_SDA, PIN_SCL);
  if (!LittleFS.begin(true)) Serial.println("La flash no respon");
  WiFi.mode(WIFI_STA);
  WiFi.onEvent(onWifi);
  Preferences store;
  if (store.begin("estacio", true)) {
    settings.ssid = store.getString("ssid");
    settings.pass = store.getString("pass");
    settings.key = store.getString("key");
    store.end();
  }
  connectWifi();
  configTime(0, 0, "pool.ntp.org", "time.cloudflare.com");
  esp_task_wdt_config_t wdt = {.timeout_ms = 90000, .idle_core_mask = 0, .trigger_panic = true};
  if (esp_task_wdt_reconfigure(&wdt) != ESP_OK) esp_task_wdt_init(&wdt);
  esp_task_wdt_add(nullptr);
}

void loop() {
  esp_task_wdt_reset();
  readCommands();
  uint32_t now = uptime();
  if (now >= nextMeasure) {
    nextMeasure = now + MEASURE_EVERY;
    measure();
  }
  if (now >= nextSend) {
    // En engegar, l'hora triga uns segons a arribar per internet.
    nextSend = now + (timeKnown() ? SEND_EVERY : 5);
    send();
  }
  // Reiniciar arregla un wifi encallat. El rellotge continua, i el que hi ha pendent ja és a la flash.
  // Cal l'hora d'ara: enviar triga, i lastOk pot ser posterior a now. La resta no pot ser negativa i donaria un número enorme.
  if (!cutOff && !reject && uptime() - lastOk > OFFLINE_RESTART && timeKnown() && ram.empty()) ESP.restart();
  digitalWrite(PIN_LED, light());
  delay(50);
}
