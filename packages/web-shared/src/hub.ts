/** Verbindung zum Hub: Bühnenzustand, Kameras, Streamstatus, Tunnel (WebSocket /hub) + REST-Helfer. */
import { authClosed, authLost, clientId } from './auth';
import { showIdentify } from './identify';

export interface CameraInfo {
  id: string; name: string; kind: 'onvif' | 'rtsp' | 'test' | 'usb' | 'browser' | 'mic'; ip: string; device?: string; channel?: '' | 'left' | 'right'; onvif_port: number; user: string;
  /** usb: gewünschte Auflösung und Mikrofon dazu ('' = ohne Ton) */
  res?: '' | '720p' | '1080p'; audio_device?: string;
  /** Abgleich: so viele ms später als der Monitor zeigt diese Kamera dasselbe (gemeinsamer Takt beim Publikum) */
  delay_ms?: number;
  rtsp_live: string; rtsp_record: string; info: Record<string, string>;
}
export interface StreamStatus { ready: boolean; tracks: string[]; readers: number }
export interface ReplayState {
  rec: string; scene: string | null; title: string; g0: number; wall: number; playing: boolean; rate: number;
  start: number | null; end: number | null; focus: string | null; audio: string | null;
}
export interface StageState {
  layout: 'grid' | 'focus'; focus: string | null; banner: string; audio: string | null;
  mode?: 'live' | 'replay'; replay?: ReplayState | null;
}
export interface HubState {
  stage: StageState;
  server_ms?: number;
  cameras: CameraInfo[];
  streams: Record<string, StreamStatus>;
  tunnel: { url: string | null; links: Record<string, string> | null; enabled?: boolean; error?: string | null };
  tools: { ffmpeg: boolean; mediamtx: boolean; cloudflared: boolean };
  recording?: RecordingState;
  exports?: ExportJob[];
  /** Wer gerade verbunden ist: monitor, instructor, audience, center → Anzahl */
  presence?: Record<string, number>;
  /** welches Instruktor-Gerät steuert (null: niemand); ip nur für die Zentrale */
  control?: ControlInfo | null;
  /** Netz-Mikrofone mit Rechnernamen in der Adresse: was der Hub dazu gefunden hat (resqsim_hub/names.py) */
  names?: Record<string, NameInfo>;
  /** Voice of God: where announcements go (resqsim_hub/talkback.py); target null = off; live = instructor is talking */
  talkback?: { target: string | null; live?: boolean };
}
/** Rechnername einer Stream-Adresse: ok = gerade gefunden, cached = nicht gefunden, zuletzt bekannte Adresse in ip,
 *  unknown = nicht gefunden und keine Adresse bekannt, pending = noch nicht nachgeschlagen */
export interface NameInfo { name: string; ip: string | null; state: 'ok' | 'cached' | 'unknown' | 'pending' }
/** Steuerndes Instruktor-Gerät (resqsim_hub/relay.py control_info) */
export interface ControlInfo { device: string; ip: string; remote: boolean; since: number; online: boolean }
/** Marker einer Aufnahme: „device“ automatisch vom Monitor, „manual“ von Hand gesetzt (POST /api/recording/marker) */
export interface MarkerInfo { id: string; t: number; label: string; kind: 'manual' | 'device'; level: string }
/** Eintrag der Aufnahmeliste (GET /api/recordings) */
export interface RecSummary {
  id: string; title: string; started_ms: number; stopped_ms: number | null; state: string; duration_s: number; tracks: string[];
  markers: number; scenes: number; library: boolean; description: string; expires_ms: number | null; size_mb?: number;
}
/** Export einer Aufnahme als MP4 (läuft im Hub im Hintergrund) */
export interface ExportJob { id: string; rec: string; title: string; file: string; state: 'running' | 'done' | 'error'; progress: number; error: string }
export interface RecordingState {
  active: boolean; id?: string; title?: string; state?: 'recording' | 'finalizing' | 'ready'; started_ms?: number;
  tracks?: { id: string; name: string; ok: boolean; parts: number }[];
}

/** Rolle der Seite – die Zentrale zeigt, welche Ansichten offen sind */
export type PageRole = 'audience' | 'center';

export function connectHub(onState: (s: HubState) => void, onConn?: (ok: boolean) => void, role?: PageRole) {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/hub`;
  const go = () => {
    const ws = new WebSocket(url);
    ws.onopen = () => { if (role) ws.send(JSON.stringify({ hello: role })); onConn?.(true); };
    ws.onmessage = (e) => {
      let m: unknown;
      try { m = JSON.parse(String(e.data)); } catch { return; }
      // „Identifizieren“ aus der Zentrale ist kein Zustand: hier anzeigen, nicht weiterreichen
      if (m && typeof m === 'object' && 'identify' in m) { showIdentify((m as { identify: object }).identify); return; }
      onState(m as HubState);
    };
    ws.onclose = (e) => { if (authClosed(e.code)) authLost(); onConn?.(false); setTimeout(go, 2000); };
    ws.onerror = () => ws.close();
    const ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), 25000);
    ws.addEventListener('close', () => clearInterval(ping));
  };
  go();
}

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    // Geräte-Kennung: ändernde Aufrufe der Stufe Instruktor nimmt der Hub nur vom steuernden Gerät an
    headers: { 'X-Resqsim-Client': clientId(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (r.status === 401) authLost(); // nicht (mehr) angemeldet: neu laden → Anmeldung
  if (!r.ok) throw new Error((data as { detail?: string })?.detail ?? `HTTP ${r.status}`);
  return data as T;
}

export interface HubInfo extends HubState { remote: boolean; lan: string[]; accessKey: string | null; level?: string; laptop?: boolean }
export const getInfo = () => api<HubInfo>('/api/info');

// ───────── Zentrale: Gesamtstatus (/api/system) ─────────
export interface StreamStats {
  ready: boolean; ready_since: string | null; source: string | null;
  video: { codec: string; width?: number; height?: number; profile?: string } | null;
  audio: { codec: string; channels?: number } | null;
  kbps: number | null; errors_total: number; errors_recent: number | null;
  readers: number; reader_types: Record<string, number>;
}
export interface ReachStats { target: string | null; last_ms: number | null; avg_ms: number | null; max_ms: number | null; loss_pct: number | null; samples: number }
export interface ClientInfo { role: string; device: string; remote: boolean; ip: string; since: number }
export interface SystemInfo {
  hub: { started_ms: number; port: number; lan: string[] };
  accessKey: string | null;
  tools: HubState['tools'];
  media: { available: boolean; running: boolean; restarts: number; started_ms: number | null };
  tunnel: HubState['tunnel'] & { running: boolean; restarts: number };
  recording: RecordingState | undefined;
  disk: { free_gb: number; total_gb: number };
  settings: { retention_days: number };
  presence: Record<string, number>;
  clients: ClientInfo[];
  cameras: CameraInfo[];
  streams: Record<string, StreamStats>;
  reach: Record<string, ReachStats>;
  /** Spiegelungen über den Tunnel (WebSocket → ffmpeg), je Pfad */
  ingest?: Record<string, { since: number; bytes: number; mime: string }>;
  stage: StageState;
  /** Ereignisprotokoll, neueste zuerst; level: ok | warn | bad | info */
  events: HubEvent[];
  /** zuletzt geladenes bzw. gespeichertes Aufbau-Profil */
  profile: { id: string | null; name: string | null };
  /** Raspberry Pis of the network mics and the speaker (resqsim_hub/pi_status.py) */
  pis?: PiInfo[];
  /** Voice of God: address of the speaker (null: none) */
  talkback?: HubState['talkback'];
  /** Netzwerk: Router, Verbindung des Laptops, Geräte im Netz (resqsim_hub/network.py) */
  net?: NetInfo;
  /** Zugang (nur für die Zentrale): PIN und Sitzungs-Schlüssel je Stufe für QR-Codes und Links (resqsim_hub/access.py) */
  access?: AccessInfo | null;
  /** Programme, die laut Windows gerade eine Kamera verwenden (nur mit USB-Kamera): erklärt „Kein Bild“ */
  camera_users?: string[];
}
export interface AccessInfo { pin: string; tokens: { monitor: string; instructor: string; admin: string }; created_ms: number }
export interface NetInfo {
  /** WLAN des Laptops (null: Kabel bzw. unbekannt) */
  ssid: string | null;
  link?: { gateway: string; iface: string | null; type: 'wlan' | 'lan'; speed_mbps: number | null; adapter: string | null; ip: string | null } | null;
  wlan?: { ssid: string; band: '2.4' | '5' | '6' | null; channel: number | null; radio: string | null; signal: number | null; rssi: number | null;
    rx_mbps: number | null; tx_mbps: number | null } | null;
  gateway?: { ip: string; last_ms: number | null; avg_ms: number | null; jitter_ms: number | null; loss_pct: number | null; samples: number } | null;
  devices?: { ip: string; mac: string | null; kind: 'router' | 'camera' | 'view' | 'other'; name: string; private?: boolean; seen?: boolean }[];
  /** id: kind of the hint, stays the same while the values in the text change (to acknowledge it) */
  hints?: { id?: string; level: 'bad' | 'warn' | 'info'; text: string; fix: string }[];
  /** devices set up in another network than the current one (resqsim_hub/device_nets.py); home: that network, '' = unknown */
  foreign?: ForeignDevice[];
  at?: number | null;
}
export interface PiInfo {
  host: string;
  /** all addresses set up for this Pi (cable and WLAN), host is the first */
  hosts?: string[];
  state: 'off' | 'starting' | 'stuck' | 'no_mic' | 'no_sound' | 'ready';
  /** null: no status service on the Pi (older setup script) or not reachable */
  status: { uptime_s: number | null; temp_c: number | null; booting: boolean | null; undervoltage: boolean | null; service: string; message: string;
    /** addresses at the network cable (null: older status service) */
    wired?: string[] | null;
    mic_connected: boolean | null; speaker_connected: boolean | null; devices: { name: string; kind: 'capture' | 'playback'; active: boolean }[] } | null;
}
export interface ForeignDevice { id: string; kind: 'camera' | 'mic' | 'speaker'; name: string; host: string; home: string }
export interface HubEvent { t: number; level: 'ok' | 'warn' | 'bad' | 'info'; text: string }
export interface NetCheck { ssid: string | null; at: number; checks: { level: 'ok' | 'warn' | 'bad' | 'info'; title: string; text: string; fix: string }[] }
export interface ProfileInfo { id: string; name: string; saved_ms: number; used_ms: number | null; items: { name: string; kind: CameraInfo['kind']; ip: string; model: string; channel: string }[] }
export const getSystem = () => api<SystemInfo>('/api/system');
