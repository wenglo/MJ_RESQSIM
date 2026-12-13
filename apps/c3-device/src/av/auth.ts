/**
 * Anmeldung verloren (Hub: 401 bzw. WebSocket-Code 4401/4403, z. B. nach „Neue Sitzung“ in der Zentrale):
 * Seite neu laden – der Hub zeigt dann die Anmeldung (PIN) bzw. öffnet die Seite wieder, falls nur kurz gestört.
 * Höchstens alle 10 s, damit eine Störung keine Neulade-Schleife auslöst.
 */
export function authLost() {
  if (location.protocol === 'file:') return;
  const KEY = 'resqsim.authReload';
  const last = Number(sessionStorage.getItem(KEY) ?? 0);
  if (Date.now() - last < 10_000) return;
  sessionStorage.setItem(KEY, String(Date.now()));
  location.reload();
}

/** Schließcodes des Hubs: 4401 nicht (mehr) angemeldet, 4403 Rolle nicht erlaubt */
export const authClosed = (code: number) => code === 4401 || code === 4403;
