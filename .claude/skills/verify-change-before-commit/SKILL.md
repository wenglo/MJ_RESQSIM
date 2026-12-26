---
name: verify-change-before-commit
description: Verwenden nach jeder Änderung an Code, Szenarien oder Oberflächen von RESQSIM (packages/*, apps/*, scripts/*, e2e), bevor sie als fertig gemeldet, committet oder gepusht wird, und wenn der Nutzer „fertig?“, „prüf das“, „commit“ oder Ähnliches sagt.
---

# Änderung vor dem Commit prüfen

Eine Änderung ist fertig, wenn alle zutreffenden Schritte bestanden sind. Melde nichts als erledigt, dessen Prüfung du nicht in dieser Sitzung gesehen hast.

## 1. Typen, Lint, Unit-Tests (immer)

```
npm run check
```

Führt im Repo-Ordner Typecheck, ESLint, Ruff, die Vitest-Tests aller Workspaces und die Python-Tests des Hubs aus. Lint-Fehler beheben, nicht mit `eslint-disable` oder `noqa` stummschalten; eine Ausnahme braucht eine Begründung im Kommentar.

## 2. Browser-Tests (je nach Änderung)

Aufruf: `npm run e2e -- <suites>`. Der Runner startet einen eigenen Server. Findet er keinen Browser, den Pfad in `CHROME` angeben.

| Geändert | Suites |
|---|---|
| Instruktor: Layout, Bedienung | `stable layout usability touch a11y fit` |
| Instruktor: Farben, Schrift | `theme layout` |
| Instruktor: Werte, Entwürfe, Übergänge | `values jump retarget transitions` |
| Szenarien und Szenario-Ablauf | `scenario restart fit` |
| Debriefing | `debrief` |
| Gerät: Tasten, Marker | `keys markers monkey` |
| Gerät: Schrittmacher, Ruhe-EKG, Ausdrucke | `pacer rekg printouts` |
| Gerät: Bildschirm, Menüs, Zeichnen | `screens perf` |
| Steuerprotokoll, Relay, `web-shared` | `control mirror two-devices restart` |
| Zentrale | `center` |
| Beobachter, Video, Hub-Anbindung | `observers video`, nur gegen einen echten Hub |
| Build, `vite.config.ts` | `built` |
| Größer oder unklar | alle: `npm run e2e` |

- **Lange Läufe:** `fit` dauert bis zu 25, `stable` bis zu 15 Minuten. Im Hintergrund starten und das Ergebnis abwarten.
- **`observers` und `video`:** Ohne `BASE` werden sie übersprungen; das zählt nicht als bestanden. `BASE` nie auf einen Hub richten, der gerade für ein Training läuft: `video` legt eine Aufnahme an und löscht sie wieder.
- **`screens`:** Sollbilder nur bei gewollter Änderung mit `E2E_UPDATE=1` erneuern und danach im Diff ansehen.
- **3D-Erklärseite** (`apps/explainer`): `npm run check:explainer` statt einer Suite.

## 3. Projektregeln (Diff durchsehen)

- **Medizin:** Bei geänderten Medikamenten, Werten oder Maßnahmen ist `verify-medical-accuracy` gelaufen.
- **Gerätetreue:** Bei Änderungen am simulierten Gerät ist `verify-device-fidelity` gelaufen. Jeder Menüpunkt hat seine Funktion, kein „nicht nachgebildet“. Sprachansagen bleiben männlich, der Drucker leiser als Alarm- und Ladetöne. Unbelegtes ist als `ANNAHME` markiert.
- **Instruktor:** Bei sichtbaren Änderungen ist `design-instructor-ui` angewendet, das Ergebnis entspricht `docs/UI_INSTRUKTOR.md`. In der Übung kein Scrollen, kein Header außer der schmalen Kopfzeile, nichts verschiebt sich beim Antippen, Schalter flackern nicht, keine Emojis. Für Zentrale und übrige Bedienseiten gilt `docs/STYLEGUIDE.md`.
- **Simulationskern:** deterministisch mit eigener Simulationsuhr, kein `Date.now()` in `packages/sim-core`.
- **Szenarien:** nur in `apps/instructor/src/scenarios.ts`.
- **Sprache:** neuer Code, Kommentare und Testnamen englisch; Oberflächentexte und Doku deutsch.
- **Nie committen:** `reference/`, Zugangsdaten, `apps/resqsim-hub/data/`.

## 4. Fehler

Jeder gefundene Fehler, auch ein nebenbei bemerkter: Ursache finden, beheben, mit Regressionstest absichern, betroffene Prüfungen wiederholen. Eine Vermutung ist keine Ursache.

## 5. Dokumentation (wenn betroffen)

| Datei | Wann |
|---|---|
| `docs/CHANGELOG.md`, Abschnitt „Unreleased“ | neue Funktion oder Korrektur |
| `docs/UI_INSTRUKTOR.md` | Aussehen des Instruktors weicht ab; vor dem Code ändern |
| `docs/VALIDATION_MATRIX.md` | Status einer Anforderung geändert |
| `docs/OPEN_QUESTIONS.md` | Frage geklärt oder neu entstanden |
| `docs/PROJECT_STATE.md` | Meilenstein erreicht |
| `e2e/README.md` | Suite neu oder geändert |

## 6. Commit (nur wenn der Nutzer es will)

`feat(<bereich>): …`, `fix(<bereich>): …`, `docs: …` oder `chore: …`, **Beschreibung auf Englisch**. Die Bereiche und wofür sie gelten, stehen in `CLAUDE.md`.

## Bericht

Nenne kurz: welche Prüfungen bestanden sind, was behoben wurde und was nicht geprüft werden konnte, mit Grund (z. B. übersprungene Suite, echtes iPad, Originalgerät).
