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

/**
 * Geräte-Kennung dieses Browsers (zufällig, bleibt gespeichert): der Hub erkennt daran das steuernde Instruktor-Gerät –
 * auch nach dem Neuladen. Wird nie an andere Geräte weitergegeben (resqsim_hub/relay.py).
 */
export function clientId(): string {
  const KEY = 'resqsim.clientId';
  let id = '';
  try { id = localStorage.getItem(KEY) ?? ''; } catch { /* kein Speicher (privater Modus) */ }
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    id = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem(KEY, id); } catch { /* dann gilt sie nur bis zum Neuladen */ }
  }
  return id;
}

/** Schließcodes des Hubs: 4401 nicht (mehr) angemeldet, 4403 Rolle nicht erlaubt */
export const authClosed = (code: number) => code === 4401 || code === 4403;
