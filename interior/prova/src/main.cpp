// Prova de la placa i el sensor, sense wifi ni Cloudflare.
// Busca què hi ha connectat al port Grove i escriu una lectura cada 2 segons pel cable USB.
#include <Arduino.h>
#include <Wire.h>

constexpr uint8_t PIN_SDA = 2, PIN_SCL = 1, PIN_LED = 7, SHT30 = 0x44;

const char *nameOf(uint8_t address) {
  switch (address) {
    case 0x44: return "SHT30, temperatura i humitat";
    case 0x70: return "QMP6988, pressio (es una ENV III)";
    case 0x76: return "BMP280, pressio (es una ENV II)";
    default: return "desconegut";
  }
}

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

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  Wire.begin(PIN_SDA, PIN_SCL);
}

void loop() {
  static uint32_t n = 0, errors = 0;
  if (n % 15 == 0) {
    Serial.printf("--- %s, %d MHz, flash %lu MB, xip a %.0f C ---\n", ESP.getChipModel(), (int)getCpuFrequencyMhz(), (unsigned long)(ESP.getFlashChipSize() >> 20), temperatureRead());
    scan();
  }
  n++;
  float temp, hum;
  digitalWrite(PIN_LED, HIGH);
  const char *error = readSensor(temp, hum);
  digitalWrite(PIN_LED, LOW);
  if (error) errors++;
  if (error) Serial.printf("%lu ERROR %s (errors: %lu)\n", (unsigned long)n, error, (unsigned long)errors);
  else Serial.printf("%lu temp=%.2f hum=%.1f errors=%lu\n", (unsigned long)n, temp, hum, (unsigned long)errors);
  delay(2000);
}
