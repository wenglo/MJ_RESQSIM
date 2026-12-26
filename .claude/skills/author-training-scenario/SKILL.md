---
name: author-training-scenario
description: Verwenden, wenn der Nutzer in RESQSIM ein neues Trainingsszenario, einen Fall, ein Kinder- oder Einstiegsszenario will oder Phasen, Maßnahmen, Auslöser, Saver, Alarmkarte, Skript oder Lernziele eines mitgelieferten Szenarios (apps/instructor/src/scenarios.ts) ändern möchte.
---

# Trainingsszenario schreiben

## Feste Regeln

- **Eine Datei:** Alle mitgelieferten Szenarien stehen in `apps/instructor/src/scenarios.ts`. Keine weitere Szenario-Datei anlegen.
- **Ohne Notarzt lösbar:** RS und NFS bewältigen jedes Szenario allein. Der Notarzt darf nachgefordert werden, ärztliche Maßnahmen werden nie erwartet.
- **Kompetenz markieren:** ohne Angabe RS, sonst `k('NFS' | 'NKA' | 'NKV', …)`. Die Stufen bauen aufeinander auf. Was in welche Stufe fällt, steht im Skill `verify-medical-accuracy`.
- **Alternativen nicht doppelt erwarten:** Ersetzt eine AML-II-Gabe die AML-I-Gabe derselben Wirkstoffgruppe, bekommt die AML-I-Maßnahme eine Obergrenze `bis`:
  - Adrenalin-Autoinjektor → Adrenalin i.m.: `{ ...k('NFS', …), bis: 'NFS' }`
  - Diazepam rektal/Midazolam bukkal → Midazolam i.v.: `{ ...k('NFS', …), bis: 'NKA' }`
- **Kein Team vorausgewählt:** `crew` ist nur ein Hinweis. Der Instruktor wählt das Niveau jedes Mal selbst.
- **Gerätezeit:** Zeit-Auslöser laufen auf der Gerätezeit (`Snapshot.now`), nie auf der Uhr des Tablets.

## Wohin damit

`BUILTIN` fasst die Gruppen in dieser Reihenfolge zusammen; sie ist zugleich die Reihenfolge der Bibliothek.

| Array | Inhalt | `id` | Besonderheit |
|---|---|---|---|
| `CORE` | Grundszenarien mit eigenem Verlauf | `b-…` | |
| `LIBRARY` | CRM-Szenarien der Dienststelle Mattsee | `k-<fach>-NN` | eigene Konstante `K_<FACH>_NN`, die im Array eingetragen wird; strengere Regeln siehe unten |
| `EASY` | leichter Einstieg | `e-…` | dreiphasig mit `good`, `late`, `toEnd` |
| `CHILD` | Kinder | `c-…` | `monitorKid` als Maßnahme |

**`LIBRARY` ist fachlich freigegeben.** Nenne dem Nutzer jede inhaltliche Änderung an diesen Szenarien ausdrücklich. Die Tests verlangen dort mindestens drei Phasen, mindestens einen nicht manuellen Auslöser, einen Auslöser mit `saver: 'scenario'` und genau 56 Szenarien; bei einem neuen die Zahl in `scenario.test.ts` anpassen.

## Aufbau

Die Typen stehen in `apps/instructor/src/scenarioModel.ts`. Vorlage ist das nächstliegende Szenario derselben Gruppe; für verzweigte Verläufe `b-vf`. Nutze die vorhandenen Helfer, statt Texte neu zu schreiben:

- Maßnahmen: `c()`, `k()`, `vitals()`, `abcde()`, `naCall()`, `pvk()`, `o2()`, `reeval()`, `handover()`
- Gruppen von Maßnahmen: `vfChecks()`, `peaChecks()`, `roscChecks()`, `traumaPain()`
- Patientenzustände: `arrest`, `VF`, `ROSC`
- Skript: `scriptOf()`

1. **Kopf:** `v: 1`, eindeutige `id`, `builtin: true`, `sensorsOff: true`, `difficulty` (`leicht | mittel | schwer`), `category` aus `CATEGORIES`.
2. **Alarmkarte `dispatch`:** Code aus `DISPATCH_CODES`, Stichwort, fiktiver Ort, Patient, Kräfte. `patient` muss das Alter nennen („weiblich, 7 Monate“), weil die Tests daran Altersgrenzen prüfen.
3. **`briefing`:** Meldebild, den Teilnehmern vorzulesen; verrät die Lösung nicht. **`info`:** Hintergrund und Lösung für den Instruktor.
4. **`script`:** Plenum mit Beobachtungsauftrag, Figurant mit wörtlichen Sätzen, Codewort, Patient auf Nachfrage (SAMPLER, Medikation mit Dosis, Allergien), Requisiten, Besetzung, `saverLife` (leichter) und `saverScenario` (schwerer). Beide Saver sind Pflicht.
5. **Lernziele:** `goals` medizinisch und messbar, `goalsCrm` nach den CRM-Leitsätzen.
6. **`phases`:** Die erste Phase hat `reset: true` und einen vollständigen Zustand. Jede Phase hat:
   - `p`: Patientenzustand, nach der ersten Phase nur die Abweichungen; `durS`: Übergangszeit in Sekunden
   - `note`: Befunde, die der Instruktor auf Nachfrage nennt (GCS, BZ, Haut, Lunge, Schmerz)
   - `checks`: erwartete Maßnahmen, mit `auto`, sobald das Gerät sie selbst erkennt (alle Werte: `AUTO_LABEL`)
   - `next`: mindestens ein Auslöser (alle Arten: `TRIGGER_LABEL`). Schrittmacher- und Kardioversions-Auslöser sind nicht erlaubt. Wege mit `saver: 'life' | 'scenario'` kommen zusätzlich, nie statt eines regulären Wegs.
7. **Kinder:** altersgerechte Normwerte, Dosen nach Alter und Gewicht genau aus der AML. Paracetamol Supp. nur bei Fieber mit Krampfanfall, nie als Schmerzmittel.

## Formulierung

| Thema | So | Nicht so |
|---|---|---|
| EKG | „12-Kanal-EKG abgeleitet und übermittelt“ | „STEMI erkannt“ |
| Kreislaufstillstand | „AED-Analyse: kein Schock empfohlen“ | „Asystolie erkannt“ |
| Becken | „Becken nicht bewegen, Schaufeltrage/Vakuummatratze, NA nachfordern“ | „Beckenschlinge angelegt“ |
| Medikament | `k('NFS', 'ASS 250 mg p.o. (AML I) – Kontraindikationen geprüft')` | ohne Dosis, Weg oder Liste |

Szenariotexte sind deutsch, Code-Kommentare und Bezeichner englisch. Keine Emojis; die Zeichen ✓ ✕ → ↺ sind erlaubt.

## Ablauf

1. Fehlen Fallidee, Zielgruppe (Erwachsene/Kind), Schwierigkeit oder Lernziele, frag gesammelt danach. Hat der Nutzer dir die Wahl überlassen, triff sie und nenne sie.
2. **`verify-medical-accuracy`** ausführen und die AML-Seiten lesen, bevor du Dosen und Maßnahmen schreibst.
3. Szenario nach dem Aufbau oben schreiben.
4. `npm test`: prüft unter anderem `checkScenario()`, Kompetenzen, Altersgrenzen und Alarmkarte für alle Szenarien.
5. `npm run e2e -- scenario fit`: `fit` misst jede Phase aller Szenarien in fünf Tablet-Ansichten und dauert bis zu 25 Minuten, also im Hintergrund starten. Passt etwas nicht auf den Schirm, den Text kürzen und nicht die Oberfläche ändern.
6. Mit **`verify-change-before-commit`** abschließen.
