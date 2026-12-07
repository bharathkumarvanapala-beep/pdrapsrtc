# APSRTC Smart Track — Offline Preview

This folder is a separate, dependency-free browser preview. It does not replace or modify the React frontend or Express backend.

## Start

Python 3.14 is installed. To serve this folder with its built-in HTTP server, run:

```powershell
cd "C:\Users\AI PC\Desktop\apsrtc\offline-preview"
python -m http.server 8765 --bind 127.0.0.1 --directory .
```

If `python` resolves to the disabled Windows Store alias in this environment, use the installed executable directly:

```powershell
& "C:\Users\AI PC\AppData\Local\Python\pythoncore-3.14-64\python.exe" -m http.server 8765 --bind 127.0.0.1 --directory .
```

Open `http://127.0.0.1:8765/`. Leave the terminal process running while using the preview. Stop it with `Ctrl+C`.

The HTML, CSS and JavaScript load from this folder only. No npm packages, remote fonts, external map tiles, API, or real GPS are used. Local sample interactions can persist in this browser's `localStorage`. A dependency-free Node.js built-in static server is also included as an alternative (`node server.mjs`).

## Local logic checks

Run the dependency-free prototype logic tests with:

```powershell
node --test test/demo-logic.test.mjs
```

The checks cover direct/transfer route search, bus detail and ETA calculations, trip start/progress/completion, delay propagation, incident creation, complaint status changes and fleet utilization. They do not replace a browser walkthrough.
