---
name: medizin-check
description: Prüft medizinische Inhalte des RESQSIM-Simulators gegen die ÖRK-Arzneimittelliste, die RK-Checklisten und die Leitlinien. Verwenden bei jeder Änderung an Medikamenten, Dosierungen, Kontraindikationen, Vitalwerten, Rhythmen, Physiologie (sim-core), erwarteten Maßnahmen oder Szenarien, auch wenn der Nutzer nicht ausdrücklich um eine Prüfung bittet.
---

# Medizin-Check

Für den ganzen Simulator gilt: **Die medizinische Richtigkeit ist das oberste Gebot.** Der Simulator trainiert Rettungs- und Notfallsanitäter. Unrealistisches Verhalten trainiert falsche Reflexe.

## Quellen (in dieser Reihenfolge)

| Frage | Quelle |
|---|---|
| Medikament erlaubt? Dosis, Alter, KI, Wiederholung | `fachwissen/2024-02_Arzneimittellisten.pdf` (ÖRK LV Salzburg, 2. Aufl. Feb 2024) |
| Ablauf, Leitsymptom, Maßnahmen RS/NFS | `fachwissen/2024-02-21_RK_Checklisten_RS_V28_final.pdf` (Ausgabe 2024) |
| Reanimation, Rhythmen, Physiologie | ERC-Leitlinien, gängige EKG-Kriterien |
| Geräteverhalten (Defi, Pacer, Alarme) | corpuls3-GAN V4.3 und `docs/DEVICE_REFERENCE.md`, nicht die Medizin |

**Nie raten.** Lies die betreffende PDF-Seite mit dem Read-Werkzeug (`pages`), bevor du eine Dosis, Altersgrenze oder Kontraindikation schreibst. Der Nutzer hat schon einmal geschätzte Kinderdosen korrigieren müssen.

Die gedruckten Seitenzahlen entsprechen den PDF-Seiten. Das Seitenverzeichnis steht in [quellen.md](quellen.md).

## Prüfschritte

1. **Medikamente**
   - Steht das Medikament in AML I oder II? Wenn nicht, darf es nicht erwartet werden.
   - Indikation, Dosis, Applikationsweg und Altersgrenze (vLJ = vollendetes Lebensjahr) stimmen mit der Liste überein.
   - Kontraindikationen und Regeln wie „keine Wiederholung“ sind berücksichtigt.
   - Kinder: Venenzugang erst ab dem 6. vLJ. Gewichts- und Altersstufen exakt übernehmen.
2. **Kompetenz** (siehe Skill `szenario-erstellen`)
   - Ohne `lv` = RS. AML I = `NFS`. AML II ohne Venenzugang (i.m., inhalativ) = `NKA`. Venenzugang, Infusion, alles i.v. = `NKV`.
   - Nie ärztliche Maßnahmen erwarten: Pacing, Kardioversion, Atropin, Naloxon, Analgosedierung, Beckenschlinge.
   - EKG-Befundung ist keine RS/NFS-Kompetenz: „12-Kanal-EKG abgeleitet und übermittelt“, nie „STEMI erkannt“. Im Kreislaufstillstand als AED-Analyse formulieren („Schock empfohlen“ / „kein Schock empfohlen“).
3. **Vitalwerte und Physiologie**
   - Die Werte passen zueinander: HF zum Rhythmus, Puls/SpO₂ nur bei organisiertem Rhythmus mit Auswurf, etCO₂ zu Beatmung und HLW, RR zum Schockgeschehen.
   - Die Werte passen zum Alter (Kinder haben andere Normwerte).
   - Der Verlauf ist plausibel: Übergänge (`durS`), Medikamentenwirkung nach Zeit und Stärke.
4. **Belegen**
   - Schreib die Quelle in einen Code-Kommentar, z. B. `// AML II S. 17: Adrenalin 1 mg i.v. nach dem 3. Schock`.
   - Was keine Quelle belegt, kennzeichnest du als `ANNAHME` und nennst es dem Nutzer.

## Ergebnis

- Fehler, die du findest, **behebst du sofort** und schreibst einen Test dazu. Nie nur melden.
- Am Ende nennst du kurz: was geprüft wurde, die Quellen mit Seite, was geändert wurde und welche Annahmen bleiben.
