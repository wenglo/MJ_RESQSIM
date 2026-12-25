/**
 * Observer phone: own notes and the queue to the hub. A tap counts from the moment of the tap – without Wi-Fi it waits here
 * and is sent later with „how long ago“ (the phone's clock may be wrong). Everything belongs to one round (one run of a
 * scenario); with the next round the old notes are gone. Messages: packages/web-shared/src/observers.ts.
 */
import type { ObsKind, PhoneItem, PhoneState } from '@resqsim/web-shared/observers';

export interface LocalItem {
  id: string; kind: ObsKind; text: string;
  /** phone clock */
  at: number;
  /** the hub has this version */
  sent: boolean;
}
interface Entry extends LocalItem {
  /** removed here, the hub does not know yet */
  gone?: boolean;
  /** the hub may know it (sent at least once) */
  tried?: boolean;
}

const KEY = 'resqsim.observer';
const MAX_TEXT = 200;
const cut = (s: string) => s.slice(0, MAX_TEXT);
const isEntry = (x: unknown): x is Entry => {
  const e = x as Entry | null;
  return !!e && typeof e.id === 'string' && typeof e.kind === 'string' && typeof e.text === 'string' && typeof e.at === 'number';
};
/** crypto.randomUUID needs https; on the local network the page runs over http */
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

export class ObserverModel {
  private state: PhoneState | null = null;
  /** phone clock at the start of the scenario */
  private start: number | null = null;
  private list: Entry[] = [];
  /** message on its way: which text it carries (null: deletion) */
  private flight: { id: string; text: string | null } | null = null;
  full = false;

  constructor(private readonly store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, private readonly now: () => number) {
    try {
      const o = JSON.parse(store.getItem(KEY) ?? 'null') as { you?: PhoneState; start?: number | null; items?: unknown[] } | null;
      if (typeof o?.you?.key !== 'string') return;
      this.state = o.you;
      this.start = typeof o.start === 'number' ? o.start : null;
      this.list = Array.isArray(o.items) ? o.items.filter(isEntry) : [];
    } catch { /* broken or no storage */ }
  }
  private save() {
    try { this.store.setItem(KEY, JSON.stringify({ you: this.state, start: this.start, items: this.list })); } catch { /* full or private mode */ }
  }

  get you(): PhoneState | null { return this.state; }
  get items(): readonly LocalItem[] { return this.list.filter((e) => !e.gone); }
  get waiting(): number { return this.list.filter((e) => !e.sent).length; }
  hello(): object { return { hello: 'observer', ...(this.state ? { key: this.state.key } : {}) }; }

  receive(msg: unknown) {
    if (!msg || typeof msg !== 'object') return;
    const m = msg as { you?: PhoneState; items?: PhoneItem[]; ack?: unknown; reject?: unknown; full?: unknown };
    if (m.full) this.full = true;
    else if (m.you && typeof m.you === 'object' && typeof m.you.key === 'string') this.sync(m.you, m.items ?? []);
    else if (typeof m.ack === 'string') this.answer(m.ack, true);
    else if (typeof m.reject === 'string') this.answer(m.reject, false);
  }
  private sync(you: PhoneState, items: PhoneItem[]) {
    this.full = false;
    if (you.round !== this.state?.round) { this.list = []; this.flight = null; }
    this.state = you;
    this.start = you.elapsed === null ? null : this.now() - you.elapsed;
    const mine = new Map(this.list.map((e) => [e.id, e]));
    const known = items.map((i): Entry => {
      const e = mine.get(i.id);
      // unsent changes made here win; the own time stays (no drift with every message)
      return e && !e.sent ? { ...e, tried: true } : { id: i.id, kind: i.kind, text: i.text, at: e?.at ?? this.now() - i.ago, sent: true };
    });
    const ids = new Set(items.map((i) => i.id));
    this.list = [...known, ...this.list.filter((e) => !e.sent && !ids.has(e.id))].sort((a, b) => a.at - b.at);
    this.save();
  }
  private answer(id: string, ok: boolean) {
    const f = this.flight;
    if (f?.id !== id) return;
    this.flight = null;
    const e = this.list.find((x) => x.id === id);
    if (!e) return;
    if (!ok || f.text === null) this.list = this.list.filter((x) => x !== e);
    else if (!e.gone && e.text === f.text) e.sent = true;
    this.save();
  }

  add(kind: ObsKind, text = ''): string | null {
    if (this.state?.state !== 'run') return null;
    const id = newId();
    this.list.push({ id, kind, text: cut(text), at: this.now(), sent: false });
    this.save();
    return id;
  }
  edit(id: string, text: string) {
    const e = this.list.find((x) => x.id === id && !x.gone);
    if (!e || e.text === cut(text)) return;
    e.text = cut(text);
    e.sent = false;
    this.save();
  }
  remove(id: string) {
    const e = this.list.find((x) => x.id === id);
    if (!e) return;
    if (e.sent || e.tried) { e.gone = true; e.sent = false; } else this.list = this.list.filter((x) => x !== e);
    this.save();
  }

  /** next message for the hub; one at a time, so that nothing is lost if the connection breaks */
  next(): object | null {
    const round = this.state?.round;
    const e = this.list.find((x) => !x.sent);
    if (!round || !e || this.flight) return null;
    this.flight = { id: e.id, text: e.gone ? null : e.text };
    if (e.gone) return { del: { round, id: e.id } };
    e.tried = true;
    this.save();
    return { put: { round, id: e.id, kind: e.kind, text: e.text, ago: Math.max(0, Math.round(this.now() - e.at)) } };
  }
  /** connection lost: whatever was on its way is sent again */
  retry() { this.flight = null; }

  /** CPR clock: compressions running? on = null: not started yet */
  clock(): { on: boolean | null; since: number | null } {
    const last = this.items.filter((i) => i.kind === 'on' || i.kind === 'off').pop();
    return { on: last ? last.kind === 'on' : null, since: last?.at ?? null };
  }
  /** scenario time (ms) at a moment of the phone clock */
  elapsed(at: number): number | null { return this.start === null ? null : Math.max(0, at - this.start); }
}
