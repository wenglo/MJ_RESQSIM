/** Verbindung zum Hub: Bühnenzustand, Kameras, Streamstatus, Tunnel (WebSocket /hub) + REST-Helfer. */

export interface CameraInfo {
  id: string; name: string; kind: 'onvif' | 'rtsp' | 'test' | 'mic'; ip: string; device?: string; channel?: '' | 'left' | 'right'; onvif_port: number; user: string;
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
}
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
    ws.onmessage = (e) => { try { onState(JSON.parse(String(e.data))); } catch { /* ignorieren */ } };
    ws.onclose = () => { onConn?.(false); setTimeout(go, 2000); };
    ws.onerror = () => ws.close();
    const ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), 25000);
    ws.addEventListener('close', () => clearInterval(ping));
  };
  go();
}

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error((data as { detail?: string })?.detail ?? `HTTP ${r.status}`);
  return data as T;
}

export interface HubInfo extends HubState { remote: boolean; lan: string[]; accessKey: string | null }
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
}
export const getSystem = () => api<SystemInfo>('/api/system');
