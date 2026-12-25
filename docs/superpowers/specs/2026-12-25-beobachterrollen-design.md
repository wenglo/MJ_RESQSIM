# Beobachterrollen am Handy – Entwurf

Stand: 2026-12-25 · Status: **umgesetzt** · Anlass: [Issue 44](https://github.com/wenglo/MJ_RESQSIM/issues/44)

## 1. Ziel

Wer bei einer Übung zuschaut, bekommt am eigenen Handy automatisch eine Beobachterrolle und hält während des Szenarios fest,
was auffällt. Der Instruktor findet die Beobachtungen mit Zeitpunkt im Debriefing. Eine Person stoppt mit der **HLW-Uhr** die
Pausen der Thoraxkompressionen.

Annahme zum Warum: Das Plenum soll aktiv mitdenken, und der Instruktor soll nicht mehr mitschreiben müssen.

**Entschieden (Auftraggeber):**
- Rollen werden automatisch zugewiesen (Regie, Gute Fee, Papagei).
- **Nur der Instruktor sieht die Beobachtungen.**
- Keine Auswertung von Kompressionstiefe und -frequenz, weil es keine Sensoren gibt. Stattdessen die HLW-Uhr.

**Nicht enthalten:** Marker im Video, Auswertung über mehrere Trainings, freie Übungen ohne Szenario, Namen oder Konten,
Anzeige am Beamer.

**Darf nicht passieren:**
- Eine Beobachtung erscheint am Beamer, in der Teilnehmeransicht, im PDF, in der Aufnahme oder auf einem fremden Handy.
- Ein Handy im Publikum verändert Patient, Szenario oder Gerät.
- Das Debriefing behauptet etwas über die HLW, das niemand gemessen hat.

## 2. Ist-Stand

- Rollen, Fragen und Satzanfänge stehen in `OBSERVERS` (`apps/instructor/src/debriefModel.ts`); der Instruktor zeigt sie im
  Reiter „Plenum“ und tippt Rückmeldungen im Debriefing von Hand ein.
- Beamer und Handys öffnen dieselbe Publikumsseite. Das Publikum (Stufe `VIEWER`) darf nur lesen.
- Das Debriefing bewertet die HLW schon jetzt (`facts`, `topics`). Grundlage ist allein der Schalter „HLW“ des Instruktors,
  abgetastet alle 5 s. Wird er vergessen, entsteht eine Pause, die es nie gab. Bei wenigen Pausen erscheint das Lob
  „Hochwertige Thoraxkompressionen“, obwohl die Qualität niemand gemessen hat.

## 3. Ansätze

| | Ansatz | Abwägung |
|---|---|---|
| **A** | **Eigene Seite und eigener Kanal `/observe` im Hub** | sauber getrennt von Gerätesteuerung und Bühne; etwas mehr neuer Code |
| B | Rolle „observer“ im Steuer-Relay `/sim` | weniger Code, aber Publikumshandys hingen an dem Kanal, der den Monitor steuert |
| C | Regelmäßige Abfragen über REST | am einfachsten; Rollenwechsel und Beobachtungen kämen verzögert, viele Handys fragen ständig ab |

**Gewählt: A.** Im bestehenden Kanal `/hub` geht es nicht, weil dessen Zustand an alle Zuschauer geht. Die Beobachtungen
dürfen dort nie stehen. (Wahl des Entwurfs; der Auftraggeber hat nur das Verhalten vorgegeben.)

## 4. Ablauf aus Sicht der Beteiligten

### Zentrale
Beim Gerät „Publikum“ gibt es einen zweiten Eintrag **„Beobachter“** mit eigenem QR-Code, auch bildschirmfüllend für den
Beamer. Er funktioniert im WLAN und über den öffentlichen Link. Der bisherige Publikums-Code bleibt unverändert.

### Handy
```
┌──────────────────────────┐   ┌──────────────────────────┐
│ Deine Rolle: PAPAGEI     │   │ Deine Rolle: HLW-UHR     │
│ Kommunikation im Team    │   │ Schau nur auf die Hände. │
│ • Closed Loop            │   │ ┌──────────────────────┐ │
│ • früh Hilfe angefordert │   │ │      HÄNDE WEG       │ │
│                          │   │ │      Pause 0:07      │ │
│ [ Gelungen ][Ansprechen] │   │ └──────────────────────┘ │
│ Stichwort (freiwillig) … │   │ antippen, sobald wieder  │
│ 04:12 Gelungen: Closed … │   │ gedrückt wird    [Notiz] │
└──────────────────────────┘   └──────────────────────────┘
```

| Zustand | Anzeige |
|---|---|
| kein Szenario | „Gleich geht es los“, noch keine Rolle |
| Vorbereitung | Rolle und Fragen lesen, Tasten gesperrt |
| Szenario läuft | Tasten frei |
| Szenario beendet | keine neuen Tipps; eigene Stichwörter noch ergänzen oder löschen |
| Übung abgeschlossen | Einträge am Handy gelöscht, wieder „Gleich geht es los“ |

- **Gelungen / Ansprechen** speichert sofort den Zeitpunkt. Das Stichwort kann danach kommen.
- Jeder sieht nur die eigenen Einträge und kann sie zurücknehmen.
- Kein Livebild und kein Szenarioname (der Name verrät oft die Diagnose).
- **HLW-Uhr:** Eine große Taste wechselt zwischen „Hände drauf“ und „Hände weg“. Vor dem ersten Tipp heißt sie
  „Erste Kompression“. „Letzten Tipp zurücknehmen“ korrigiert Fehltipps. Eindrücke (z. B. Entlastung) gehen als Notiz.
- WLAN weg: Einträge warten am Handy und werden mit dem richtigen Zeitpunkt nachgesendet. Die Seite zeigt „wird gesendet“.

### Instruktor
- **Reiter „Plenum“** (Vorbereitung): Anzahl verbundener Beobachter je Rolle. Im laufenden Szenario steht die Anzahl bei den
  Instruktor-Infos. Der Platz ist fest reserviert, damit nichts springt.
- **Debriefing, „Beobachter aus dem Plenum“:** Einträge nach Rolle, mit Szenariozeit und Gelungen/Ansprechen. Antippen =
  besprochen; einzelne Einträge lassen sich ausblenden. Die Notizfelder bleiben.
- **Zeitachse:** Schalter „Beobachter“ blendet die Einträge ein (Standard aus). Antippen spielt wie bisher die Stelle im Video,
  am Beamer steht dabei nur „Beobachtung“, nie der Text.
- **HLW:** Kennzahlen nach Abschnitt 6, dazu „HLW-Uhr verwerfen“, falls falsch gestoppt wurde.

## 5. Regeln

### Rollen verteilen
1. Bei Szenarien mit Kreislaufstillstand wird zuerst die HLW-Uhr vergeben, genau einmal. Erkannt wird das an einer Phase mit
   Kammerflimmern, Asystolie oder ohne Puls.
2. Danach bekommt jedes Handy die am seltensten besetzte Rolle, bei Gleichstand Regie → Gute Fee → Papagei.
3. Die Rolle bleibt während des Szenarios gleich, auch nach Neuladen oder Verbindungsverlust.
4. Beim nächsten Szenario wird neu verteilt; wenn möglich bekommt niemand dieselbe Rolle wie zuvor.
5. Ist das Handy mit der HLW-Uhr über 60 s weg, bekommt das nächste neu verbundene Handy eine Ersatz-Uhr. Kommt das erste
   zurück, behält es seine. Ausgewertet wird die Uhr, die den längeren Zeitraum abdeckt.

### Runde
Eine Runde gehört zu einem Szenariodurchlauf. Der steuernde Instruktor meldet dem Hub Vorbereitung, Start, Ende und Abschluss.
Start ohne Vorbereitung eröffnet ebenfalls eine Runde. Dieselbe Kennung erzeugt keine neue Runde.
Lädt der Instruktor seine Seite neu, beginnt er wie immer leer (ohne Szenario und Debriefing); die Runde der Handys bleibt
trotzdem offen bis zum nächsten Szenario, höchstens 12 Stunden. Ein Abbruch der Vorbereitung schließt sie.
Neue Handys bekommen nur eine Rolle, solange die Runde nicht beendet ist und der Instruktor sie bestätigt (alle 20 s; nach 90 s
ohne Bestätigung oder nach einem Neustart des Hubs gilt sie als verlassen). Wer schon eine Rolle hat, behält sie.

### Zeit
- Handys können falsch gehende Uhren haben. Sie senden daher, **wie lange der Tipp her ist**; der Hub rechnet in seine Zeit um.
- Der Instruktor rechnet beim ersten Empfang in Gerätezeit um (gleiche Uhr wie Ereignisse und Phasen) und merkt sich das
  Ergebnis. So verschiebt ein Neustart des Monitors ältere Einträge nicht.
- Einträge außerhalb der Runde verwirft der Hub.

### Schutz
- Neues Recht für `VIEWER`: nur eigene Beobachtungen in der laufenden Runde senden, ändern, löschen. Beobachtungen lesen und
  Runden steuern braucht Stufe Instruktor, steuern nur das steuernde Gerät.
- Der Hub vergibt je Handy eine zufällige Kennung; Einträge anderer Handys sind damit nicht erreichbar.
- Grenzen: 200 Zeichen je Eintrag, 60 Einträge je Handy (HLW-Uhr 200 Tipps), 60 Handys je Runde, höchstens 5 Nachrichten je
  Sekunde. Texte werden nur als Text angezeigt, nie als HTML.
- Keine Namen, keine IP-Adressen bei den Einträgen. Am Handy steht: „Nur der Instruktor sieht deine Einträge.“

### Speicherdauer
Der Hub hält die Runde in `data/observers.json`, damit ein Neustart nichts verliert. Gelöscht wird sie beim Abschluss der Übung
oder mit der nächsten Runde. Der Instruktor speichert seine Kopie mit den Debriefing-Daten und löscht sie zusammen mit ihnen.

## 6. HLW-Zeiten im Debriefing

Eine gemeinsame Funktion liefert die Werte für Kennzahlen und Gesprächsthemen:

| Wert | Berechnung |
|---|---|
| Zeit bis zur ersten Kompression | Beginn des Stillstands bis zum ersten „Hände drauf“ (davor begonnen = 0) |
| Pausen: Anzahl und längste | Abschnitte „Hände weg“ nach der ersten Kompression |
| Anteil mit Kompressionen | Kompressionszeit ÷ Dauer des Stillstands (Ziel > 80 %, wie bisher) |

- Gezählt wird nur während des Kreislaufstillstands. Pausen nach Rückkehr des Pulses zählen nicht. Am Szenarioende endet die Uhr.
- **Quelle steht immer dabei:** „von Hand gestoppt“ (HLW-Uhr) oder „laut Instruktor-Schalter“. Ohne Uhr, ohne ersten Tipp oder
  nach „verwerfen“ gilt der Schalter.
- Vitalwerte werden zusätzlich sofort festgehalten, wenn sich Puls, Rhythmus oder HLW ändern, nicht nur alle 5 s. Sonst wäre
  der Beginn des Stillstands ungenauer als die Uhr.
- „Hochwertige Thoraxkompressionen“ heißt künftig **„Kaum Unterbrechungen der Kompressionen“**. Das gilt auch ohne HLW-Uhr.
- Die HLW-Uhr schaltet **nie** den HLW-Zustand des Patienten. Das bleibt beim Instruktor.
- Die Schwellen der Gesprächsthemen bleiben unverändert.

## 7. Umsetzung

| Teil | Änderung |
|---|---|
| `packages/web-shared` | `OBSERVERS` hierher (eine Quelle für Handy und Instruktor), dazu HLW-Uhr und Nachrichtentypen |
| `apps/audience` | neue Seite `/observer.html`; Warteschlange und Uhrlogik als testbares Modell |
| `apps/resqsim-hub` | `observers.py` (Runde, Rollen, Grenzen, Speicher), WebSocket `/observe`, `PUT /api/observers/round`, Zugangsregel, Link „observer“ in `share_links` |
| `apps/center` | Eintrag „Beobachter“ mit QR-Code |
| `apps/instructor` | Runde melden, Einträge empfangen, Anzeige, HLW-Auswertung |
| `vite.config.ts` | Seite und Weiterleitung `/observe` |
| Doku | CHANGELOG, READMEs, zuerst `UI_INSTRUKTOR.md`, falls ein neuer Baustein nötig ist |

**Zu beachten:**
- Einträge tragen eine am Handy erzeugte Kennung, damit erneutes Senden nichts verdoppelt. Im WLAN läuft die Seite über `http`:
  `crypto.randomUUID` und Wake Lock gibt es dort nicht. Die Seite muss Sperren und Entsperren des Handys überstehen.
- Beobachtungen nicht in `DebriefData.events` mischen: Daraus entstehen Teilnehmeransicht, Gesprächsthemen und Szenenvorschläge.
- „Neue Sitzung“ in der Zentrale trennt auch Verbindungen auf `/observe`, die über einen Sitzungs-Schlüssel angemeldet sind.
- Ohne Hub (reiner Vite-Betrieb) sind alle Beobachter-Anzeigen ausgeblendet.

**Der Umsetzung überlassen:** genaue Gestaltung der Handyseite (Tasten mindestens 44 px, hell und dunkel, ab 360 px Breite),
Nachrichtenformat, Dateiaufteilung.

## 8. Abnahme

| Prüfung | Ebene |
|---|---|
| Verteilung: 1, 2, 4 und 30 Handys, mit und ohne Stillstand, Neuladen, Rollenwechsel, Ersatz-Uhr | Hub |
| Publikum kann weder Beobachtungen lesen noch Runden steuern noch fremde Einträge ändern | Hub |
| Grenzen, doppeltes Senden, verspätete Einträge, falsche Handyuhr, Neustart des Hubs, Löschen beim Abschluss | Hub |
| HLW-Zeiten: Pausen, Beginn vor dem Stillstand, Rückkehr des Pulses, Ende während einer Pause, ohne Uhr, verworfen | Instruktor |
| Beobachtungstext fehlt in Teilnehmeransicht, PDF, Aufnahme-Markern, Beamer-Titel und im Zustand von `/hub` | Instruktor, Hub |
| Ganzer Weg: scannen, Rolle, tippen, WLAN-Ausfall, Debriefing, Abschluss | Browser-Suite `observers` |
| Bestehende Suites `debrief`, `scenario`, `fit`, `theme`, `center` bleiben grün | Browser |
| Probelauf mit echten Handys (iPhone und Android) in einem Training | von Hand |

## 9. Eigene Festlegungen zum Prüfen

1. Die Einträge kommen **nicht ins PDF**, auch nicht nach Auswahl (früher anders vorgeschlagen). Was der Instruktor selbst in
   die Notizfelder schreibt, steht dort wie bisher.
2. Die HLW-Uhr verrät ihrem Beobachter, dass ein Kreislaufstillstand kommt. Das übende Team darf den Bildschirm nicht sehen.
3. Schaut nur eine Person zu und kommt ein Stillstand vor, bekommt sie die HLW-Uhr statt Regie.
4. Bei freien Übungen ohne Szenario gibt es keine Rollen.
