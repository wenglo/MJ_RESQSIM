import { describe, expect, it } from 'vitest';
import { Simulator } from '@resqsim/sim-core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { applyCommand, KEY_EVENTS, keyEvent, Optimistic, snapshot, tickTrend, type Command } from '../src/control';

/** Befehle kommen unauthentisiert über das LAN: ungültige Befehle dürfen den Gerätezustand nie beschädigen */
describe('Steuerbefehle: Prüfung auf der Geräteseite', () => {
  const boot = () => { const sim = new Simulator(); sim.feed({ kind: 'down', control: 'POWER', t: 0, source: 'test' }); sim.feed({ kind: 'up', control: 'POWER', t: 150, source: 'test' }); for (let t = 0; t < 8000; t += 100) sim.tick(t); return sim; };
  const bad = (x: unknown) => x as Command;

  it('Akku, Papier, Module, Lizenz, Funknetz: ungültige Werte verworfen', () => {
    const sim = boot(); const d = sim.device;
    applyCommand(d, bad({ t: 'battery', k: 'mon', v: NaN }), 8000);
    applyCommand(d, bad({ t: 'battery', k: '__proto__', v: 50 }), 8000);
    expect(d.s.modules.batt.mon).toBe(99);
    expect(Object.keys(d.s.modules.batt).sort()).toEqual(['defi', 'mon', 'pbox']);
    applyCommand(d, bad({ t: 'paper', v: 'nein' }), 8000);
    expect(d.s.printer.paper).toBe(true);
    applyCommand(d, bad({ t: 'modules', p: { pbox: 'laser', mains: 'x' } }), 8000);
    expect(d.s.modules.pbox).toBe('ir');
    expect(d.s.modules.mains).toBe(false);
    applyCommand(d, bad({ t: 'interp', v: 'foo' }), 8000);
    expect(d.licenses).toEqual({ glasgowFull: true, hesPro: false });
    applyCommand(d, bad({ t: 'links', p: { network: 'x' } }), 8000);
    expect(snapshot(d, 8000).comms.network).toBe(true);
    applyCommand(d, bad({ t: 'webMessage', text: 42 }), 8000);
    expect(() => snapshot(d, 8000)).not.toThrow();
  });

  it('Schockreaktion nur mit bekanntem Rhythmus', () => {
    const sim = boot(); const d = sim.device;
    applyCommand(d, bad({ t: 'shockOutcome', v: { rhythm: 'XX', pulse: true } }), 8000);
    expect(d.shockOutcome).toBeNull();
    applyCommand(d, bad({ t: 'shockOutcome', v: 'VF' }), 8000);
    expect(d.shockOutcome).toBeNull();
    applyCommand(d, { t: 'shockOutcome', v: { rhythm: 'SR', pulse: true } }, 8000);
    expect(d.shockOutcome).toEqual({ rhythm: 'SR', pulse: true });
  });

  it('Übergangsdauer: NaN, negativ, unendlich → sofort bzw. höchstens 10 min', () => {
    const sim = boot(); const d = sim.device;
    applyCommand(d, bad({ t: 'trend', p: { hr: 90 }, durS: NaN }), 8000);
    expect(d.physio.state.hr).toBe(90);
    applyCommand(d, bad({ t: 'trend', p: { hr: 70 }, durS: Infinity }), 8000);
    tickTrend(d, 8000 + 600_000);
    expect(d.physio.state.hr).toBe(70);
    expect(snapshot(d, 8000 + 600_500).trend).toBeNull();
    applyCommand(d, bad({ t: 'trend', p: 'hr', durS: 5 }), 8000);
    applyCommand(d, bad({ t: 'patient', p: null }), 8000);
    applyCommand(d, bad({ t: 'sensors', p: null }), 8000);
    applyCommand(d, bad({ t: 'unbekannt' }), 8000);
    expect(d.physio.state.hr).toBe(70);
  });
});

describe('Verbindung zum Relay', () => {
  type Sock = { url: string; sent: string[]; onopen: (() => void) | null; onmessage: ((e: { data: string }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; closed: boolean; send(d: string): void; close(): void };
  it('ohne Lebenszeichen (halboffene Verbindung) wird neu verbunden; Lebenszeichen erreichen die Seite nicht', async () => {
    const { vi } = await import('vitest');
    vi.useFakeTimers();
    const socks: Sock[] = [];
    vi.stubGlobal('location', { protocol: 'http:', host: 'h:1' });
    vi.stubGlobal('WebSocket', class {
      sent: string[] = []; onopen = null; onmessage = null; onclose = null; onerror = null; closed = false;
      constructor(public url: string) { socks.push(this as unknown as Sock); }
      send(d: string) { this.sent.push(d); }
      close() { this.closed = true; }
    });
    try {
      const { connect } = await import('../src/control');
      const msgs: unknown[] = [], states: boolean[] = [];
      connect('device', (m) => msgs.push(m), (ok) => states.push(ok));
      expect(socks).toHaveLength(1);
      socks[0].onopen!();
      expect(socks[0].sent).toEqual([JSON.stringify({ hello: 'device' })]);
      // Lebenszeichen halten die Verbindung, werden aber nicht weitergereicht
      for (let i = 0; i < 5; i++) { vi.advanceTimersByTime(4000); socks[0].onmessage!({ data: '{"hb":1}' }); }
      socks[0].onmessage!({ data: '{"peers":2}' });
      expect(msgs).toEqual([{ peers: 2 }]);
      expect(socks).toHaveLength(1);
      // Netz weg: nichts kommt mehr, der Browser meldet kein Schließen
      vi.advanceTimersByTime(14_000);
      expect(socks).toHaveLength(2);
      expect(socks[0].closed).toBe(true);
      expect(states).toEqual([true, false]);
      // ein spätes onclose der alten Verbindung löst keine zweite Neuverbindung aus
      socks[0].onclose?.();
      vi.advanceTimersByTime(2000);
      expect(socks).toHaveLength(2);
    } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
  });
});

/** Instruktor: ein Schalter zeigt den neuen Stand sofort und springt nicht zurück, bis das Gerät ihn meldet */
describe('Schalter ohne Zurückspringen (Befehl gilt bis zur Bestätigung)', () => {
  const boot = () => { const sim = new Simulator(); sim.feed({ kind: 'down', control: 'POWER', t: 0, source: 'test' }); sim.feed({ kind: 'up', control: 'POWER', t: 150, source: 'test' }); for (let t = 0; t < 8000; t += 100) sim.tick(t); return sim; };
  it('ältere Meldung überschreibt den Schalter nicht; nach Bestätigung gilt wieder nur das Gerät', () => {
    const d = boot().device;
    applyCommand(d, { t: 'sensors', p: { ecg4: true } }, 8000);
    const before = snapshot(d, 8000);
    const o = new Optimistic(3000);
    const off: Command = { t: 'sensors', p: { ecg4: false } };
    expect(o.add(before, off, 0)!.sensors.ecg4).toBe(false);
    // Meldung, bevor das Gerät den Befehl verarbeitet hat: Anzeige bleibt „aus“
    expect(o.merge(before, 400).sensors.ecg4).toBe(false);
    applyCommand(d, off, 8500);
    expect(o.merge(snapshot(d, 8500), 600).sensors.ecg4).toBe(false);
    expect(o.size).toBe(0);
    // Gerät übernimmt einen Befehl nicht: nach der Haltezeit gilt wieder der Gerätestand
    o.add(snapshot(d, 8600), { t: 'paper', v: false }, 1000);
    expect(o.merge(snapshot(d, 8700), 2000).paper).toBe(false);
    expect(o.merge(snapshot(d, 8800), 4100).paper).toBe(true);
  });
  it('an – aus schnell hintereinander: kein Flackern über den Zwischenstand', () => {
    const d = boot().device;
    const s0 = snapshot(d, 8000);
    const was = s0.sensors.spo2;
    const o = new Optimistic(3000);
    o.add(s0, { t: 'sensors', p: { spo2: !was } }, 0);
    o.add(s0, { t: 'sensors', p: { spo2: was } }, 100);
    // alte Meldung (= Endstand) bestätigt den zweiten Befehl nicht vor dem ersten
    expect(o.merge(s0, 200).sensors.spo2).toBe(was);
    expect(o.size).toBe(2);
    applyCommand(d, { t: 'sensors', p: { spo2: !was } }, 8100);
    expect(o.merge(snapshot(d, 8100), 300).sensors.spo2).toBe(was);
    applyCommand(d, { t: 'sensors', p: { spo2: was } }, 8200);
    expect(o.merge(snapshot(d, 8200), 400).sensors.spo2).toBe(was);
    expect(o.size).toBe(0);
  });
});

describe('Schlüsselereignisse fürs Video', () => {
  it('gleiche Liste wie der Hub (KEY_EVENTS in recorder.py)', () => {
    const py = readFileSync(fileURLToPath(new URL('../../../apps/resqsim-hub/resqsim_hub/recorder.py', import.meta.url)), 'utf8');
    const m = /^KEY_EVENTS = (\{.*\})$/m.exec(py);
    expect(m).not.toBeNull();
    expect(JSON.parse(m![1])).toEqual(KEY_EVENTS);
  });
  it('Schock mit Blitz, Bedienung ohne Marker', () => {
    expect(keyEvent('defi.shock')).toBe('shock');
    expect(keyEvent('defi.charge')).toBeNull();
    expect(keyEvent('alarm.raise')).toBeNull();
  });
});
