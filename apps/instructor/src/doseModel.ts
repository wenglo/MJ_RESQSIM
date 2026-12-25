/**
 * Doses in an exercise: given by ticking the measure, by a marker or by the event key at the device. One effect per
 * dose (drugModel.ts), delayed as in reality; taking the dose back takes the effect back as well.
 */
import { DRUG_LABEL, drugFamily, drugResponse, type Drug } from './drugModel';
import { undoPayload, type P } from './instructorModel';
import { SAME_DOSE_MS } from './scenarioModel';

export interface DoseEnv {
  now(): number;
  /** target state of the patient at the device */
  base(): P;
  /** exercise running and device connected */
  alive(): boolean;
  /** blood sugar of the current phase, for the effect of glucose */
  bz(): number | null;
  send(p: Partial<P>, durS: number, what: string): void;
  noted(what: string, note: string): void;
}
export interface Dose {
  drug: Drug;
  at: number;
  note: string;
  timers: ReturnType<typeof setTimeout>[];
  /** values before the first step and as set by the steps so far; null once a new phase defines the state */
  before: P | null;
  sent: Partial<P>;
  /** entered a second way (event key, marker): taking back the tick leaves it given */
  confirmed?: boolean;
}

export class Doses {
  private list: Dose[] = [];
  constructor(private env: DoseEnv) {}
  /** null: nothing new – the same dose was already entered within a minute, or `once` and the drug was given before */
  give(drug: Drug, at: number, once = false): Dose | null {
    const same = this.list.filter((d) => drugFamily(d.drug) === drugFamily(drug));
    const twin = same.find((d) => Math.abs(d.at - at) < SAME_DOSE_MS);
    if (twin) { twin.confirmed = true; return null; }
    if (once && same.length) return null;
    const { env } = this;
    const what = DRUG_LABEL[drug];
    const r = drugResponse(drug, env.base(), { bz: env.bz() });
    const dose: Dose = { drug, at, note: r.note, timers: [], before: null, sent: {} };
    this.list.push(dose);
    env.noted(what, r.note);
    const elapsed = (env.now() - at) / 1000;
    for (const st of r.steps) {
      dose.timers.push(setTimeout(() => {
        if (!env.alive()) return;
        dose.before ??= { ...env.base() };
        dose.sent = { ...dose.sent, ...st.p };
        env.send(st.p, st.durS, what);
      }, Math.max(0, st.atS - elapsed) * 1000));
    }
    return dose;
  }
  /** Take a dose back: no further effect; values it has changed return, unless something else has changed them since */
  cancel(dose: Dose) {
    if (dose.confirmed || !this.list.includes(dose)) return;
    this.stop(dose);
    this.list = this.list.filter((d) => d !== dose);
    const { before } = dose;
    if (!before || !this.env.alive()) return;
    const cur = this.env.base();
    const keep = Object.fromEntries(Object.entries(dose.sent).filter(([k, v]) => cur[k as keyof P] === v)) as Partial<P>;
    if (Object.keys(keep).length) this.env.send(undoPayload(before, keep), 0, `${DRUG_LABEL[dose.drug]} zurückgenommen`);
  }
  /** a new phase defines the state of the patient */
  newPhase() { for (const d of this.list) { this.stop(d); d.before = null; d.sent = {}; } }
  reset() { this.newPhase(); this.list = []; }
  private stop(d: Dose) { for (const t of d.timers) clearTimeout(t); d.timers = []; }
}
