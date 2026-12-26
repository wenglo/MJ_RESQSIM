---
name: fertig-pruefen
description: Abschluss-Check für RESQSIM, bevor eine Änderung als fertig gemeldet oder committet wird. Verwenden nach jeder Code-Änderung in sim-core, web-shared, apps/* oder resqsim-hub und immer, wenn der Nutzer „fertig?“, „prüf das“, „commit“ oder Ähnliches sagt.
---

# Fertig prüfen

Eine Änderung ist erst fertig, wenn alle zutreffenden Schritte bestanden sind. Melde nie „erledigt“, ohne das geprüft zu haben.

## 1. Typen, Lint und Unit-Tests (immer)

Im Projektordner:

```powershell
npm run check
```

`npm run check` führt Typecheck, ESLint, Ruff, die Vitest-Tests aller Workspaces (`sim-core`, `web-shared`, `monitor`, `instructor`) und die Hub-Tests aus. Lint-Fehler werden behoben, nicht per `eslint-disable`/`noqa` stummgeschaltet (Ausnahme: begründet im Kommentar).

## 2. Browser-Tests (je nach Änderung)

Im Repo-Ordner (`e2e/`). Die Suites laufen nacheinander in Headless-Chrome mit eigenem Server:

| Geändert | Suites |
|---|---|
| Instruktor-Oberfläche | `npm run e2e -- stable layout fit` |
| Szenarien, Szenario-Ablauf | `npm run e2e -- scenario fit` |
| Debriefing | `npm run e2e -- debrief` |
| Gerät: Tasten, Drehrad, Menüs | `npm run e2e -- keys values markers` |
| Gerät: Defi, Pacer, R-EKG, Ausdrucke | `npm run e2e -- pacer rekg printouts` |
| Steuerung, mehrere Geräte | `npm run e2e -- control two-devices mirror` |
| Größere oder unklare Änderung | `npm run e2e` (alle) |

Browser-Tests legen nie Dateien im Download-Ordner des Nutzers ab.

## 3. Projektregeln (Sichtprüfung des Diffs)

- **Medizin:** Wurden Medikamente, Werte oder Maßnahmen geändert, ist der Skill `medizin-check` gelaufen.
- **Gerätetreue:** Jeder Menüpunkt hat seine Funktion laut GAN, kein „nicht nachgebildet“. Die Sprachansagen bleiben männlich, der Drucker bleibt leiser als Alarm- und Ladetöne.
- **Instruktor:** In der Übung kein Scrollen, kein Header außer der schmalen Kopfzeile, nichts verschiebt sich beim Antippen, Schalter springen nicht zurück, keine Emojis.
- **Szenarien:** Nur in `apps/instructor/src/scenarios.ts`.
- Unbelegte Details sind im Code als `ANNAHME` markiert.

## 4. Fehler

Findest du dabei einen Fehler, auch einen nebenbei: Ursache finden, beheben, Regressionstest schreiben, erneut prüfen. Schreib nie „Ursache nicht untersucht“ oder „vermutlich“ in den Bericht.

## 5. Dokumentation (wenn betroffen)

- `docs/CHANGELOG.md`: neue Funktionen und Korrekturen
- `docs/VALIDATION_MATRIX.md`: Status einer Anforderung geändert
- `docs/OPEN_QUESTIONS.md`: Frage geklärt oder neu entstanden
- `docs/PROJECT_STATE.md`: bei einem Meilenstein

## 6. Commit (nur wenn der Nutzer es will)

Stil wie bisher: `feat(c3sim): …`, `fix(c3sim): …`, `docs: …`, Beschreibung auf Deutsch.

## Bericht

Kurz: welche Prüfungen gelaufen und bestanden sind, was behoben wurde und was nicht geprüft werden konnte (z. B. echtes iPad, Originalgerät).
