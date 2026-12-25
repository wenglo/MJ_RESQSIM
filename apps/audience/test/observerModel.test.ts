/** Observer phone: taps keep their time while offline, nothing is lost or sent twice, own round only. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PhoneItem, PhoneState } from '@resqsim/web-shared/observers';
import { ObserverModel } from '../src/observerModel';

class Store {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}
let t = 0;
let store: Store;
let m: ObserverModel;
const now = () => t;
const you = (o: Partial<PhoneState> = {}, items: PhoneItem[] = []) => ({ you: { key: 'key-1', role: 'good', round: 'round-0001', state: 'run', elapsed: 0, ...o }, items });
type Put = { put: { round: string; id: string; kind: string; text: string; ago: number } };
const put = () => (m.next() as Put | null)?.put ?? null;
beforeEach(() => { t = 1000; store = new Store(); m = new ObserverModel(store, now); m.receive(you()); });

describe('sending', () => {
  it('keeps the tap time while offline', () => {
    m.add('good');
    t = 9000;
    expect(put()).toMatchObject({ round: 'round-0001', kind: 'good', text: '', ago: 8000 });
  });
  it('sends one at a time, oldest first, and resends after a lost connection', () => {
    const a = m.add('good')!;
    const b = m.add('improve')!;
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(put()!.id).toBe(a);
    expect(m.next()).toBeNull();
    m.retry();
    expect(put()!.id).toBe(a);
    m.receive({ ack: a });
    expect(put()!.id).toBe(b);
    m.receive({ ack: b });
    expect(m.next()).toBeNull();
    expect(m.waiting).toBe(0);
  });
  it('sends an edit of a sent item again', () => {
    const a = m.add('good')!;
    put(); m.receive({ ack: a });
    m.edit(a, 'Closed Loop');
    expect(put()).toMatchObject({ id: a, text: 'Closed Loop' });
  });
  it('sends the last text once if edited before sending', () => {
    const a = m.add('good')!;
    m.edit(a, 'x'); m.edit(a, 'xy');
    expect(put()!.text).toBe('xy');
    m.receive({ ack: a });
    expect(m.next()).toBeNull();
  });
  it('sends an edit made while the item is on its way', () => {
    const a = m.add('good')!;
    put();
    m.edit(a, 'later');
    m.receive({ ack: a });
    expect(put()!.text).toBe('later');
  });
  it('sends nothing for an item removed before sending', () => {
    m.remove(m.add('good')!);
    expect(m.next()).toBeNull();
    expect(m.items).toHaveLength(0);
  });
  it('deletes an item that is on its way or sent', () => {
    const a = m.add('good')!;
    put();
    m.remove(a);
    m.receive({ ack: a });
    expect(m.next()).toEqual({ del: { round: 'round-0001', id: a } });
    m.receive({ ack: a });
    expect(m.next()).toBeNull();
    expect(m.waiting).toBe(0);
  });
  it('removes what the hub rejects', () => {
    const a = m.add('good')!;
    put();
    m.receive({ reject: a });
    expect(m.items).toHaveLength(0);
    expect(m.next()).toBeNull();
  });
  it('survives a clock set back on the phone', () => {
    m.add('good');
    t = 0;
    expect(put()!.ago).toBe(0);
  });
});

describe('round', () => {
  it('drops waiting items when a new round begins, keeps the key', () => {
    m.add('good');
    m.receive(you({ round: 'round-0002', state: 'prep' }));
    expect(m.items).toHaveLength(0);
    expect(m.next()).toBeNull();
    expect(m.hello()).toEqual({ hello: 'observer', key: 'key-1' });
  });
  it('drops everything when the exercise is closed', () => {
    m.add('good');
    m.receive(you({ round: null, role: null, state: 'idle', elapsed: null }));
    expect(m.items).toHaveLength(0);
    expect(m.waiting).toBe(0);
  });
  it('survives a reload', () => {
    const a = m.add('good', 'x')!;
    m = new ObserverModel(store, now);
    expect(m.hello()).toEqual({ hello: 'observer', key: 'key-1' });
    expect(m.you?.role).toBe('good');
    expect(m.waiting).toBe(1);
    expect(put()).toMatchObject({ id: a, text: 'x' });
  });
  it('starts empty from a broken store', () => {
    for (const bad of ['{', '5', '{"you":5,"items":3}', '{"items":[null]}']) {
      store.setItem('resqsim.observer', bad);
      expect(new ObserverModel(store, now).items).toEqual([]);
    }
  });
  it('merges own items of the hub with waiting ones', () => {
    const a = m.add('good', 'local')!;
    t = 5000;
    m.receive(you({ elapsed: 4000 }, [{ id: 'server-01', kind: 'improve', text: 's', ago: 4500 }, { id: a, kind: 'good', text: 'old', ago: 4000 }]));
    expect(m.items.map((i) => [i.id, i.text, i.at])).toEqual([['server-01', 's', 500], [a, 'local', 1000]]);
    expect(put()).toMatchObject({ id: a, text: 'local' });
  });
  it('takes no taps before the start or after the end, but edits after the end', () => {
    const a = m.add('good')!;
    m.receive(you({ state: 'ended' }));
    expect(m.add('good')).toBeNull();
    m.edit(a, 'nachgetragen');
    expect(m.items[0].text).toBe('nachgetragen');
    m.receive(you({ round: 'round-0002', state: 'prep' }));
    expect(m.add('good')).toBeNull();
  });
  it('knows the scenario time of an item', () => {
    m.receive(you({ elapsed: 60_000 }));
    t = 6000;
    expect(m.elapsed(t)).toBe(65_000);
  });
  it('reports a full hub', () => {
    m.receive({ full: true });
    expect(m.full).toBe(true);
    m.receive(you());
    expect(m.full).toBe(false);
  });
  it('ignores malformed messages', () => {
    for (const x of [null, 5, 'x', [], { you: 5 }, { ack: 5 }]) m.receive(x);
    expect(m.you?.round).toBe('round-0001');
  });
  it('cuts long text', () => {
    const a = m.add('note', 'x'.repeat(300))!;
    expect(m.items.find((i) => i.id === a)!.text).toHaveLength(200);
  });
});

describe('CPR clock', () => {
  beforeEach(() => m.receive(you({ role: 'clock' })));
  it('starts with the first compression, times the pause and can undo a tap', () => {
    expect(m.clock()).toEqual({ on: null, since: null });
    m.add('on');
    expect(m.clock()).toEqual({ on: true, since: 1000 });
    t = 2000;
    const off = m.add('off')!;
    m.add('note', 'zu flach');
    expect(m.clock()).toEqual({ on: false, since: 2000 });
    m.remove(off);
    expect(m.clock()).toEqual({ on: true, since: 1000 });
  });
});
