---
name: szenario-erstellen
description: Erstellt oder überarbeitet ein mitgeliefertes Trainingsszenario für die RESQSIM-Instruktor-App (apps/c3-device/src/instructor/scenarios.ts). Verwenden, wenn der Nutzer ein neues Szenario, einen Fall, ein Kinder- oder Einstiegsszenario will oder Phasen, Maßnahmen, Auslöser, Skript oder Debriefing eines Szenarios ändern möchte.
---

# Szenario erstellen

## Feste Regeln

- **Eine Datei:** Alle mitgelieferten Szenarien stehen in `apps/c3-device/src/instructor/scenarios.ts`. Lege nie eine neue Szenario-Datei an.
- **Reihenfolge der Bibliothek:** `CORE` (Grundszenarien) → `LIBRARY` (CRM-Szenarien Mattsee) → `EASY` (Einstieg) → `CHILD` (Kinder). Ein neues Szenario kommt in das passende Array. `BUILTIN` fasst alle zusammen.
- **Ohne Notarzt lösbar:** RS und NFS müssen jedes Szenario allein bewältigen können. Der NA darf nachgefordert werden, ärztliche Maßnahmen werden aber nie erwartet.
- **Kompetenzstufen sind kumulativ:** keine Angabe = RS. `k('NFS', …)` = AML I. `k('NKA', …)` = AML II ohne Venenzugang. `k('NKV', …)` = Venenzugang, Infusion, alles i.v. Es gibt keine Stufen NKI oder NA.
- **Alternativen nicht doppelt erwarten:** Ersetzt eine AML-II-Gabe die AML-I-Gabe derselben Wirkstoffgruppe (Adrenalin-Autoinjektor → Adrenalin i.m., Diazepam rektal/Midazolam bukkal → Midazolam i.v.), bekommt die AML-I-Maßnahme die Obergrenze `bis` (`bis: 'NFS'` bzw. `bis: 'NKA'`). Sonst würde ein höheres Team zwei Gaben erwarten, obwohl die AML „keine Wiederholung“ vorschreibt. Der Test „keine doppelte Gabe“ prüft das.
- **Kein Team vorausgewählt:** `crew` ist nur ein Hinweis. Der Instruktor wählt das „Niveau“ jedes Mal selbst.
- **Gerätezeit:** Zeit-Auslöser beziehen sich auf die Gerätezeit (`Snapshot.now`), nie auf die iPad-Uhr.

## Aufbau (Typen in `scenarioModel.ts`)

Orientiere dich am Szenario `b-vf` am Anfang von `scenarios.ts` und nutze dessen Helfer: `c()`, `k()`, `scriptOf()`, `toEnd`, `good`, `late`, `monitorKid` und die Zustands-Bausteine (`arrest`, `VF`, `ROSC` …).

1. **Kopf:** `v: 1`, eindeutige `id` mit dem Präfix der Gruppe (`b-` Grundszenarien, `k-` Bibliothek, `e-` Einstieg, `c-` Kinder), `builtin: true`, `difficulty` (`leicht | mittel | schwer`), `category` aus `CATEGORIES`, `sensorsOff: true`.
2. **Alarmkarte `dispatch`:** Einsatzcode aus `DISPATCH_CODES` (Notruf 144 Österreich), Stichwort, fiktiver Ort, Patient laut Meldung, Kräfte.
3. **`briefing`** (für die Hot-Seats vorzulesen) und **`info`** (Lösung für den Instruktor).
4. **`script`:** Plenum mit Beobachtungsauftrag, Figurant mit wörtlichen Sätzen, Codewort, Patient auf Nachfrage (SAMPLER, Vorerkrankungen, Medikation mit Dosis, Allergien), Requisiten, Besetzung, Life-Saver (leichter) und Szenario-Saver (schwerer).
5. **`goals`** (medizinisch, messbar, z. B. Zielwerte) und **`goalsCrm`** (CRM-Leitsätze).
6. **`phases`:** Die erste Phase hat `reset: true` und einen vollständigen Zustand. Jede Phase hat:
   - `p`: nur die Abweichungen der Vitalwerte, `durS` für den Übergang
   - `note`: Befunde, die der Instruktor auf Nachfrage nennt (GCS, BZ, Haut, Lunge, Schmerz …)
   - `checks`: erwartete Maßnahmen, mit `auto` (z. B. `'ecg'`, `'pads'`, `'shock'`, `'rekg'`), wo das Gerät sie selbst erkennt
   - `next`: Auslöser (`manual`, `time`, `shock`, `analysis`, `event` …) und bei Bedarf Saver-Auslöser mit `saver: 'life' | 'scenario'`
7. **Kinder:** `monitorKid` als Maßnahme, altersgerechte Normwerte, Dosen nach Alter/Gewicht genau aus der AML. Die Indikation gilt genauso: Paracetamol Supp. (AML I) nur bei Fieber mit Krampfanfall, nie als Schmerzmittel; Venenzugang und alles i.v. erst ab dem 6. vLJ. Der Test „Altersgrenzen und Indikationen“ liest das Alter aus `dispatch.patient`.

## Formulierung der Maßnahmen

- EKG: „12-Kanal-EKG abgeleitet und übermittelt“, nie „STEMI erkannt“ oder „AV-Block erkannt“.
- Kreislaufstillstand: als AED-Analyse („Schock empfohlen“ / „kein Schock empfohlen“).
- Becken: „Becken nicht bewegen, Schaufeltrage/Vakuummatratze, NA nachfordern“. Keine Beckenschlinge.
- Medikamente mit Dosis, Weg und Liste, z. B. `k('NFS', 'ASS 250 mg p.o. (AML I) – Kontraindikationen geprüft')`.
- Im Instruktor keine Emojis oder bildhaften Symbole (✓ ✕ → ↺ sind erlaubt).

## Ablauf

1. Kläre mit dem Nutzer Fallidee, Zielgruppe (Erwachsen/Kind), Schwierigkeit und Lernziele, sofern er sie nicht genannt hat.
2. Schreib das Szenario nach dem Aufbau oben.
3. Führe den Skill **`medizin-check`** für alle Medikamente, Werte und Maßnahmen aus. Lies dazu die AML-Seiten.
4. Prüfe mit `npm test` (im Ordner `apps/c3-device`): `test/scenario.test.ts` lässt `checkScenario()` über alle `BUILTIN` laufen und prüft eindeutige IDs.
5. Prüfe, ob alles ohne Scrollen sichtbar ist: `npm run e2e -- scenario fit` im Ordner `apps/c3-device` (alle Phasen bei 1180×820 und 820×1180).
6. Danach folgt der Skill **`fertig-pruefen`**.
