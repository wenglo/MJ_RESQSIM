---
name: verify-device-fidelity
description: Verwenden bei jeder Änderung am simulierten corpuls3 in RESQSIM, also an Tasten, Drehrad, Softkeys, Menüs, Dialogen, Anzeige, Alarmen, Tönen, Sprachansagen, NIBD, Defi, Schrittmacher, Ruhe-EKG, Ausdrucken oder Gerätezeiten (packages/sim-core, apps/monitor). Ebenso bei „verhält sich das wie am Original?“, bei ANNAHME-Stellen und wenn neue Fotos, Videos oder Aufnahmen vom Gerät vorliegen.
---

# Gerätetreue prüfen

Maßstab ist das Originalgerät, nicht das, was naheliegt oder schöner wäre. Wer am Simulator lernt, greift am echten Gerät genauso.

**Grundregel:** Jedes Geräteverhalten hat eine Quelle oder trägt die Markierung `ANNAHME`. Es gibt nichts dazwischen.

Für Medizin (Physiologie, Dosierungen, Vitalwerte) gilt der Skill `verify-medical-accuracy`.

## Quellen

Bei Widerspruch gilt die weiter oben stehende Quelle.

| Rang | Quelle | Zitieren als |
|---|---|---|
| 1 | Fotos, Videos, Töne und Screenshots des Geräts Mattsee | `Gerät Mattsee, 2026-12-09` |
| 2 | Gebrauchsanweisung V4.3 (SW 4.3) | `GAN S. 80`, `GAN Tab. A-23` |
| 3 | Produkttraining SW 3.1, älterer Softwarestand | `SW31`, Abweichung zur GAN nennen |

- **Einstellung oder Verhalten:** Am Gerät Mattsee können Werte vom Betreiber eingestellt sein. Weicht ein Wert von der GAN ab, beides im Kommentar nennen (Vorbild: Alarmgrenzen in `alarms.ts`).
- **corpuls3T:** Touchbedienung gehört zu dieser Variante und wird nicht nachgebildet.
- **GAN-Seiten** sind gedruckte Seitenzahlen; PDF-Seite = gedruckte Seite + 14.
- **Originale liegen nur lokal** in `reference/` und werden nie committet. Fehlen sie, etwa in Cloud-Sitzungen, sind `docs/DEVICE_REFERENCE.md`, `docs/MENU_TREE.md` und die Quellenangaben im Code die Grundlage. Zitiere nur Seiten, die du gelesen hast oder die dort schon stehen.

## Ablauf

### 1. Belegen

Suche die Funktion in dieser Reihenfolge: `docs/VALIDATION_MATRIX.md` (Anforderung, Fundstelle, Status), `docs/DEVICE_REFERENCE.md` oder `docs/MENU_TREE.md`, `docs/OPEN_QUESTIONS.md`, Kommentar im Code. Liegt `reference/` vor, lies die Stelle im Original nach.

### 2. Umsetzen

| Bereich | Ort |
|---|---|
| Gerätedaten mit Quelle (Zeiten, Energiestufen, Hauptmenü) | `packages/sim-core/src/profile.ts` |
| Tasten, Drehrad, Langdruck | `input.ts`, `device.ts` |
| Menüs, Dialoge, Listen, Therapie, HLW, Telemetrie | `device/` |
| Felder der Konfigurationsdialoge | `config.ts` |
| Messwerte, NIBD, Sensoren · Alarme | `monitor.ts` · `alarms.ts` |
| Darstellung auf 640 × 480 | `apps/monitor/src/render.ts`, `screen/` |
| Frontplatte · Töne · Ausdrucke | `front.ts` · `audio.ts` · `printout.ts`, `print/` |

- Verhalten gehört in den Simulationskern, die Darstellung in `apps/monitor`. Der Kern bleibt deterministisch: Zeit nur aus der Simulationsuhr.
- Jeder Menüpunkt hat eine sichtbare Wirkung laut Quelle. Kein Platzhalter und kein „nicht nachgebildet“. Was real eine Gegenstelle braucht, zeigt das Verhalten des Geräts ohne sie, z. B. „nicht verbunden“.
- Wortlaut, Abkürzungen und Schreibweise vom Gerät übernehmen, auch wenn sie uneinheitlich wirken.
- Sprachansagen bleiben männlich. Der Drucker bleibt leiser als Alarm- und Ladetöne.

### 3. Quelle oder Annahme festhalten

Für Konstanten in `profile.ts` gibt es dafür Helfer:

```ts
readyHoldMs: gan(30_000, 'S. 74, 80'),
shutdownMs: assumption(3000, 'Dauer Herunterfahren'),
```

Sonst steht es im Kommentar: `// ANNAHME: duration not documented in the GAN`. Das Schlagwort bleibt deutsch, damit eine Suche alle Stellen findet.

Eine Annahme braucht drei Dinge:
1. die Markierung im Code mit dem, was offen ist
2. eine Zeile in `docs/CHECKLISTE_GERAETETERMIN.md`: was am Gerät zu tun ist und welche Stelle im Simulator es betrifft
3. die Nennung im Bericht an den Nutzer

Ist die Frage grundsätzlicher Art, etwa Softwarestand oder Bedienlogik, kommt sie zusätzlich in `docs/OPEN_QUESTIONS.md`.

### 4. Absichern

Test in `packages/sim-core/test` mit der Quelle im Namen oder Kommentar, dann `npm test` und die Browser-Suites:

| Geändert | Suites |
|---|---|
| Bildschirm, Menüs, Dialoge | `screens` |
| Tasten | `keys` |
| Schrittmacher · Ruhe-EKG · Ausdrucke | `pacer` · `rekg` · `printouts` |
| Zeichnen, Kurven | `screens perf` |

`screens` vergleicht mit den Sollbildern des Simulators, nicht mit dem Original. Ein bestandener Lauf belegt also keine Gerätetreue. Nur wenn Screenshots vom Gerät in `reference/gan-screenshots/` liegen, misst die Suite auch die Abweichung vom Original.

### 5. Nachziehen

- `docs/VALIDATION_MATRIX.md`: Simulationsverhalten, Status, Test. „Getestet“ nur mit einem benannten Test. „Am Originalgerät validiert“ nur nach einem Abgleich am Gerät durch Menschen, nie aufgrund der GAN.
- `docs/DEVICE_REFERENCE.md` oder `docs/MENU_TREE.md`: bei neuen Erkenntnissen über das Gerät.

## Neues Material vom Gerät

1. Material nach `reference/` legen und mit `git status` prüfen, dass nichts davon erfasst wird.
2. Zu jeder Aufnahme die Zeile der Checkliste und die `ANNAHME`-Stelle suchen (`grep -rn ANNAHME packages apps`).
3. Wert übernehmen, `ANNAHME` durch `Gerät Mattsee, <Datum>` ersetzen, in `profile.ts` auch `verified: true` setzen.
4. Regressionstest mit dem gemessenen Wert schreiben.
5. Checkliste abhaken, offene Frage als geklärt eintragen, Matrix nachziehen.

Was das Material nicht eindeutig zeigt, bleibt `ANNAHME`.

## Bericht

Nenne kurz: was geändert wurde, die Quelle je Verhalten, welche Annahmen neu, geklärt oder weiter offen sind und was nur am Originalgerät geprüft werden kann. Danach folgt `verify-change-before-commit`.
