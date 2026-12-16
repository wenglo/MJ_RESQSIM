# MJ_RESQSIM

Ausbildungssimulation eines corpuls3-Defibrillators/Monitors mit Instruktor-App, Szenariotraining und Debriefing
für den Rettungsdienst (ÖRK, Salzburg). Kein Medizinprodukt. Sprache im Code, in Kommentaren, Commits und Doku: Deutsch.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `packages/sim-core` | Simulationskern in reinem TypeScript, deterministisch, eigene Simulationsuhr (kein `Date.now()`): Gerätezustand und Bedienung (`device.ts` als Schnittstelle, Teilsysteme in `device/`), Physiologie/Rhythmen (`physio.ts`), Messwerte (`monitor.ts`), Alarme, Konfiguration, Journal |
| `apps/c3-device` | Weboberfläche (Vite): Gerät mit 640 × 480-Canvas, Ausdrucken und Audio (`src/device`), Instruktor-App mit Szenarien und Debriefing (`src/instructor`), Zentrale (`src/center`), Kamera/Publikum (`src/av`); gemeinsam `src/control.ts` (Relay) und `src/dom.ts`. Browser-Tests in `e2e/` |
| `apps/resqsim-hub` | Python/FastAPI-Server für den Einsatz: liefert alle Seiten, Relay `/sim`, Kameras, Aufnahme, Export, Cloudflare-Tunnel |
| `docs/` | Anforderungen, Gerätereferenz, Menübaum, Validierungsmatrix, offene Fragen, Changelog |
| `fachwissen/` | ÖRK-Arzneimittellisten I/II (2024) und RK-Checklisten RS: verbindliche medizinische Quelle |
| `reference/` | Herstellerunterlagen, Original-Screenshots, Geräteaufnahmen; nur lokal, **nie committen** (Freigabe ungeklärt) |

## Befehle (im Repo-Ordner)

```
npm run check     # Typecheck + ESLint + Ruff + alle Unit-Tests (TS und Python) – vor jedem Commit
npm run dev       # Gerät + Instruktor mit Vite
npm start         # alles über den Hub (wie im Einsatz)
npm run e2e       # Browser-Tests (alle); einzelne Suites: npm run e2e -- scenario fit
```

Einzeln: `npm run typecheck`, `npm run lint`, `npm run lint:py`, `npm test`, `npm run test:py`.
Python läuft immer aus `apps/resqsim-hub/.venv` (über `scripts/hub-py.mjs`); Lint-Pakete: `requirements-dev.txt`.

## Regeln

- **Medizinisch korrekt:** Dosierungen, Altersgrenzen und Kontraindikationen nur nach `fachwissen/2024-02_Arzneimittellisten.pdf`, nie schätzen. Es werden nur Maßnahmen und Arzneimittel der Listen I/II erwartet, keine ärztlichen Maßnahmen.
- **Gerätetreue:** Maßstab ist das Originalgerät (Aufnahmen, Fotos, GAN). Jeder Menüpunkt hat seine Funktion, kein „nicht nachgebildet“. Unbelegte Details im Code als `ANNAHME` markieren.
- **Szenarien:** alle mitgelieferten Szenarien in `apps/c3-device/src/instructor/scenarios.ts`, keine weiteren Dateien.
- **Instruktor-Oberfläche:** kein Scrollen, kein Header, nichts verschiebt sich beim Antippen, Schalter flackern nicht.
- **Fehler:** Ein bemerkter Fehler wird an der Ursache behoben und mit einem Regressionstest abgesichert, nicht nur gemeldet.
- **Commits:** `feat(c3sim): …`, `fix(c3sim): …`, `chore: …`, `docs: …`, Beschreibung auf Deutsch. Vorher `npm run check`.
