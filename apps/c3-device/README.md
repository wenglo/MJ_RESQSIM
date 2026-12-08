# c3-device – corpuls3-Simulation (Prototyp M1)

⚠ **Entwicklungsstand, kein validiertes Simulationsgerät.** Layout, Farben und Positionen sind aus der Gebrauchsanweisung geschätzt. Die Kurven sind Demo-Signale. Siehe `docs/VALIDATION_MATRIX.md`.

## Starten
```
npm install
npm run dev        # http://localhost:5173, im LAN über die angezeigte IP (z. B. vom iPad)
npm test           # Unit-Tests sim-core
npm run build      # Einzeldatei apps/c3-device/dist/index.html (offline lauffähig)
```

## Was funktioniert (Quelle GAN V4.3)
- Ein/Aus mit Sicherheitsabfrage (10-s-Timeout), Notaus ≥ 8 s, Einschalten direkt über AED/Manuell
- Moduswechsel Monitor / AED / Manuell / Pacer
- Hauptmenü Ebene 1–2 per Drehrad, Zurück/Home
- Manuell: Energie 2–200 J, Laden (5 s), Bereit (30 s), Schock (halten), interne Entladung
- Pacer: DEMAND, 70/min, 0 mA; Frequenz 30–150, Intensität 0–150 mA; Aus mit Rückfrage
- Monitor lang = invertieren, Alarm lang = Alarm AUS, Ereignis-Taste, Event-Log

Alles Weitere zeigt einen grauen `[SIM] … folgt in Mx`-Hinweis statt erfundenem Verhalten.
