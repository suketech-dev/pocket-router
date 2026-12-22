# Pocket Router (Always-On Android Wi-Fi Router Monitor)

Compact single-screen Android app (Apple HIG style) built with **Capacitor 6 + React + pure Java Native Plugin** — compiles cleanly out of the box with no Kotlin Gradle configuration required.

## What It Does
- **Always-On Router Mode (`RouterKeepAliveService`):** Runs an Android Foreground Service with `PARTIAL_WAKE_LOCK` + `WIFI_MODE_FULL_LOW_LATENCY` lock and persistent notification to prevent Doze from interrupting your mobile hotspot/router session.
- **Live Traffic Meter (`TrafficStats`):** Shows real-time Download/Upload speed (KB/s–MB/s) and session data usage (MB/GB).
- **Gateway & IP Monitor (`NetworkInterface`):** Detects active IPv4 interfaces (`swlan0`, `ap0`, `wlan0`, `rmnet_data`), battery %, and best-effort ARP client count (clearly marks when Android 10+ restricts `/proc/net/arp`).
- **5G/4G/Wi-Fi Signal + Internet Watchdog:** Real HTTP RTT probe (`generate_204` / `1.1.1.1`) with inline SVG sparkline and dBm signal bars.
- **Wi-Fi QR Code Share:** Local-first QR generator (`WIFI:T:WPA;S:...;P:...;;`) stored only in `localStorage`.

## Quick Start (Termux / Local)
```bash
npm install
npm run typecheck
npm run build
npm run dev
```
Push to GitHub `main` branch to automatically build `pocket-router-debug-apk` via GitHub Actions.
