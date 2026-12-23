/**
 * Center · acknowledged hints: "seen, but I do not want to change it now". Only yellow hints, never a fault. An
 * acknowledged hint no longer turns the card yellow, it stays readable in the area of its card.
 * Pure functions; saved in the browser by acks.ts.
 */
/** key of the hint → time it was acknowledged (ms) */
export type Acks = Record<string, number>;
export type IsAcked = (key: string) => boolean;

/** Measured hints (signal, response time, temperature …) come back at the next training */
export const ACK_MS = 12 * 3600_000;
/** A decision about the setup, not a measurement: stays acknowledged in this network */
const LASTING = /\|band24$/;

/** A hint belongs to one network or one Pi: another one tells again */
export const ackKey = (where: string, id: string) => `${where}|${id}`;

export const isAcked = (a: Acks, key: string, now: number) => key in a && (LASTING.test(key) || now - a[key] < ACK_MS);

/** Without the expired ones */
export const prune = (a: Acks, now: number): Acks => Object.fromEntries(Object.entries(a).filter(([k]) => isAcked(a, k, now)));
