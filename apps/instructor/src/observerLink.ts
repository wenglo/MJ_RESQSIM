/**
 * Observers from the audience: announces the round of the current scenario to the hub and receives the notes (/observe,
 * resqsim_hub/observers.py). Only with a hub, and the round only from the device that has the control. The own copy of the
 * notes lives as long as the debriefing data and never goes anywhere else.
 */
import { api } from '@resqsim/web-shared/hub';
import { roleInfo, type HubObservers, type ObserverRole } from '@resqsim/web-shared/observers';
import type { DebriefData } from './debriefModel';
import { followRound, isArrestScenario, loadStore, observationsFor, takeItems, type ObsStore, type Stage } from './observerModel';
import type { Scenario } from './scenarioModel';

const KEY = 'resqsim.instructor.observers';
const newId = () => `round-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')}`;

export function initObservers(ctx: { hub(): boolean; steering(): boolean; tNow(): number; refresh(): void }) {
  let store: ObsStore = loadStore(localStorage.getItem(KEY));
  let counts: Record<ObserverRole, number> | null = null;
  let ws: WebSocket | null = null;
  /** round and stage the hub knows from us; '' = tell it again */
  let told = '';
  let closing: string[] = [];
  let busy = false;
  let pauseUntil = 0;

  function keep(s: ObsStore) {
    if (s === store) return;
    store = s;
    try { if (s.rounds.length) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* full or private mode */ }
  }
  function connect() {
    const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/observe`);
    ws = s;
    s.onopen = () => { s.send(JSON.stringify({ hello: 'instructor' })); told = ''; ctx.refresh(); };
    s.onmessage = (e) => {
      let m: HubObservers;
      try { m = JSON.parse(String(e.data)) as HubObservers; } catch { return; }
      if (!Array.isArray(m?.items)) return;
      counts = m.counts;
      keep(takeItems(store, m, ctx.tNow()));
      ctx.refresh();
    };
    s.onclose = () => { counts = null; ctx.refresh(); setTimeout(connect, 3000); };
    s.onerror = () => s.close();
  }
  setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send('ping'); }, 25_000);

  /** one request at a time: a late „run“ must not overtake the end */
  async function tell(stage: Stage, arrest: boolean) {
    if (busy || !ctx.hub() || !ctx.steering() || Date.now() < pauseUntil) return;
    const id = store.rounds[0]?.id;
    const now = stage === 'none' || !id ? '' : `${id}|${stage}`;
    if (!closing.length && (!now || now === told)) return;
    busy = true;
    try {
      if (closing.length) { await api(`/api/observers/round/${closing[0]}`, 'DELETE'); closing = closing.slice(1); }
      else { await api('/api/observers/round', 'PUT', { id, state: stage, arrest }); told = now; }
    } catch { pauseUntil = Date.now() + 3000; /* hub away or control not yet assigned: again later */ } finally { busy = false; }
  }

  return {
    /** on every refresh; `startedAt`: run shown in the debriefing */
    follow(stage: Stage, sc: Scenario | null, startedAt: number | null) {
      if (!ctx.hub()) return;
      if (!ws) connect();
      if (!ctx.steering()) return;
      const r = followRound(store, stage, sc?.id ?? '', startedAt, newId);
      if (r.close) closing.push(r.close);
      keep(r.store);
      void tell(stage, !!sc && isArrestScenario(sc));
    },
    attach: (d: DebriefData | null): DebriefData | null => (d ? { ...d, obs: observationsFor(store, d) } : null),
    /** who is connected; null without a hub */
    line(): string | null {
      if (!ctx.hub()) return null;
      const c = counts;
      const xs = c ? (['lead', 'good', 'talk', 'clock'] as const).filter((r) => c[r]).map((r) => `${roleInfo(r).role} ${c[r]}`) : [];
      return `Beobachter am Handy: ${xs.length ? xs.join(' · ') : 'noch keine – QR-Code in der Zentrale'}`;
    },
  };
}
