"""Monitor sèrie: ensenya en directe el que escriu la placa i ho desa a monitor.log.

Ús: python monitor.py COM3        Per sortir: Ctrl+C
"""
import sys
import time
from datetime import datetime

import serial

port = sys.argv[1] if len(sys.argv) > 1 else "COM3"
print(f"Monitor de {port} a 115200 bauds. Ctrl+C per sortir.\n")
with open("monitor.log", "a", encoding="utf-8") as log:
    while True:
        try:
            with serial.Serial(port, 115200, timeout=1) as s:
                while True:
                    line = s.readline().decode("utf-8", "replace").rstrip()
                    if line:
                        text = f"{datetime.now():%H:%M:%S}  {line}"
                        print(text, flush=True)
                        log.write(text + "\n")
                        log.flush()
        except serial.SerialException:
            print("Sense connexió amb la placa. Ho torno a provar...", flush=True)
            time.sleep(1)
        except KeyboardInterrupt:
            break
