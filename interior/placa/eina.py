"""Eina de la placa: la configura i ensenya en directe què fa.

    python eina.py configura    demana el wifi i la clau, i els desa dins de la placa
    python eina.py              només mira què diu (monitor sèrie)

Cal pyserial (pip install pyserial). El que escriu la placa també es desa a monitor.log;
el wifi i la clau, no: només s'envien a la placa pel cable. Per sortir: Ctrl+C.
"""
import getpass
import sys
import threading
import time
from datetime import datetime

import serial
from serial.tools import list_ports

ESPRESSIF = 0x303A


def find_port():
    found = [p.device for p in list_ports.comports() if p.vid == ESPRESSIF]
    if len(found) != 1:
        sys.exit("No trobo la placa: comprova el cable USB." if not found else f"N'hi ha més d'una: {', '.join(found)}")
    return found[0]


def ask(label, hidden=False, minimum=1, maximum=63):
    while True:
        value = (getpass.getpass if hidden else input)(f"{label}: ").strip()
        if "\t" in value or not minimum <= len(value.encode()) <= maximum:
            print(f"  Ha de tenir entre {minimum} i {maximum} caràcters. Torna-ho a provar.")
        else:
            return value


def ask_config():
    print("El que escriguis només s'enviarà a la placa, pel cable USB.")
    print("Les contrasenyes no es veuen mentre les escrius o les enganxes: és normal.\n")
    ssid = ask("Nom del wifi (de 2,4 GHz)", maximum=32)
    password = ask("Contrasenya del wifi", hidden=True, minimum=0)
    key = ask("DEVICE_KEY (la mateixa que a Cloudflare)", hidden=True, minimum=20, maximum=200)
    return f"CONFIG\t{ssid}\t{password}\t{key}\n".encode()


def forward_commands(state):
    """Passa a la placa el que s'escriu a la finestra: ESTAT, TALLA o TORNA."""
    for line in sys.stdin:
        port = state.get("port")
        if port and line.strip():
            try:
                port.write((line.strip().upper() + "\n").encode())
            except serial.SerialException:
                pass


def main():
    config = ask_config() if sys.argv[1:] == ["configura"] else None
    state = {}
    threading.Thread(target=forward_commands, args=(state,), daemon=True).start()
    print("\nMonitor de la placa. Pots escriure ESTAT, TALLA (talla el wifi, per provar) o TORNA. Ctrl+C per sortir.\n")
    with open("monitor.log", "a", encoding="utf-8") as log:
        while True:
            try:
                with serial.Serial(find_port(), 115200, timeout=1) as port:
                    state["port"] = port
                    if config:
                        time.sleep(1)
                        port.write(config)
                        config = None
                    while True:
                        line = port.readline().decode("utf-8", "replace").rstrip()
                        if line:
                            text = f"{datetime.now():%H:%M:%S}  {line}"
                            print(text, flush=True)
                            log.write(text + "\n")
                            log.flush()
            except serial.SerialException:
                state["port"] = None
                print("Sense connexió amb la placa. Ho torno a provar...", flush=True)
                time.sleep(2)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
