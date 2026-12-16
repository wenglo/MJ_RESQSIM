# MJ_RESQSIM
A Rescue Simulation Platform by Jakob and Markus

Ausbildungssimulation eines corpuls3 (Monitor/Defibrillator) mit Instruktor-App, Szenariotraining und Debriefing.
⚠ Kein Medizinprodukt.

## Starten (Monitor, Instruktor, Publikum, Zentrale, Kameras)
Doppelklick auf **`RESQSIM_starten.cmd`** (oder `npm start`), beenden mit **`RESQSIM_beenden.cmd`** (oder `npm run stop`) – Details: [apps/resqsim-hub/README.md](apps/resqsim-hub/README.md)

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
| [apps/c3-device](apps/c3-device/README.md) | Gerät und Instruktor-App |
| [apps/resqsim-hub](apps/resqsim-hub/README.md) | Server für den Einsatz (Kameras, Aufnahme, Tunnel) |
| [docs](docs) | Anforderungen, Gerätereferenz, Validierung, Changelog |

Projektregeln für Mitarbeit (auch mit Claude Code): [CLAUDE.md](CLAUDE.md)
