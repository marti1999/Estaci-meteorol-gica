// Sensor de pressió QMP6988. Fórmules i constants del full de dades del fabricant.
#pragma once
#include <stdint.h>

struct Qmp6988 {
  double a0, a1, a2, b00, bt1, bt2, bp1, b11, bp2, b12, b21, bp3;

  /** Cada sensor surt de fàbrica amb 25 bytes propis que en corregeixen els petits defectes. */
  void calibrate(const uint8_t *c) {
    // No es pot dir «word»: Arduino té una macro amb aquest nom que el substituiria sense avisar.
    auto signed16 = [c](int i) { return (double)(int16_t)((c[i] << 8) | c[i + 1]); };
    // Nombres de 20 bits amb signe: es pugen a dalt de tot i es tornen a baixar perquè conservin el signe.
    auto wide = [c](int i, uint8_t low) { return ((int32_t)(((uint32_t)c[i] << 24) | ((uint32_t)c[i + 1] << 16) | ((uint32_t)low << 12)) >> 12) / 16.0; };
    auto coef = [&](int i, double base, double span) { return base + span * signed16(i) / 32767; };
    b00 = wide(0, c[24] >> 4);
    bt1 = coef(2, 1.0e-1, 9.1e-2);
    bt2 = coef(4, 1.2e-8, 1.2e-6);
    bp1 = coef(6, 3.3e-2, 1.9e-2);
    b11 = coef(8, 2.1e-7, 1.4e-7);
    bp2 = coef(10, -6.3e-10, 3.5e-10);
    b12 = coef(12, 2.9e-13, 7.6e-13);
    b21 = coef(14, 2.1e-15, 1.2e-14);
    bp3 = coef(16, 1.3e-16, 7.9e-17);
    a0 = wide(18, c[24] & 0x0F);
    a1 = coef(20, -6.3e-3, 4.3e-4);
    a2 = coef(22, -1.9e-11, 1.2e-10);
  }

  /** Temperatura del mateix sensor de pressió, en graus. Si és absurda, la calibració s'ha llegit malament. */
  double celsius(uint32_t rawTemp) const {
    double dt = (double)rawTemp - 8388608;
    return (a0 + a1 * dt + a2 * dt * dt) / 256;
  }

  /** De les dues mesures en brut a pascals. La temperatura hi compta perquè dilata el sensor. */
  double pascals(uint32_t rawPress, uint32_t rawTemp) const {
    double dp = (double)rawPress - 8388608, dt = (double)rawTemp - 8388608;
    double t = a0 + a1 * dt + a2 * dt * dt;
    return b00 + bt1 * t + bp1 * dp + b11 * t * dp + bt2 * t * t + bp2 * dp * dp + b12 * dp * t * t + b21 * dp * dp * t + bp3 * dp * dp * dp;
  }
};
