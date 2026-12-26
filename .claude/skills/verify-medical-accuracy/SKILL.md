---
name: verify-medical-accuracy
description: Verwenden bei jeder Änderung an medizinischen Inhalten von RESQSIM, also Medikamenten, Dosierungen, Altersgrenzen, Kontraindikationen, Vitalwerten, Rhythmen, Physiologie (sim-core), Medikamentenwirkung, erwarteten Maßnahmen oder Szenarien, auch wenn der Nutzer nicht ausdrücklich um eine Prüfung bittet. Ebenso bei „Medizin-Check“, „stimmt die Dosis?“ oder „ist das medizinisch korrekt?“.
---

# Medizinische Richtigkeit prüfen

Der Simulator trainiert Rettungs- und Notfallsanitäter. Unrealistisches Verhalten trainiert falsche Reflexe, deshalb geht medizinische Richtigkeit vor allem anderen.

**Grundregel:** Lies die betreffende PDF-Seite, bevor du eine Dosis, Altersgrenze oder Kontraindikation schreibst. Nie aus dem Gedächtnis, nie schätzen.

## Quellen

| Frage | Maßgeblich |
|---|---|
| Medikament erlaubt? Dosis, Weg, Alter, Kontraindikation, Wiederholung | `fachwissen/2024-02_Arzneimittellisten.pdf` (AML I/II, ÖRK LV Salzburg, 2. Auflage, Februar 2024) |
| Ablauf, Leitsymptom, Maßnahmen RS/NFS | `fachwissen/2024-02-21_RK_Checklisten_RS_V28_final.pdf` (Ausgabe 2024) |
| Reanimation, Rhythmen, Physiologie, soweit AML und Checklisten nichts vorgeben | ERC-Leitlinien, gängige EKG-Kriterien |
| Geräteverhalten (Defi, Schrittmacher, Alarme) | corpuls3-GAN V4.3, `docs/DEVICE_REFERENCE.md` |

Welches Thema auf welcher Seite steht: [source-page-index.md](source-page-index.md). Gedruckte Seitenzahl = PDF-Seite, also direkt als `pages` im Read-Werkzeug verwendbar.

Die GAN liegt nur lokal in `reference/` und fehlt in frischen Klonen und Cloud-Sitzungen. Dann gilt `docs/DEVICE_REFERENCE.md`; was dort nicht steht, ist eine `ANNAHME`.

## Prüfschritte

### 1. Medikamente

- Das Medikament steht in AML I oder II. Sonst darf es nicht erwartet werden.
- Indikation, Dosis, Weg und Altersgrenze stimmen mit der Seite überein. „vLJ“ heißt vollendetes Lebensjahr, „vLM“ vollendeter Lebensmonat.
- Kontraindikationen und Wiederholungsregeln sind berücksichtigt. Sie unterscheiden sich je Medikament: „keine Wiederholung“, „einmal nach fünf Minuten“, „bis zum Normwert“.
- Kinder: Venenzugang und alles i.v. erst ab dem vollendeten 6. Lebensjahr. Alters- und Gewichtsstufen exakt übernehmen, nicht interpolieren.
- AML II setzt voraus, dass der Notarzt verständigt oder die Verständigung veranlasst ist, sofern kein Arzt anwesend ist (AML S. 5).

### 2. Kompetenz

| Kompetenz | `lv` im Code | Umfang |
|---|---|---|
| RS | keine Angabe | Basismaßnahmen, HLW samt Beutel-Masken-Beatmung im Kreislaufstillstand |
| NFS | `NFS` | AML I, assistierte Beatmung bei vorhandenem Kreislauf |
| NKA | `NKA` | AML II ohne Venenzugang (i.m., inhalativ) |
| NKV | `NKV` | Venenzugang, Infusion, alles i.v. |

- Ärztliche Maßnahmen werden nie erwartet: Schrittmacher, Kardioversion, Intubation, Thoraxentlastung, Atropin, Naloxon, Analgosedierung. Auch keine Beckenschlinge.
- EKG-Befundung ist ärztlich. Richtig: „12-Kanal-EKG abgeleitet und übermittelt“. Falsch: „STEMI erkannt“.
- Im Kreislaufstillstand als AED-Analyse formulieren: „Schock empfohlen“ / „kein Schock empfohlen“.

Nicht erwartet heißt nicht verboten: Gerät und Physiologie bilden ärztliche Maßnahmen weiterhin richtig ab, etwa Schrittmacher und Atropinwirkung (`apps/instructor/src/drugModel.ts`).

### 3. Vitalwerte und Physiologie

- Die Werte passen zueinander: HF zum Rhythmus, Puls und SpO₂ nur bei Rhythmus mit Auswurf, etCO₂ zu Beatmung und HLW, RR zum Schockgeschehen.
- Die Werte passen zum Alter; Kinder haben andere Normwerte.
- Der Verlauf ist plausibel: Übergangszeiten (`durS`), Medikamentenwirkung nach Eintritt und Stärke.

### 4. Belegen

- Quelle als Code-Kommentar auf Englisch, z. B. `// AML II p. 17: adrenaline 1 mg i.v. after the 3rd shock`.
- Was keine Quelle belegt, im Code als `ANNAHME` markieren und dem Nutzer nennen.

### 5. Absichern

Führe `npm test` aus. `apps/instructor/test/scenario.test.ts` prüft Kompetenzstufen, Altersgrenzen, Indikationen und doppelte Gaben. Die Tests erkennen nur bekannte Textmuster und ersetzen das Lesen der Seite nicht.

Einen gefundenen Fehler behebst du sofort und sicherst ihn mit einem Regressionstest ab. Widersprechen sich Quelle und Test, gilt die Quelle.

## Bericht

Nenne kurz: was geprüft wurde, die Quellen mit Seite, was geändert wurde und welche Annahmen bleiben.
