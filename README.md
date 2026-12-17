# MJ_RESQSIM
A Rescue Simulation Platform by Jakob and Markus

Ausbildungssimulation eines corpuls3 (Monitor/Defibrillator) mit Instruktor-App, Szenariotraining und Debriefing.
⚠ Kein Medizinprodukt.

## Starten (Monitor, Instruktor, Publikum, Zentrale, Kameras)
Im Startmenü bzw. in der Taskleiste auf **RESQSIM** (einmalig anlegen: `npm run shortcut`) oder Doppelklick auf **`RESQSIM_starten.cmd`** (oder `npm start`), beenden mit **RESQSIM beenden** bzw. **`RESQSIM_beenden.cmd`** (oder `npm run stop`) – Details: [apps/resqsim-hub/README.md](apps/resqsim-hub/README.md)

## Entwickeln
```
npm install
npm run dev       # Gerät + Instruktor im Browser
npm run check     # Typecheck, Lint (ESLint, Ruff) und alle Unit-Tests
npm run e2e       # Browser-Tests
```

| Teil | Beschreibung |
|---|---|
| [packages/sim-core](packages/sim-core) | Simulationskern (Gerät, Physiologie, Alarme) |
| [packages/web-shared](packages/web-shared) | gemeinsamer Browser-Code (Steuerprotokoll, Relay, Hub, Streams) |
| [apps/monitor](apps/monitor/README.md) | corpuls3-Gerät |
| [apps/instructor](apps/instructor/README.md) | Instruktor-App mit Szenarien und Debriefing |
| [apps/center](apps/center) | Zentrale (Aufbau) |
| [apps/audience](apps/audience) | Publikum und Kamera-Seite |
| [e2e](e2e/README.md) | Browser-Systemtests |
| [apps/resqsim-hub](apps/resqsim-hub/README.md) | Server für den Einsatz (Kameras, Aufnahme, Tunnel) |
| [docs](docs) | Anforderungen, Gerätereferenz, Validierung, Changelog |

Projektregeln für Mitarbeit (auch mit Claude Code): [CLAUDE.md](CLAUDE.md)
