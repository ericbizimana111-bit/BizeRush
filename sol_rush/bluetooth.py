"""SOL RUSH Bluetooth joystick bridge.

Reads the Arduino twin-stick joystick over the HC-05/HC-06 Bluetooth COM port
and forwards every line to the game through a local WebSocket:

    Arduino --BT--> COMx (9600 baud) --> this script --> ws://localhost:8766 --> game

(8765 is where play.bat serves the game itself, so the bridge stays off it.)

Each line from the firmware is   lx,ly,rx,ry,leftClick,rightClick
(sticks 0..1023, clicks 0/1). Garbled lines are dropped here; the game maps
the numbers to steering / gas / brake through its JOYSTICK SETUP screen.

Lines starting with '#' are status messages for the game (not joystick data).

    py -m pip install pyserial websockets
    py bluetooth.py                 # COM12, the default below
    py bluetooth.py --port COM7     # another port
    py bluetooth.py --port auto     # pick the first Bluetooth COM port
    py bluetooth.py --list          # show the COM ports Windows has
"""

import argparse
import asyncio
import socket
import sys
import threading
import time

try:
    import serial
    import serial.tools.list_ports
    import websockets
except ImportError as e:
    sys.exit(f"Missing package ({e.name}). Run:  py -m pip install pyserial websockets")

# =========================
# CONFIGURATION
# =========================

SERIAL_PORT = "COM12"
BAUD_RATE = 9600

WEBSOCKET_HOST = "localhost"
WEBSOCKET_PORTS = (8766, 8767)   # the game tries these; 8765 is play.bat's web server

FIELDS = 6
RETRY_S = 2.0                    # wait between attempts to (re)open the COM port
STALL_S = 2.0                    # port open but silent this long -> reopen it


# =========================
# HELPERS
# =========================

def valid(line):
    """True for a complete 'lx,ly,rx,ry,l,r' line with sane numbers."""
    parts = line.split(",")
    if len(parts) != FIELDS:
        return False
    try:
        nums = [int(p) for p in parts]
    except ValueError:
        return False
    return all(0 <= n <= 1023 for n in nums[:4]) and all(n in (0, 1) for n in nums[4:])


def bluetooth_ports():
    """Outgoing Bluetooth SPP ports first (their hwid carries the module's address)."""
    ports = [p for p in serial.tools.list_ports.comports()
             if "bluetooth" in (p.description + p.hwid).lower() or "BTHENUM" in p.hwid.upper()]
    ports.sort(key=lambda p: "&000000000000_" in p.hwid.upper())
    return [p.device for p in ports]


def port_in_use(port):
    """Windows lets two servers share a port on different addresses; never do that."""
    for host in ("127.0.0.1", "::1"):
        try:
            with socket.create_connection((host, port), timeout=0.3):
                return True
        except OSError:
            pass
    return False


def list_ports():
    ports = serial.tools.list_ports.comports()
    if not ports:
        print("No COM ports found. Pair the HC-05/HC-06 in Windows Bluetooth settings first.")
    for p in ports:
        print(f"{p.device:7} {p.description}")


# =========================
# SERIAL READER (own thread: pyserial blocks)
# =========================

class SerialReader(threading.Thread):
    def __init__(self, port, baud, on_line, on_status):
        super().__init__(daemon=True)
        self.port, self.baud = port, baud
        self.on_line, self.on_status = on_line, on_status
        self.stop = threading.Event()
        self.lines = 0
        self.bad = 0

    def _pick_port(self):
        if self.port.lower() != "auto":
            return self.port
        found = bluetooth_ports()
        return found[0] if found else None

    def run(self):
        while not self.stop.is_set():
            port = self._pick_port()
            if not port:
                self.on_status("waiting no-bluetooth-port")
                print("No Bluetooth COM port found - is the joystick paired and switched on?")
                self.stop.wait(RETRY_S)
                continue
            try:
                # opening an HC-05 'outgoing' port makes Windows dial the module (can take a few seconds)
                print(f"Opening {port} at {self.baud} baud...")
                with serial.Serial(port, self.baud, timeout=0.5) as ser:
                    ser.reset_input_buffer()
                    print(f"Bluetooth connected on {port}")
                    self.on_status(f"connected {port}")
                    self._read(ser)
            except serial.SerialException as e:
                msg = str(e).splitlines()[0] if str(e) else e.__class__.__name__
                print(f"{port}: {msg}")
                self.on_status(f"waiting {port}")
            if not self.stop.is_set():
                print(f"Retrying in {RETRY_S:.0f} s (switch the joystick on / bring it closer)")
                self.stop.wait(RETRY_S)

    def _read(self, ser):
        last = time.monotonic()
        got, sample = 0, b""          # bytes received since the last valid line (for the diagnosis)
        while not self.stop.is_set():
            raw = ser.readline()
            now = time.monotonic()
            if raw:
                line = raw.decode("ascii", errors="replace").strip()
                if valid(line):
                    last, got = now, 0
                    self.lines += 1
                    self.on_line(line)
                    continue
                self.bad += 1
                got += len(raw)
                sample = raw[:40]
            if now - last > STALL_S:
                if got:
                    print(f"Receiving data but not 'lx,ly,rx,ry,l,r' lines ({got} bytes), e.g. {sample!r}")
                    print("  -> the Arduino-to-HC-05 baud rate doesn't match: BluetoothSerial.begin(...)"
                          " in the sketch must equal the module's AT+UART speed")
                else:
                    print("Bluetooth link is up but the joystick sends NOTHING")
                    print("  -> check: Arduino powered + sketch uploaded, Arduino D9 -> divider -> HC-05 RXD,"
                          " module not in AT mode (EN/KEY pin must be unconnected)")
                self.on_status("waiting silent")
                return


# =========================
# WEBSOCKET SERVER
# =========================

async def main(args):
    loop = asyncio.get_running_loop()
    clients = set()
    status = {"text": "waiting starting", "latest": None}

    def send_all(msg):
        if clients:
            websockets.broadcast(clients, msg)   # never blocks on a slow browser tab

    def on_line(line):           # called from the serial thread
        status["latest"] = line
        loop.call_soon_threadsafe(send_all, line)

    def on_status(text):
        status["text"] = text
        loop.call_soon_threadsafe(send_all, "#" + text)

    async def game_client(ws):
        clients.add(ws)
        print(f"Game connected ({len(clients)} tab(s))")
        try:
            await ws.send("#" + status["text"])
            async for _ in ws:    # the game never sends anything; this just waits for close
                pass
        except websockets.ConnectionClosed:
            pass
        finally:
            clients.discard(ws)
            print("Game disconnected")

    server = None
    for port in ([args.ws_port] if args.ws_port else WEBSOCKET_PORTS):
        if port_in_use(port):
            print(f"Port {port} is busy (another bluetooth.py?), trying the next one...")
            continue
        try:
            server = await websockets.serve(game_client, WEBSOCKET_HOST, port)
            break
        except OSError:
            print(f"Port {port} is busy, trying the next one...")
    if server is None:
        sys.exit("Could not open a WebSocket port. Close other copies of bluetooth.py and try again.")
    ws_port = server.sockets[0].getsockname()[1]
    print(f"Controller server running at ws://{WEBSOCKET_HOST}:{ws_port}")

    reader = SerialReader(args.port, args.baud, on_line, on_status)
    reader.start()
    try:
        prev = 0
        while True:
            await asyncio.sleep(1)
            rate = reader.lines - prev
            prev = reader.lines
            if args.verbose or rate:
                latest = status["latest"] or "-"
                print(f"\r{rate:3d} lines/s  game tabs: {len(clients)}  last: {latest:<28}",
                      end="", flush=True)
    finally:
        reader.stop.set()
        server.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="SOL RUSH Bluetooth joystick bridge")
    ap.add_argument("--port", default=SERIAL_PORT, help=f"COM port or 'auto' (default {SERIAL_PORT})")
    ap.add_argument("--baud", type=int, default=BAUD_RATE)
    ap.add_argument("--ws-port", type=int, default=0, help="WebSocket port (default 8766, else 8767)")
    ap.add_argument("--list", action="store_true", help="list COM ports and exit")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()
    if args.list:
        list_ports()
        sys.exit(0)
    try:
        asyncio.run(main(args))
    except KeyboardInterrupt:
        print("\nStopping controller... Bluetooth connection closed.")
