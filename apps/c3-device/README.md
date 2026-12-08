# c3-device – corpuls3-Simulation

⚠ Ausbildungssimulation, kein Medizinprodukt. Stand und offene Punkte: `docs/PROJECT_STATE.md`, `docs/VALIDATION_MATRIX.md`.

## Einmalig
Node.js (LTS) installieren, dann im Repo-Ordner:
```
npm install
```

## Monitor im Browser + Instruktor am Handy
```
npm run dev
```
Vite zeigt zwei Adressen an, z. B.
```
Local:   http://localhost:5173/
Network: http://192.168.1.23:5173/
```
- **Monitor (PC/iPad):** `http://<Network-IP>:5173/`
  – reine Geräteansicht ohne Testpanel (Tablet): `…/?panel=0` → Frontplatte mit Display, Tasten, Drehrad und LEDs in den Farben des Originals, bildschirmfüllend (Außengehäuse kommt aus dem 3D-Druck)
  – nur Bedienelemente auf Schwarz: `…/?panel=0&face=0`
  – Tasten sind deutsch beschriftet (Manuell/Laden/Einsatz); englisch wie im Referenzbild (Energy/Charge/Browser): `&keys=en`
  – maßstabsgetreu in mm (für die Gehäusekonstruktion): `&ppi=264` (Pixeldichte des Tablets, z. B. iPad Pro 12,9″/13″ = 264). Benötigt ca. 234 × 167 mm Bildfläche.
  – Maße aller Bedienelemente in mm (Ursprung = Display oben links): Testpanel ► Darstellung / Ton ► „Front-Maße (mm) als JSON“
  – nur Display (Variante 2): `…/?panel=0&variant=2`
- **Instruktor (Handy, gleiches WLAN):** `http://<Network-IP>:5173/instructor.html`

Windows fragt beim ersten Start evtl. nach der Firewall-Freigabe für Node.js → „Private Netzwerke“ erlauben.
Ton: Browser geben Audio erst nach dem ersten Tastendruck am Gerät frei (Einschalten genügt).

## Drucker
Jeder Ausdruck des Geräts (Drucken: Echtzeitausdruck, Drucken lang: Screenshot, Schockprotokoll, LZ-EKG, R-EKG, Protokoll, Trendseite …)
läuft als Thermopapier aus dem Druckerschacht unten am Gerät und öffnet danach eine Vorschau über dem Display.
Echtzeitausdruck läuft, bis Drucken erneut gedrückt wird (oder „AutoAus“ im Menü Drucker greift).
Vorschau: „Schließen“ lässt das Papier hängen (antippen öffnet die Vorschau wieder), „Abreißen“ entfernt es.
Layout des Ausdrucks (Kopfzeile, Raster, Anordnung) ist ANNAHME – am Original-Ausdruck zu verifizieren.

## Offline-Einzeldatei
```
npm run build      # → apps/c3-device/dist/index.html (Monitor mit lokalem Testpanel, ohne Handy-Steuerung)
npm test           # Unit-Tests sim-core
```

## Tastatur am Monitor
O Ein/Aus · A/N AED/Analyse · U/L/S Manuell/Laden/Schock (halten) · M/P Monitor/Pacer · X/V Alarm/Ereignis · E/D Einsatz/Drucken · ←/→ Drehrad · Enter Drehrad drücken · Backspace/H Zurück/Home · 1–7 Softkeys

## Zugriff von außerhalb des WLANs (Test-Tunnel)
In einem zweiten Terminal, während `npm run dev` läuft:
```
npm run tunnel
```
Es erscheint eine Adresse `https://<zufall>.trycloudflare.com`. Monitor: diese Adresse, Instruktor: `…/instructor.html`.
⚠ Die Adresse ist öffentlich erreichbar, solange der Tunnel läuft – nur kurz zum Testen verwenden, danach mit Strg+C beenden.
