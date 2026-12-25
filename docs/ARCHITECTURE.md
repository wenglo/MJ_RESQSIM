# ARCHITECTURE – MJ_RESQSIM / Modul A: corpuls3-Simulation

Stand: 2026-12-24 · Status: **umgesetzt**, maßgeblich ist Abschnitt 0; förmliche Bestätigung durch Markus & Jakob offen (OPEN_QUESTIONS Q-030)

> Abschnitte 1–7 sind die ursprüngliche Empfehlung vom 2026-12-08. Was tatsächlich gebaut wurde und wo es im Code
> liegt, steht in **Abschnitt 0** (Ist-Stand); Abweichungen von der Empfehlung sind dort genannt.

## 0. Ist-Stand der Umsetzung (2026-12-24)

### Bausteine und Dateien

| Komponente (Abschnitt 2) | Umsetzung |
|---|---|
| B Input Engine | `packages/sim-core/src/input.ts` (kurz/lang/halten, Drehrad) |
| C Device State Engine | `packages/sim-core/src/device.ts` (Schnittstelle `Device`, Tastenverteilung, Bildaufbau-Zustand) mit Teilsystemen in `src/device/`: `menus`, `dialogs`, `lists`, `rekg`, `therapy`, `cpr`, `telemetry`, dazu `contextMenu`, `types`, `util` |
| D/E Physiologie und Kurven | `physio.ts` (Rhythmen, 12 Ableitungen, Pleth, CO₂, IBD), `artifacts.ts`, `monitor.ts` (Sensoren und Messwerte, NIBD, Trends), `rekgAnalysis.ts` |
| F Alarm Engine | `alarms.ts` |
| H Event Engine | `events.ts`, `journal.ts` |
| K Konfiguration | `config.ts` (Konfigurationsdialoge), `profile.ts` (belegte Gerätedaten mit Quelle), `comms.ts` (Telemetrie, Bluetooth) |
| A Device UI | `apps/monitor/src/`: `main.ts` (Seite, Bildtakt), `render.ts` (`ScreenRenderer`: Grundfunktionen und Bildaufbau) mit den Display-Bereichen in `screen/` (`status`, `params`, `curves`, `panels`, `overlays`, `style`), `front.ts` (Frontplatte), `panel.ts` (Testoberfläche `?dev=1`), `printout.ts` und `print/` (Drucker und Ausdrucke) |
| G Audio Engine | `apps/monitor/src/audio.ts` (Synthese nach Aufnahmen, Sprachansagen aus `apps/monitor/public/voice`) |
| I Communication Layer | `packages/web-shared/src/control.ts` (Befehle, Zustandsmeldungen, Verbindung mit Wiederaufbau); Relay `/sim` im Hub (`relay.py`) bzw. in der Entwicklung in Vite (`packages/web-shared/src/relay.ts`) |
| J Scenario Engine | in der Instruktor-App: `apps/instructor/src/` – `scenarioModel.ts` (Ablauf, Auslöser), `scenarios.ts` (alle mitgelieferten Szenarien), `scenarioUi.ts` (Bibliothek, Start, Ablauf), `scenarioEditor.ts` (Editor), `drugModel.ts` (Medikamentenwirkung), Debriefing (`debrief*.ts`, Video `videoUi.ts`, Szenen `sceneModel.ts`, HLW-Zeiten `cprTiming.ts`, Beobachter `observer*.ts`), Durchsage (`talk*.ts`), Design hell/dunkel (`theme.ts`), `instructor.ts` (Seite); Aussehen verbindlich nach [UI_INSTRUKTOR.md](UI_INSTRUKTOR.md) |
| Server | `apps/resqsim-hub` (Python/FastAPI): `app.py` (Aufbau), `context.py` (Dienste), `guard.py` (Zugangsprüfung), `routes/` (live, system, recordings, cameras), Kameras/Aufnahme/Export, Netz-Mikrofone und Raspberry Pi (`pi_status.py`, `scripts/pi`), Durchsage (`talkback.py`), Beobachterrollen (`observers.py`, eigener Kanal `/observe`), Cloudflare-Tunnel (`tunnel.py`) |
| Zentrale, Publikum, Kameras | `apps/center/src/` (Zentrale), `apps/audience/src/` (Publikum, Bühne, Wiedergabe, Kamera-Seite, Beobachter-Seite `observer*.ts`), `apps/monitor/src/mirror.ts` und `flash.ts` (Spiegelung, Abgleich), `packages/web-shared/src/` (Hub-Verbindung `hub.ts`, Streams `stream.ts`, Abgleich `syncCalc.ts`, Ton `sound.ts`, Vollbild `fullscreen.ts`, Wachhalten `wake.ts`, Schieberegler `slider.ts`) |
| Erklärseite | `apps/explainer` (Three.js): 3D-Modell des Aufbaus mit echtem `sim-core` und `ScreenRenderer` des Monitors; eigener Build → `dist/explainer/index.html`, läuft ohne Hub |
| Seiten und Build | eine `vite.config.ts` im Repo-Ordner baut alle Apps; feste Adressen `/` (Monitor), `/instructor.html`, `/center.html`, `/audience.html`, `/camera.html`, `/observer.html`; `npm run build` → `dist/monitor` (Offline-Einzeldatei), `npm run build:web` → `dist/web` (Hub) |

### Abweichungen von der Empfehlung

- **Server in Python statt Node.js:** FastAPI-Hub mit Kameras, Aufnahme (ffmpeg, MediaMTX), Export und Cloudflare-Tunnel. Für die Entwicklung gibt es weiter den Relay in Vite (`npm run dev`), beide mit demselben Protokoll.
- **Kein SQLite:** Gerätezustand und Journal leben in der Geräteseite, Szenariostand und eigene Szenarien in der Instruktor-App (localStorage); der Hub legt Sitzung, Profile, Aufnahmen und Exporte als Dateien unter `apps/resqsim-hub/data/` ab.
- **npm-Workspaces statt pnpm**, ein Paket `sim-core` statt getrennter Pakete `physio`, `waveform`, `c3-profile`, `protocol`.
- **Instruktor-UI ohne Framework** (kleine DOM-Helfer in `apps/instructor/src/dom.ts`).
- **Eine App je Bestandteil** (`apps/monitor`, `instructor`, `center`, `audience`) mit gemeinsamem Browser-Code in `packages/web-shared`; Apps importieren sich nicht gegenseitig. Ausnahme: `apps/explainer` nutzt Displayzeichnung und Front aus `apps/monitor`.
- **Kein Service Worker, keine eigene CA:** Vollbild über die Fullscreen-API. Sicherer Zugang (für Mikrofon und Kamera nötig) über den Cloudflare-Tunnel; der braucht Internet, das Training selbst läuft im lokalen Netz weiter.
- **Gerät am iPad:** Display und Bedienfront sind gemeinsam auf dem iPad (breite Anordnung `WIDE` in `front.ts`), nicht Variante 2 mit Display im Maßstab 1:1. Kalibrierung und Bedienelemente aus Abschnitt 6 sind nicht gebaut; vorbereitet ist nur die `source`-Angabe der Eingaben.
- **Tests:** Vitest für sim-core und alle Apps mit Unit-Tests, `unittest` für den Hub, Browser-Tests über Chrome DevTools Protocol (`e2e/`, eigener Treiber statt Playwright). `npm run check` prüft Typen, Lint (ESLint, Ruff) und alle Unit-Tests, auch in der GitHub Action „Prüfung“.

## 1. Leitentscheidungen

| # | Entscheidung | Begründung |
|---|---|---|
| A1 | **TypeScript für alles** (Device, Engines, Server, Instruktor-UI) | Ein Typsystem für Zustände und Events über Client und Server hinweg. Engines laufen identisch im Browser und in Node-Tests. *Revidiert die frühere Python/FastAPI-Empfehlung*: Python bleibt nur für das spätere Video-/Audio-Modul. |
| A2 | **Gerätedisplay = ein 640 × 480 Canvas** (logische Originalauflösung), ganzzahlig hochskaliert, `imageSmoothingEnabled = false` | Das Original ist VGA 640 × 480. Gleiche Auflösung erlaubt einen **1:1-Pixelvergleich mit den CF-Karten-Screenshots des Originals** (DEVICE_REFERENCE §10). Ein DOM/CSS-Layout wäre auf iPad und Windows nicht pixelgleich. |
| A3 | **Gerätefront (Variante 1) als SVG**, getrennt vom Display-Canvas | vektorgenau, skalierbar, Tasten als Trefferflächen. In Variante 2 einfach ausgeblendet. |
| A4 | **Engines sind framework-frei, deterministisch, mit eigener Simulationsuhr** | reproduzierbare Tests, Replay, später Debriefing. Kein `Date.now()` in der Logik. |
| A5 | **Gerät läuft autark im Browser** (Engines im Web Worker bzw. Main Thread), Server ist optional | WLAN-Ausfall darf die laufende Monitordarstellung nicht stoppen. Der Server ist autoritativ für den *Patientenzustand*, das Gerät für den *Gerätezustand*. |
| A6 | **Patientenzustand ≠ Messwert** | Die Physiological Engine erzeugt den „wahren“ Zustand. Die Device State Engine entscheidet über Sensoren, Messdauer, Artefakte und Fehler und damit, was angezeigt wird (Masterprompt §13). |
| A7 | **Alle Eingaben als abstrakte Input-Events** (`down` / `up` / `rotate` / `press`, mit Zeitstempel und Quelle) | Touch, Maus, Tastatur, spätere Hardware (Encoder, Taster) und Remote speisen dieselbe Pipeline. Langdruck-Logik (3 s, 8 s) zentral in der Input Engine. |
| A8 | **Menüs und Konfiguration als Daten** (deklarativer Menübaum, Konfigurationsschema, Geräteprofil) | Der Menübaum (MENU_TREE.md) wird Datenquelle *und* Testgrundlage. SW-Versionen und Optionen werden als Profile abgebildet, nicht als `if`-Verzweigungen. |

## 2. Komponenten (Masterprompt §20)

```
┌──────────────────────────────── Browser (iPad, Device) ────────────────────────────────┐
│  A Device UI ──────── Display-Renderer (Canvas 640×480) + Front (SVG) + LED/Wheel-Light │
│        ▲ liest nur                                                                      │
│  ┌─────┴─────────────── Simulation Core (pure TS, deterministisch) ───────────────────┐ │
│  │ B Input Engine → C Device State Engine (Modi, Menüs, Module, Therapie-Automaten)    │ │
│  │                    │            ▲                                                    │ │
│  │ D Physiological ───┘   F Alarm Engine   H Event Engine (zeitgestempeltes Log)       │ │
│  │ E Waveform Engine (Sample-Generator, entkoppelt von rAF)                            │ │
│  │ K Configuration Mgmt (Geräteprofil, SW-Version, Optionen, Betreiberkonfig, Kalib.)  │ │
│  └─────────────────────────────────────────────────────────────────────────────────────┘ │
│  G Audio Engine (Web Audio, Synthese + Samples)     I Communication Layer (WebSocket)   │
└──────────────────────────────────────────────────────────┬──────────────────────────────┘
                                                           │ WSS (LAN)
┌──────────────────────── Lokaler Server (Node.js) ────────┴──────────────────────────────┐
│ Sitzungsverwaltung · Rollen (Teilnehmer/Instruktor/Beobachter) · J Scenario Engine       │
│ Zeitbasis · Event-Store (SQLite) · statische Auslieferung (PWA) · später Video/Audio     │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

| Komponente | Verantwortung | Wichtigste Schnittstellen |
|---|---|---|
| **A Device UI** | Zeichnet ausschließlich den sichtbaren Gerätezustand. Keine Logik. | `render(deviceView, waveformBuffers, t)` |
| **B Input Engine** | Normalisiert Eingaben, erkennt kurz/lang/halten (konfigurierbare Schwellen 3 s, 8 s), Encoder-Beschleunigung, Sperren (Home-Sperre, Paddle-Ausnahme) | `InputEvent {control, action, delta?, t, source}` → `DeviceCommand` |
| **C Device State Engine** | Hierarchische Zustandsmaschine: Module (Monitor, P-Box, Defi) × Verbindung × Modus (Monitor/AED/Manuell/Pacer/R-EKG/Demo) × Menüebene × Dialoge; Therapie-Automaten (Laden → Bereit 30 s → Schock/Entladung) | erzeugt `DeviceView` + Events |
| **D Physiological Engine** | „Wahrer“ Patientenzustand: Rhythmus, HF, Kreislauf (perfundierend ja/nein → PEA), SpO₂, etCO₂, AF, RR, Temperatur; Trends über Zeit; Therapieeffekte **nur** laut Szenario | `PatientState`, `applyIntervention()` |
| **E Waveform Engine** | Erzeugt Samples in fester Abtastrate (z. B. 250/500 Hz) aus Zustand + Morphologie-Modellen je Ableitung, inkl. Artefakte, CPR-Artefakt, Filter, Pacer-Spikes, Pleth/CO₂/IBD konsistent zum EKG (elektromechanische Kopplung) | Ringpuffer je Kanal; Renderer liest nach Sweep-Geschwindigkeit (mm/s → px/s) |
| **F Alarm Engine** | Grenzwerte, Prioritäten, Verzögerungen (5 s / 30 s), aktiv/inaktiv, Historie (256), Unterdrückung, Covert/Klinik, Defi-Modus-Regeln | `AlarmState` → UI, Audio, LED |
| **G Audio Engine** | Alarmtöne nach Tab. A-12 (Synthese), QRS-/Pulston, Metronom, Hochlade- und Bereitton, Tastentöne, Sprachansagen (Samples), Priorisierung und Ducking | iOS-Freischaltung beim ersten Tastendruck (Einschalten = Geste) |
| **H Event Engine** | Append-only Log aller Bedien-, Geräte-, Alarm- und Therapieereignisse mit Sim-Zeit | später Grundlage für Debriefing und Einsatzprotokoll |
| **I Communication Layer** | WebSocket mit Reconnect, Sequenznummern, Zeitabgleich (NTP-ähnlich), Snapshots und Deltas | Rollen-Tokens |
| **J Scenario Engine** | (später) Abläufe, Trigger, Verläufe. Phase 1 nur Schnittstelle + Dev-Panel | |
| **K Configuration Mgmt** | `DeviceProfile` (Variante, SW-Version, Optionen, Tastatur-Layout), `OperatorConfig` (Anhang D als Default), `Calibration` (mm/px, Offset, Rotation) | JSON, versioniert |

**Dev-/Testoberfläche** (Masterprompt §6): eigene Route `/dev` auf einem *anderen* Gerät bzw. Fenster. Sie greift über dieselbe Command-Schnittstelle zu, die später die Instruktorensteuerung nutzt. Sie ist nie Teil der Geräteansicht.

## 3. Technologieauswahl (Masterprompt §21)

| Bereich | Wahl | Alternativen / Begründung |
|---|---|---|
| Sprache | TypeScript (strict) | A1 |
| Build | Vite, pnpm-Workspaces (Monorepo) | schnell, PWA-Plugin, keine schwere Infrastruktur |
| Device-Rendering | Canvas 2D (+ OffscreenCanvas wo möglich) | WebGL erst bei nachgewiesenem Performancebedarf. Canvas 2D erreicht auf iPads mit 640 × 480 logischer Fläche sicher 60 fps (*zu messen*, TEST_PLAN P-01) |
| Front / Instruktor-UI | SVG; Instruktor-/Dev-UI mit Preact oder React | Instruktor-UI darf „modern“ sein, das Gerät nicht |
| Schrift | **Bitmap-Font aus Original-Screenshots** oder Herstellerfont (Freigabe!) | Pixelgenauigkeit. Systemfonts rendern auf iOS und Windows unterschiedlich. |
| Audio | Web Audio API | Synthese für spezifizierte Töne, AudioBuffer für Sprachansagen |
| Server | Node.js 22 LTS, Fastify + `ws`, SQLite (better-sqlite3) | eine Laufzeit, Dateien lokal, kein Cloud-Zwang |
| Tests | Vitest (Unit/Integration), Playwright (E2E, visuelle Regression, WebKit = Safari-Engine), Pixel-Diff (pixelmatch) gegen Referenz-Screenshots | |
| Auslieferung | PWA (Manifest + Service Worker, offline), optional Docker | |

### HTTPS im lokalen Netz (Masterprompt §8)
Service Worker (Offline/PWA), später Kamera und Mikrofon (`getUserMedia`) und Wake Lock erfordern einen **Secure Context**. Ein iPad, das `http://192.168.x.x` aufruft, hat keinen. Empfehlung:
- eigene lokale CA (z. B. mit `mkcert`), Serverzertifikat für einen festen Namen (`resqsim.local` bzw. feste IP)
- CA-Profil einmalig auf jedem iPad installieren und vertrauen (Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen)
- feste IP bzw. DHCP-Reservierung am Simulations-Router
- *zu verifizieren auf echter Hardware* (TEST_PLAN B-03)

## 4. Hosting-Optionen (Masterprompt §8)

| Option | Kosten (ca.) | Stabilität | Wartung | Bewertung für eine ehrenamtliche Dienststelle |
|---|---|---|---|---|
| **Mini-PC (Intel N100/N150, 16 GB, SSD) + eigener WLAN-Router** | 200–350 € | hoch, lüfterarm, 24/7-fähig | gering (Autostart-Dienst) | **Empfehlung.** Fest im Simulationsraum, später auch Video-Recording |
| Vorhandener Windows-PC/Notebook | 0 € | mittel (Updates, Energiesparen) | mittel | gut für Entwicklung und Übergang |
| Raspberry Pi 5 | 100–150 € | gut | gering bis mittel | reicht für Phase 1, knapp für spätere Video-Aufzeichnung |
| Docker auf NAS | vorhanden? | hoch | mittel | Option, wenn ein NAS existiert |
| Cloud | laufend | abhängig vom Internet | – | **ausgeschlossen** (Offline-Pflicht) |

Netz: dedizierter WLAN-Router/Access Point für die Simulation (eigene SSID, kein Internet nötig). Teilnehmer-iPad, Instruktoren-Geräte und Server im selben Netz.

## 5. iPad-Konfiguration (Inventur Punkt 13)

**Ausgangslage:** Das Originaldisplay ist 4:3 mit 171 × 128 mm sichtbarer Fläche.

| Modell | Seitenverhältnis | aktive Fläche (ca.) | Original-Display 1:1 darstellbar? | Bemerkung |
|---|---|---|---|---|
| iPad 10,2″ (7.–9. Gen.) 2160 × 1620 | **4:3 exakt** | 207 × 156 mm | **ja** (Rand ≈ 18 × 14 mm je Seite) | ideal für Variante 2. Nach meinem Stand nicht mehr neu erhältlich → refurbished; Lightning |
| iPad 11″ (A16) 2360 × 1640 | 1,44 | 227 × 158 mm | ja, seitlich Rand | USB-C, aktuell erhältlich (*Preis/Verfügbarkeit prüfen*) |
| iPad Air 11″ / 13″ | 1,43 / 1,33 | 228 × 158 / 263 × 197 mm | ja | 13″ für Variante 1 interessant |
| iPad mini 8,3″ | 1,52 | ~177 × 116 mm | **nein** (Höhe 116 < 128 mm) | ungeeignet für 1:1 |

**Empfehlung:**
- **Variante 2 (physische Front, Display 1:1):** iPad 11″ (A16) oder iPad 10,2″ (refurbished). Die Simulation rendert den 171 × 128 mm-Bereich exakt, der Rest wird vom Gehäuse abgedeckt.
- **Variante 1 (virtuelle Front):** Die Monitoreinheit ist 305 × 295 mm groß und passt auf kein iPad im Maßstab 1:1. Auf einem 13″-iPad sind ca. 0,65:1 möglich. Variante 1 eignet sich für Desktop, Schulung am Tisch und Entwicklung, **Variante 2 ist das Zielbild für das Gehäuse.**
- Betrieb: **Geführter Zugriff** (Guided Access) gegen das Verlassen der App und gegen Home-Gesten, PWA im Standalone-Modus, Auto-Sperre aus, Helligkeit fix, Rotation gesperrt. Kalibrierung per Lineal-Testbild (K-Calibration).
- Hinweis: Die Pixeldichte des iPads (264 ppi) ist höher als beim Original (≈ 95 ppi). Ein Original-Pixel wird auf ≈ 2,78 iPad-Pixel abgebildet (nicht ganzzahlig) → im Kalibriermodus wählbar zwischen „exakt mm“ (leichte Interpolation, abschaltbar) und „ganzzahlig 3× / 2×“ (pixelscharf, minimal größer oder kleiner). → Q-012

## 6. Konzept physische Bedienelemente (Inventur Punkt 14)

**Bestand am Original:** 16 Tasten + 7 Softkeys + Dreh-/Drückrad mit RGB-Alarmleuchte + 2 Status-LEDs (+ P-Box, Paddles).

| Ansatz | Pro | Contra | Bewertung |
|---|---|---|---|
| **Mikrocontroller (ESP32-S3) → WLAN → WebSocket zum Server bzw. Gerät** | browserunabhängig, bidirektional (**LED-Ausgänge** für Alarmleuchte, Status-LEDs, Lade-LED), beliebig viele Tasten, präzise Zeitstempel | WLAN-Latenz (typisch < 20 ms, *messen*), Stromversorgung im Gehäuse | **Empfehlung** |
| USB-HID-Tastatur (RP2040/ESP32-S3) per USB-C | sehr geringe Latenz, kein Netz | nur Eingabe, keine LED-Rückmeldung; Safari-Tastencodes eingeschränkt (*F13–F24 zu testen*); Lightning-iPad braucht Adapter | Fallback |
| Bluetooth-HID | kabellos | wie USB-HID, plus Pairing-Probleme | nicht empfohlen |
| Rotary Encoder (inkremental mit Taster, 16 Rasten) | Original-Haptik | Original: 16 Rasten pro Umdrehung (Q-013 geklärt) | Komponente |

**Architekturfolge:** Die Input Engine hat von Beginn an eine `source`-Abstraktion (`touch | mouse | keyboard | hid | net`). Die Device State Engine erzeugt `OutputEvents` (LED-Farben, Blinkmuster laut Tab. A-12) für die virtuelle Front *und* für Hardware.

## 7. Repository-Struktur (ursprünglicher Vorschlag, umgesetzt siehe Abschnitt 0 und CLAUDE.md)

```
MJ_RESQSIM/
├── docs/                        ← Projektdokumente (dieses Verzeichnis)
├── apps/
│   ├── c3-device/               ← Geräteansicht (PWA)
│   ├── dev-panel/               ← Test-/Entwicklungsoberfläche
│   └── server/                  ← lokaler Sitzungsserver
├── packages/
│   ├── sim-core/                ← Input, Device State, Alarm, Event (pure TS)
│   ├── physio/                  ← Physiological Engine
│   ├── waveform/                ← Waveform Engine
│   ├── c3-profile/              ← Menübaum, Konfigschema, Werkseinstellungen, Geräteprofile (Daten)
│   └── protocol/                ← gemeinsame Typen für Kommunikation
├── reference/                   ← NICHT im Git (Herstellerunterlagen, Screenshots, Audio) → .gitignore
└── notebooks/                   ← Experimente (ONVIF usw.)
```

**Rechtliches:** Herstellerunterlagen, Original-Screenshots, Fonts und Audiodateien gehören **nicht** in ein öffentliches Repository. Sie liegen lokal im ignorierten `reference/`-Ordner, bis der Umfang der Herstellerfreigabe schriftlich geklärt ist (Q-031). Ausnahme: corpuls-Logo und Wortmarke „corpuls³“ sind vom Hersteller freigegeben (2026-12-10) und liegen in `apps/monitor/src/assets/`. **Achtung:** Das Repo ist öffentlich und enthält auch Geräteansagen (`apps/monitor/public/voice`), deren Freigabe offen ist (Q-032).
