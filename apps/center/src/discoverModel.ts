/**
 * Zentrale · Kamera hinzufügen · „Im Netz suchen“: Treffer der Suche (GET /api/cameras/discover?login=1) beschreiben.
 * Der Hub probiert für neue Kameras bekannte Zugangsdaten und Werkseinstellungen (resqsim_hub/autosetup.py);
 * passt eine, ist die Kamera „bereit“ und wird mit einem Klick hinzugefügt – das Passwort bleibt im Hub.
 */

export interface DiscoverHit {
  host: string;
  port: number;
  name: string;
  hardware: string;
  known: boolean;
  /** ok = Anmeldung geklappt · login = alle Zugangsdaten abgelehnt · error = nicht erreichbar/kein ONVIF ·
   *  stream = ONVIF-Anmeldung geklappt, aber Videostream gesperrt (ONVIF in der Kamera-App einschalten, Passwort eintragen) */
  login?: 'ok' | 'login' | 'error' | 'stream';
  user?: string;
  /** Herkunft der Zugangsdaten: bekannt (schon in RESQSIM verwendet) oder werk (Werkseinstellung) */
  source?: 'bekannt' | 'werk';
  manufacturer?: string;
  model?: string;
  live?: string;
  record?: string;
  error?: string;
}

/** Name der Kamera für Liste und Vorschlag im Namensfeld */
export function hitTitle(d: DiscoverHit): string {
  const model = [d.manufacturer, d.model].filter(Boolean).join(' ').trim();
  return model || [d.name, d.hardware].filter(Boolean).join(' ') || 'IP-Kamera';
}

/** Zweite Zeile: Adresse und Zustand */
export function hitStatus(d: DiscoverHit): string {
  const addr = `${d.host}:${d.port}`;
  if (d.known) return `${addr} · schon eingerichtet`;
  switch (d.login) {
    case 'ok': {
      const how = d.source === 'werk' ? 'Werkseinstellung' : 'schon in RESQSIM verwendet';
      const size = d.record || d.live;
      return `${addr} · ${size ? `${size} · ` : ''}Anmeldung „${d.user}“ (${how})`;
    }
    case 'login': return `${addr} · Zugangsdaten unbekannt – antippen und eintragen`;
    case 'stream': return `${addr} · Videostream gesperrt – in der Kamera-App ONVIF einschalten, dann antippen und Passwort eintragen`;
    case 'error': return `${addr} · antwortet nicht auf ONVIF – Port prüfen`;
    default: return addr;
  }
}

/** Bereite Kameras zuerst, dann solche mit unbekannten Zugangsdaten oder gesperrtem Stream, zuletzt schon eingerichtete */
export function sortHits(hits: DiscoverHit[]): DiscoverHit[] {
  const rank = (d: DiscoverHit) => (d.known ? 3 : d.login === 'ok' ? 0 : d.login === 'login' || d.login === 'stream' ? 1 : 2);
  return [...hits].sort((a, b) => rank(a) - rank(b));
}

/** Vorschlag für den Kameranamen beim Hinzufügen; bei mehreren gleichen Modellen durchnummeriert */
export function suggestName(d: DiscoverHit, taken: string[]): string {
  const base = hitTitle(d).slice(0, 36);
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base} ${i}`)) return `${base} ${i}`;
}
