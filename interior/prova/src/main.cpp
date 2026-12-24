// Prova de la placa i el sensor, sense wifi ni Cloudflare.
// Busca què hi ha connectat al port Grove i escriu una lectura cada segon pel cable USB.
#include <Arduino.h>
#include <Wire.h>
#include "qmp6988.h"

constexpr uint8_t PIN_SDA = 2, PIN_SCL = 1, PIN_LED = 7, SHT30 = 0x44, QMP = 0x70;
constexpr float ELEVATION = 180;  // metres; per comparar amb l'estacio de fora, que dona la pressio a nivell del mar

Qmp6988 press;
bool pressReady = false;
uint8_t cal[25];
uint32_t rawPress = 0, rawTemp = 0;

const char *nameOf(uint8_t address) {
  switch (address) {
    case 0x44: return "SHT30, temperatura i humitat";
    case 0x70: return "QMP6988, pressio (es una ENV III)";
    case 0x76: return "BMP280, pressio (es una ENV II)";
    default: return "desconegut";
  }
}

bool calSame = false;

// I2C és com un carrer amb números: es truca a totes les portes i s'apunta qui respon.
void scan() {
  int found = 0;
  for (uint8_t a = 0x08; a < 0x78; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      Serial.printf("I2C 0x%02X: %s\n", a, nameOf(a));
      found++;
    }
  }
  if (!found) Serial.println("I2C: no respon ningu. Revisa el cable Grove.");
}

// Suma de comprovació: si no quadra, la lectura s'ha fet malbé pel camí.
uint8_t crc8(const uint8_t *p) {
  uint8_t crc = 0xFF;
  for (int i = 0; i < 2; i++) {
    crc ^= p[i];
    for (int b = 0; b < 8; b++) crc = crc & 0x80 ? (crc << 1) ^ 0x31 : crc << 1;
  }
  return crc;
}

const char *readSensor(float &temp, float &hum) {
  Wire.beginTransmission(SHT30);
  Wire.write(0x24);  // ordre 0x2400: una mesura amb precisió alta
  Wire.write(0x00);
  if (Wire.endTransmission() != 0) return "no respon";
  delay(20);
  uint8_t b[6];
  if (Wire.requestFrom(SHT30, (uint8_t)6) != 6) return "resposta incompleta";
  for (uint8_t &x : b) x = Wire.read();
  if (crc8(b) != b[2] || crc8(b + 3) != b[5]) return "CRC incorrecte";
  // Els valors arriben de 0 a 65535; aquestes fórmules són del fabricant del sensor.
  temp = -45 + 175.0f * ((b[0] << 8) | b[1]) / 65535;
  hum = 100.0f * ((b[3] << 8) | b[4]) / 65535;
  return nullptr;
}

bool writeReg(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(QMP);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool readRegs(uint8_t reg, uint8_t *out, uint8_t count) {
  Wire.beginTransmission(QMP);
  Wire.write(reg);
  if (Wire.endTransmission() != 0 || Wire.requestFrom(QMP, count) != count) return false;
  for (uint8_t i = 0; i < count; i++) out[i] = Wire.read();
  return true;
}

// Engega el sensor de pressió: comprova qui és, llegeix la calibració i el posa a mesurar sense parar.
bool startPressure() {
  uint8_t id = 0;
  if (!readRegs(0xD1, &id, 1)) return false;
  Serial.printf("Sensor de pressio: identificador 0x%02X (%s)\n", id, id == 0x5C ? "correcte" : "inesperat");
  if (id != 0x5C) return false;
  writeReg(0xE0, 0xE6);  // reinicia
  delay(20);
  writeReg(0xE0, 0x00);
  delay(20);
  // Es llegeix dues vegades: si no surt igual, la calibració no és de fiar.
  uint8_t again[25];
  for (uint8_t i = 0; i < sizeof cal; i++) {
    if (!readRegs(0xA0 + i, &cal[i], 1) || !readRegs(0xA0 + i, &again[i], 1)) return false;
  }
  calSame = memcmp(cal, again, sizeof cal) == 0;
  press.calibrate(cal);
  bool ok = writeReg(0xF1, 0x02) && writeReg(0xF4, (1 << 5) | (4 << 2) | 3);  // filtre suau, 8 mesures per lectura, continu
  delay(500);
  return ok;
}

/** Pressió en hPa, o NAN si no respon. */
float readPressure() {
  uint8_t b[6];
  if (!pressReady || !readRegs(0xF7, b, 6)) return NAN;
  rawPress = ((uint32_t)b[0] << 16) | (b[1] << 8) | b[2];
  rawTemp = ((uint32_t)b[3] << 16) | (b[4] << 8) | b[5];
  float hpa = press.pascals(rawPress, rawTemp) / 100;
  return hpa > 300 && hpa < 1100 ? hpa : NAN;
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  Wire.begin(PIN_SDA, PIN_SCL);
}

void loop() {
  static uint32_t n = 0, errors = 0;
  static float first = NAN;
  if (n % 15 == 0) {
    Serial.printf("\n--- %s, %d MHz, flash %lu MB, xip a %.0f C ---\n", ESP.getChipModel(), (int)getCpuFrequencyMhz(), (unsigned long)(ESP.getFlashChipSize() >> 20), temperatureRead());
    scan();
    if (!pressReady) pressReady = startPressure();
    if (pressReady) {
      Serial.printf("Calibracio (%s):", calSame ? "dues lectures iguals" : "DUES LECTURES DIFERENTS");
      for (uint8_t x : cal) Serial.printf(" %02X", x);
      uint8_t mode = 0;
      readRegs(0xF4, &mode, 1);
      Serial.printf("\nMode 0x%02X  en brut: pressio %lu, temperatura %lu\n", mode, (unsigned long)rawPress, (unsigned long)rawTemp);
    }
  }
  n++;
  float temp = NAN, hum = NAN;
  digitalWrite(PIN_LED, HIGH);
  const char *error = readSensor(temp, hum);
  float hpa = readPressure();
  digitalWrite(PIN_LED, LOW);
  if (error || isnan(hpa)) errors++;
  if (error) Serial.printf("#%lu  ERROR SHT30: %s", (unsigned long)n, error);
  else Serial.printf("#%lu  temp %.2f C  hum %.1f %%", (unsigned long)n, temp, hum);
  if (isnan(hpa)) {
    Serial.print("  ERROR QMP6988");
  } else {
    if (isnan(first) && n > 3) first = hpa;
    float sea = hpa * pow(1 - 0.0065f * ELEVATION / 288.15f, -5.255f);
    Serial.printf("  pressio %.2f hPa (a nivell del mar %.1f, xip a %.1f C)", hpa, sea, press.celsius(rawTemp));
    // Prop de terra, cada metre que puges treu uns 0,12 hPa.
    if (!isnan(first)) Serial.printf("  alcada %+.1f m", (first - hpa) / 0.12f);
  }
  Serial.printf("  errors %lu\n", (unsigned long)errors);
  delay(1000);
}
