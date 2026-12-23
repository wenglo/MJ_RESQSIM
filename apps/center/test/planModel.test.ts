// Lageplan der Zentrale: Zustand der Komponenten, Reihenfolge der Schritte, nächster Schritt
import { describe, expect, it } from 'vitest';
import type { CameraInfo, StreamStats, SystemInfo } from '@resqsim/web-shared/hub';
import { buildPlan, stripFolded, PATIENT_CHECKS, recordHours, REC_BAD_H, REC_WARN_H } from '../src/planModel';

const stream = (ready = true): StreamStats => ({ ready, ready_since: null, source: null, video: null, audio: null } as unknown as StreamStats);
const cam = (id: string, kind: CameraInfo['kind'] = 'onvif'): CameraInfo =>
  ({ id, name: id, kind, ip: '10.0.0.5', onvif_port: 80, user: '', rtsp_live: '', rtsp_record: '', info: {} });

/** Alles bereit: Router gut, Hub läuft, Monitor mit Bild, Instruktor da, viel Speicher */
function sys(over: Partial<SystemInfo> = {}): SystemInfo {
  return {
    hub: { started_ms: 0, port: 8000, lan: ['192.168.1.10'] },
    accessKey: null,
    tools: { ffmpeg: true, mediamtx: true, cloudflared: true },
    media: { available: true, running: true, restarts: 0, started_ms: 0 },
    tunnel: { url: null, links: null, running: false, restarts: 0 },
    recording: undefined,
    disk: { free_gb: 500, total_gb: 1000 },
    settings: { retention_days: 30 },
    presence: { monitor: 1, instructor: 1 },
    clients: [],
    cameras: [],
    streams: { monitor: stream() },
    reach: {},
    stage: {} as SystemInfo['stage'],
    events: [],
    profile: { id: null, name: null },
    net: { ssid: 'RESQSIM', link: { gateway: '192.168.1.1', iface: null, type: 'wlan', speed_mbps: null, adapter: null, ip: '192.168.1.10' },
      gateway: { ip: '192.168.1.1', last_ms: 3, avg_ms: 3, jitter_ms: 1, loss_pct: 0, samples: 10 }, hints: [] },
    ...over,
  } as SystemInfo;
}
const ALL = PATIENT_CHECKS.map(() => true);
const NONE = PATIENT_CHECKS.map(() => false);

describe('Lageplan der Zentrale', () => {
  it('alles bereit: kein nächster Schritt, alle gezählten Schritte erledigt', () => {
    const p = buildPlan(sys(), true, ALL);
    expect(p.next).toBeNull();
    expect(p.done).toBe(p.steps.length);
    expect(p.steps).toEqual(['router', 'hub', 'monitor', 'instr', 'rec', 'patient']);
  });

  it('Reihenfolge: Netzwerk vor Hub vor Monitor vor Instruktor; der erste offene ist der nächste', () => {
    const p = buildPlan(sys({ presence: {} }), true, NONE);
    expect(p.next).toBe('monitor');
    expect(p.nodes.monitor.level).toBe('todo');
    expect(p.nodes.instr.level).toBe('todo');
    expect(buildPlan(sys(), false, NONE).next).toBe('hub');
  });

  it('ohne Werte vom Hub: nichts gilt als bereit', () => {
    const p = buildPlan(null, false, NONE);
    expect(p.done).toBe(0);
    expect(p.nodes.hub.level).toBe('bad');
    expect(p.next).toBe('router');
  });

  it('Monitor verbunden, aber ohne Bild: teilweise, mit Abhilfe', () => {
    const p = buildPlan(sys({ streams: {} }), true, ALL);
    expect(p.nodes.monitor.level).toBe('warn');
    expect(p.nodes.monitor.todo).toMatch(/neu laden/);
    expect(p.next).toBe('monitor');
  });

  it('Kameras gestapelt: feste und Handy gezählt, 2/3 live = teilweise', () => {
    const s = sys({ cameras: [cam('bett'), cam('raum'), cam('handy', 'browser')], streams: { monitor: stream(), bett: stream(), handy: stream(), raum: stream(false) } });
    const c = buildPlan(s, true, ALL).nodes.cams;
    expect(c.count).toBe(3);
    expect(c.pill).toBe('2/3 live');
    expect(c.sub).toBe('2 fest · 1 Handy');
    expect(c.level).toBe('warn');
    expect(c.todo).toMatch(/raum/);
  });

  it('Kamera antwortet nicht: Störung', () => {
    const s = sys({ cameras: [cam('bett')], streams: { monitor: stream() },
      reach: { bett: { target: null, last_ms: null, avg_ms: null, max_ms: null, loss_pct: 100, samples: 5 } } });
    expect(buildPlan(s, true, ALL).nodes.cams.level).toBe('bad');
  });

  it('ohne Kameras und Mikrofone: nicht gezählt (freiwillig), Publikum und Internet ebenso', () => {
    const p = buildPlan(sys(), true, ALL);
    for (const id of ['cams', 'mics', 'beamer', 'tunnel'] as const) {
      expect(p.nodes[id].level).toBe('off');
      expect(p.steps).not.toContain(id);
    }
  });

  it('Mikrofone: 1/2 aktiv ist teilweise und zählt als offener Schritt', () => {
    const s = sys({ cameras: [cam('m1', 'mic'), cam('m2', 'mic')], streams: { monitor: stream(), m1: stream() } });
    const p = buildPlan(s, true, ALL);
    expect(p.nodes.mics.pill).toBe('1/2 aktiv');
    expect(p.nodes.mics.count).toBe(2);
    expect(p.next).toBe('mics');
  });

  it('Patient: erst bereit, wenn die ganze Vorbereitung abgehakt ist', () => {
    const some = PATIENT_CHECKS.map((_, i) => i === 0);
    const p = buildPlan(sys(), true, some);
    expect(p.nodes.patient.level).toBe('todo');
    expect(p.nodes.patient.pill).toBe(`1/${PATIENT_CHECKS.length} vorbereitet`);
    expect(p.next).toBe('patient');
    expect(buildPlan(sys(), true, ALL).nodes.patient.level).toBe('ok');
  });

  it('Router: kein Router bzw. keine Antwort ist eine Störung', () => {
    expect(buildPlan(sys({ net: { ssid: null, link: null } }), true, ALL).nodes.router.level).toBe('bad');
    const dead = sys();
    dead.net!.gateway = { ip: '192.168.1.1', last_ms: null, avg_ms: null, jitter_ms: null, loss_pct: 100, samples: 5 };
    expect(buildPlan(dead, true, ALL).nodes.router.level).toBe('bad');
  });

  it('Aufnahme: knapper Speicher gelb, zu wenig rot, laufende Aufnahme bereit', () => {
    const hrs = (gb: number) => recordHours(sys({ disk: { free_gb: gb, total_gb: 1000 } }))!;
    const gbFor = (h: number) => h * (1 / hrs(1)); // GB, die für h Stunden reichen
    expect(buildPlan(sys({ disk: { free_gb: gbFor(REC_WARN_H - 0.5), total_gb: 1000 } }), true, ALL).nodes.rec.level).toBe('warn');
    expect(buildPlan(sys({ disk: { free_gb: gbFor(REC_BAD_H - 0.5), total_gb: 1000 } }), true, ALL).nodes.rec.level).toBe('bad');
    expect(buildPlan(sys({ disk: { free_gb: 0, total_gb: 1000 }, recording: { active: true } }), true, ALL).nodes.rec.level).toBe('ok');
  });

  it('Hub: Medienserver fehlt bzw. startet', () => {
    expect(buildPlan(sys({ media: { available: false, running: false, restarts: 0, started_ms: null } }), true, ALL).nodes.hub.level).toBe('bad');
    expect(buildPlan(sys({ media: { available: true, running: false, restarts: 0, started_ms: null } }), true, ALL).nodes.hub.level).toBe('warn');
  });

  it('lines: network devices at the router, USB devices at the laptop', () => {
    const net = { ...cam('m1', 'mic'), rtsp_live: 'rtsp://192.168.1.36:8554/mic1' };
    const s = sys({ cameras: [cam('c1'), cam('u1', 'usb'), net, cam('m2', 'mic')], streams: { c1: { ready: true }, m2: { ready: true } } as unknown as SystemInfo['streams'] });
    const p = buildPlan(s, true, ALL);
    expect(p.links).toMatchObject({ camsNet: 'ok', camsUsb: 'todo', micsNet: 'todo', micsUsb: 'ok', laptop: 'ok' });
    expect(p.usb).toBe(true);
    const none = buildPlan(sys({ net: { ssid: null, link: null } }), true, ALL);
    expect([none.links.laptop, none.links.camsNet, none.links.camsUsb, none.usb]).toEqual(['bad', 'off', null, false]);
  });
  it('strip with the steps: folded when ready, open while something is to be done, the user decides', () => {
    expect([stripFolded({}, false), stripFolded({}, true)]).toEqual([false, true]);
    expect([stripFolded({ open: true }, false), stripFolded({ ready: false }, true)]).toEqual([true, false]);
    expect(stripFolded({ ready: true }, false)).toBe(false);
  });
  it('router: a yellow hint can be acknowledged, a fault cannot', () => {
    const band = { id: 'band24', level: 'warn' as const, text: '2,4 GHz', fix: '5 GHz' };
    const router = (hints: { id: string; level: 'bad' | 'warn'; text: string; fix: string }[], seen: string[] = [], avg_ms = 3) => {
      const s = sys();
      return buildPlan({ ...s, net: { ...s.net!, ssid: 'Home', hints, gateway: { ...s.net!.gateway!, avg_ms } } }, true, ALL, (k) => seen.includes(k)).nodes.router;
    };
    expect(router([band])).toMatchObject({ level: 'warn', ack: 'Home|band24' });
    expect(router([band], ['Home|band24'])).toMatchObject({ level: 'ok', todo: '' });
    expect(router([band], ['Office|band24']).level).toBe('warn');
    expect(router([band, { ...band, id: 'slow' }], ['Home|band24'], 150)).toMatchObject({ level: 'warn', ack: 'Home|slow' });
    expect(router([{ ...band, id: 'slow' }], ['Home|slow'], 150).level).toBe('ok');
    const bad = router([{ ...band, id: 'signal', level: 'bad' }], ['Home|signal']);
    expect([bad.level, bad.ack]).toEqual(['bad', undefined]);
  });
  it('router: measured values on the card, the pill says how it is', () => {
    const r = buildPlan(sys(), true, ALL).nodes.router;
    expect([r.pill, r.stats?.map((x) => x.value)]).toEqual(['verbunden', ['3 ms', '–', '0']]);
    expect(buildPlan(sys({ net: { ssid: null, link: null } }), true, ALL).nodes.router.stats).toBeUndefined();
  });

  it('speaker and Raspberry Pi: shown with their state, never a step', () => {
    const none = buildPlan(sys(), true, ALL);
    expect([none.nodes.speaker.level, none.nodes.pi.level, none.camLink]).toEqual(['off', 'off', '']);
    const target = 'rtsp://192.168.1.36:8554/vog';
    const reach = (last_ms: number | null) => ({ vog: { target: '192.168.1.36:8554', last_ms, avg_ms: last_ms, max_ms: last_ms, loss_pct: 0, samples: 3 } });
    const off = buildPlan(sys({ talkback: { target }, reach: reach(null), pis: [{ host: '192.168.1.36', state: 'off', status: null }] }), true, ALL);
    expect(off.nodes.speaker.level).toBe('bad');
    expect(off.nodes.pi).toMatchObject({ level: 'bad', pill: 'nicht erreichbar' });
    expect(off.next).toBeNull();
    const status = { uptime_s: 60, temp_c: 45, booting: false, undervoltage: false, service: 'active', message: '', mic_connected: true, speaker_connected: true, devices: [] };
    const pi = (speaker_connected: boolean) => buildPlan(sys({ talkback: { target }, reach: reach(2), pis: [{ host: '192.168.1.36', state: 'ready', status: { ...status, speaker_connected } }] }), true, ALL);
    expect(pi(true).nodes.speaker.level).toBe('ok');
    expect(pi(true).nodes.pi).toMatchObject({ level: 'ok', pill: 'bereit' });
    expect(pi(false).nodes.speaker.pill).toBe('Ausgang fehlt');
    expect(pi(false).nodes.pi.level).toBe('warn');
  });

  it('says how microphones and cameras get into the network', () => {
    const net = { ...cam('mic1', 'mic'), rtsp_live: 'rtsp://192.168.1.36:8554/mic1' };
    expect(buildPlan(sys({ cameras: [net] }), true, ALL).nodes.mics.sub).toBe('Empfänger am Pi');
    expect(buildPlan(sys({ cameras: [net, cam('mic2', 'mic')] }), true, ALL).nodes.mics.sub).toBe('1 am Pi · 1 USB');
    expect(buildPlan(sys({ cameras: [cam('c1')] }), true, ALL).camLink).toBe('Netz · PoE');
    expect(buildPlan(sys({ cameras: [cam('c1', 'browser')] }), true, ALL).camLink).toBe('');
  });
});
