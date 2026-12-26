# MJ_RESQSIM

Ausbildungssimulation eines corpuls3-Defibrillators/Monitors mit Instruktor-App, Szenariotraining und Debriefing
für den Rettungsdienst (ÖRK, Salzburg). Kein Medizinprodukt. Sprache: Code, Bezeichner, Kommentare, Docstrings, Testnamen, Branch-Namen und Commits auf Englisch (neuer und geänderter Code; bestehende deutsche Kommentare werden nicht pauschal übersetzt); Oberflächentexte für die Nutzer und Doku (`docs/`, READMEs) auf Deutsch.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `packages/sim-core` | Simulationskern in reinem TypeScript, deterministisch, eigene Simulationsuhr (kein `Date.now()`): Gerätezustand und Bedienung (`device.ts` als Schnittstelle, Teilsysteme in `device/`), Physiologie/Rhythmen (`physio.ts`), Messwerte (`monitor.ts`), Alarme, Konfiguration, Journal |
| `packages/web-shared` | gemeinsamer Browser-Code: Steuerprotokoll und Relay (`control.ts`, `relay.ts`), Hub-Verbindung, Video/Audio-Streams, Abgleich Monitor ↔ Kamera, DOM-Helfer, RESQSIM-Logos |
| `apps/monitor` | corpuls3-Gerät: 640 × 480-Canvas, Frontplatte, Ausdrucke, Audio, Spiegelung an den Hub |
| `apps/instructor` | Instruktor-App: Patient steuern, Szenarien (`src/scenarios.ts`), Debriefing |
| `apps/center` | Zentrale: Training aufbauen (Geräte, Kameras, Mikrofone, Netzwerk) |
| `apps/audience` | Publikumsansicht (Beamer), Kamera-Seite (Handy als Kamera) und Beobachter-Seite (Rollen am Handy) |
| `apps/explainer` | 3D-Erklärseite des ganzen Aufbaus (Three.js, eigener Build → `dist/explainer/index.html`, nicht über den Hub) |
| `vite.config.ts`, `e2e/` | ein Vite-Build für alle Seiten unter festen Adressen (`/`, `/instructor.html`, `/center.html`, `/audience.html`, `/camera.html`, `/observer.html`); Browser-Tests |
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
- **Szenarien:** alle mitgelieferten Szenarien in `apps/instructor/src/scenarios.ts`, keine weiteren Dateien.
- **Aussehen des Instruktors:** verbindlich ist `docs/UI_INSTRUKTOR.md` (Farben hell/dunkel, Schrift, Radien, Bausteine). Vor jeder Änderung an der Oberfläche lesen, vorhandene Bausteine nehmen, Abweichungen zuerst dort festhalten.
- **Instruktor-Oberfläche:** in der Übung kein Scrollen, kein Header außer der schmalen Kopfzeile (Fall, Fortschritt, Uhr, „Mehr“), nichts verschiebt sich beim Antippen, Schalter flackern nicht.
- **Fehler:** Ein bemerkter Fehler wird an der Ursache behoben und mit einem Regressionstest abgesichert, nicht nur gemeldet.
- **Commits:** `feat(<bereich>): …`, `fix(<bereich>): …`, `chore: …`, `docs: …`, Beschreibung auf Englisch (Branch-Namen ebenso, z. B. `refactor/split-apps`). Bereich = der Teil, der sich ändert: `c3sim` nur für die Gerätesimulation (sim-core, monitor, instructor), sonst `hub`, `center`, `audience`, `web-shared`, `cameras`, `mics` (betrifft Hub und Zentrale gemeinsam) oder `pi` (`scripts/pi`). Vorher `npm run check`.
