/** Event Engine (Komponente H): zeitgestempeltes, nur anhängbares Protokoll aller Ereignisse. */
export interface SimEvent {
  seq: number;
  t: number;
  type: string;
  data?: Record<string, unknown>;
}

export class EventLog {
  private items: SimEvent[] = [];
  private listeners = new Set<(e: SimEvent) => void>();

  add(t: number, type: string, data?: Record<string, unknown>): SimEvent {
    const e: SimEvent = { seq: this.items.length + 1, t, type, data };
    this.items.push(e);
    for (const l of this.listeners) l(e);
    return e;
  }
  all(): readonly SimEvent[] {
    return this.items;
  }
  last(n: number): SimEvent[] {
    return this.items.slice(-n);
  }
  onEvent(l: (e: SimEvent) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}
