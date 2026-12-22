/**
 * Device State Engine (Komponente C) – corpuls3 nach GAN V4.3.
 *
 * Hält Gerätezustand, Bedienlogik, Menüs und Therapie-Automaten. Physiologie (physio.ts),
 * Messfunktionen (monitor.ts) und Alarme (alarms.ts) sind eigene Komponenten.
 * Annahmen sind mit ANNAHME markiert und in OPEN_QUESTIONS geführt.
 * Zeiten: ms (Gerät), Physiologie arbeitet in s.
 */
import { alarmOffSeconds, ALARM_CATALOG, ALARM_SOUND, AlarmEngine, AlarmRecord, LimitKey } from './alarms';
import { Comms, EMPTY_PATIENT } from './comms';
import { ConfigStore, EVENTS_PRESET, VIEWS, VIEW_DEFI, VIEW_PACER, ViewDef } from './config';
import { ibpChannel, paramLimitKey } from './device/contextMenu';
import { CprUnit } from './device/cpr';
import { DialogUnit } from './device/dialogs';
import { ListUnit } from './device/lists';
import { MenuUnit } from './device/menus';
import { LZ_SPEEDS, lzRowS, REKG_AMPS, REKG_LEADS, REKG_RATE, RekgUnit } from './device/rekg';
import { TelemetryUnit } from './device/telemetry';
import { TherapyUnit } from './device/therapy';
import { ACCESS_CODES, Cue, DeviceState, EinsatzInfo, EinsatzRec, FocusItem, MetronomeMode, Mode, Overlay, RekgSnap, SkList } from './device/types';
import { ALARM_SOUND_MS, ENERGY, MENU, SK_LIST_TIMEOUT_MS, idxOfEnergy, wrap } from './device/util';
import { EventLog } from './events';
import { ControlId, Gesture } from './input';
import { Monitor, NIBD_INITIAL, NibdMode } from './monitor';
import type { TrendSample } from './monitor';
import { Physiology, RhythmId } from './physio';
import type { Lead } from './physio';
import { CHILD_MAX_ENERGY_J, DEFAULT_MANUAL_ENERGY_J, PACER, TIMING } from './profile';
export * from './device/types';
export * from './device/contextMenu';

export class Device {
  /** Teilsysteme (device/*.ts); sie greifen über `d` auf den Gerätezustand zu. Mitglieder ohne `private` nutzen auch sie. */
  readonly menus = new MenuUnit(this);
  readonly dialogs = new DialogUnit(this);
  readonly rekg = new RekgUnit(this);
  readonly therapy = new TherapyUnit(this);
  readonly cpr = new CprUnit(this);
  readonly lists = new ListUnit(this);
  readonly telemetry = new TelemetryUnit(this);
  s: DeviceState = this.initial();
  /** nach dem Hochfahren Code-Eingabe für den manuellen Defi öffnen (Einschalten über „Manuell“) */
  private codeAfterBoot = false;
  readonly log = new EventLog();
  readonly physio = new Physiology();
  readonly cfg = new ConfigStore();
  readonly alarms = new AlarmEngine();
  readonly monitor: Monitor;
  cues: Cue[] = [];
  /** Szenario: Wirkung eines Schocks (Instruktor). null = unverändert (Masterprompt §15) */
  shockOutcome: null | { rhythm: RhythmId; pulse: boolean } = null;
  private lastQrsBeat = -1;
  private lastAlarmSound = new Map<string, number>();
  /** zuletzt gespielte Alarmtonfolge (gerätweit, damit sich Alarmtöne nicht überlagern) */
  private alarmSoundAt = -Infinity;
  private alarmSoundRank = 0;
  private clockOffset = 0;
  /** Wanduhr (ms) zur Simulationszeit 0, beim ersten Takt festgelegt */
  private clockBase: number | null = null;
  /** zuletzt im manuellen Modus eingestellte Energie (Sitzung, bis zum Ausschalten) */
  private manualEnergyIdx: number | null = null;
  /** Drucker gibt gerade einen Ausdruck aus (vom Druckermodul gemeldet, wie ein Hardwarestatus) */
  printerBusy = false;
  /** aus der Einsatz-Übersicht geöffnete Ansicht (Trend, LZ-EKG): Zurück/Schließen kehrt dorthin zurück */
  panelReturn: Overlay | null = null;
  /** Panel schließen; aus der Einsatz-Übersicht geöffnet → zurück in die Übersicht */
  closePanel() {
    this.s.panel = null;
    this.trendView = null;
    if (this.panelReturn) { this.s.overlay = this.panelReturn; this.panelReturn = null; }
  }
  /** Einsätze dieser Sitzung, jüngster zuerst (bleiben beim Ausschalten erhalten wie auf der CF-Karte) */
  einsaetze: EinsatzRec[] = [];

  /** Index des Eintrags „Letztes löschen“ in der Ereignisliste (GAN Bild 8-3) */
  static readonly EVENT_DELETE_IDX = EVENTS_PRESET.length;
  /** zuletzt gespeichertes, noch nicht gelöschtes manuelles Ereignis des laufenden Einsatzes */
  lastManualEvent() {
    const ev = this.einsatzEvents(0);
    let open = 0;
    for (let i = ev.length - 1; i >= 0; i--) {
      if (ev[i].type === 'device.eventDelete') open++;
      else if (ev[i].type === 'device.event') { if (open === 0) return ev[i]; open--; }
    }
    return null;
  }
  /** Auswahl in der Ereignisliste bestätigen: Ereignis speichern bzw. das letzte löschen (GAN Tabelle 11-15) */
  confirmEvent(idx: number, t: number) {
    if (idx === Device.EVENT_DELETE_IDX) {
      const last = this.lastManualEvent();
      if (!last) return;
      this.log.add(t, 'device.eventDelete', { kind: (last.data as { kind?: string })?.kind, at: last.t });
      return this.msg(t, 'Letztes Ereignis gelöscht');
    }
    this.log.add(t, 'device.event', { kind: EVENTS_PRESET[idx] });
    this.msg(t, `Ereignis aufgezeichnet: ${EVENTS_PRESET[idx]}`);
  }

  /** Ereignisse eines Einsatzes (0 = laufender bzw. letzter) */
  einsatzEvents(i = 0) {
    const e = this.einsaetze[i];
    if (!e) return [];
    return this.log.all().filter((x) => x.t >= e.startMs && (e.endMs === null || x.t <= e.endMs));
  }
  /** Daten eines Einsatzes für Einsatz-Übersicht und Ausdrucke */
  einsatzInfo(i = 0): EinsatzInfo | null {
    const e = this.einsaetze[i];
    if (!e) return null;
    const ev = this.einsatzEvents(i);
    const rekgs = ev.filter((x) => x.type === 'rekg.start').map((x, n) => {
      const d = (x.data ?? {}) as { leads?: number; filter?: string };
      const p = (ev.find((y) => y.type === 'rekg.patient' && (y.data as { nr?: number })?.nr === n + 1)?.data ?? {}) as { sex?: string; age?: number | null };
      return { t: x.t, nr: n + 1, leads: Number(d.leads ?? 12), filter: d.filter ?? '0,05 - 150 Hz', sex: p.sex ?? '--', age: p.age ?? null };
    });
    const has = (...types: string[]) => ev.some((x) => types.includes(x.type));
    return {
      ...e,
      patient: i === 0 && e.endMs === null ? this.s.patientName : e.patient,
      rekgs,
      cpr: has('aed.analysisStart', 'metronome') || ev.some((x) => x.type === 'mode.change' && ['aed', 'manual'].includes(String((x.data as { mode?: string })?.mode))),
      defi: has('defi.shock', 'defi.charge'),
    };
  }

  constructor() {
    this.monitor = new Monitor(this.physio, () => this.clockStr(this.nowMs));
    this.monitor.onNibd = (r, err) => {
      if (r) this.log.add(this.nowMs, 'nibd.result', { sys: r.sys, dia: r.dia, map: r.map });
      // Fehler erscheinen als Alarm (GAN Tab. 11-1), nicht zusätzlich in der Nachrichtenzeile
      if (err) this.log.add(this.nowMs, 'nibd.error', { err });
    };
    this.alarms.onRaise = (a) => this.log.add(this.nowMs, 'alarm.raise', { text: a.text, prio: a.priority, type: a.type });
    this.monitor.onNibdTest = (ok) => {
      this.log.add(this.nowMs, 'nibd.test', { ok });
      this.msg(this.nowMs, ok ? 'NIBD-Test erfolgreich' : 'NIBD-Test fehlgeschlagen');
    };
  }
  nowMs = 0;
  private scheduled: { at: number; fn: () => void }[] = [];
  /** Deterministisch verzögerte Aktion (läuft im tick, keine Browser-Timer) */
  later(at: number, fn: () => void) {
    this.scheduled.push({ at, fn });
  }
  views: ViewDef[] = VIEWS.map((v) => ({ ...v, curves: [...v.curves], params: [...v.params] }));
  viewDefi: ViewDef = { ...VIEW_DEFI, curves: [...VIEW_DEFI.curves], params: [...VIEW_DEFI.params] };
  viewPacer: ViewDef = { ...VIEW_PACER, curves: [...VIEW_PACER.curves], params: [...VIEW_PACER.params] };

  /** Neustart = wie erstes Hochfahren: alles, was am Gerät eingestellt oder gespeichert wurde, auf Ausgangszustand
   *  (Konfiguration, Alarme, Ansichten, Einsatzdaten). Läuft beim Ausschalten.
   *  Vorgaben des Instruktors (Patient, Sensoren, Szenario, Module/Akkus/Netz, Papier) bleiben. */
  private resetAll() {
    this.manualEnergyIdx = null;
    this.cfg.reset();
    this.alarms.reset();
    this.monitor.reset();
    this.ibpLabels = ['IBD', 'IBD', 'IBD', 'IBD'];
    this.autoValid = {};
    this.autoPending.clear();
    this.views = VIEWS.map((v) => ({ ...v, curves: [...v.curves], params: [...v.params] }));
    this.viewDefi = { ...VIEW_DEFI, curves: [...VIEW_DEFI.curves], params: [...VIEW_DEFI.params] };
    this.viewPacer = { ...VIEW_PACER, curves: [...VIEW_PACER.curves], params: [...VIEW_PACER.params] };
    this.scheduled = [];
    this.lastAlarmSound.clear();
    this.alarmSoundAt = -Infinity;
    this.alarmSoundRank = 0;
    this.lastQrsBeat = -1;
    this.cfgBackup = null;
    this.limitsBackup = null;
  }

  initial(): DeviceState {
    return {
      power: 'off', bootUntil: 0, shutdownUntil: 0, mode: 'monitor', poweredOnAt: 0, colors: 'Standard', user: 'STANDARD', locked: null, unlocked: { manDefi: false, pacer: false }, demo: false,
      view: 0, focus: null, overlay: null, panel: null, nibdView: 'big', message: null, qrsVolume: 0, stopwatch: { running: false, startedAt: 0, accMs: 0 },
      patientName: '', patient: EMPTY_PATIENT(), einsatzNr: 1,
      defi: { energyIdx: idxOfEnergy(DEFAULT_MANUAL_ENERGY_J.value), phase: 'idle', phaseSince: 0, analysisResult: null, resultAt: null, shocks: 0, lastShockAt: null, cprTimerStart: null, sync: 'auto', syncArmedAt: null, shockLocked: false, reminderAt: null, energyByWheel: true, child: false },
      pacer: { ...PACER.defaults.value, adjust: null, on: false, paused: false, shownPlacement: false, modeMenu: false },
      metronome: { mode: 'Aus', startedAt: 0, lastIdx: -1 },
      modules: { pbox: 'ir', defi: 'ir', batt: { mon: 99, pbox: 88, defi: 95 }, mains: false, adhoc: false }, // Akkubetrieb (Einsatz), Netz über den Instruktor
      printer: { running: false, since: 0, paper: true, jobs: [] },
      rekg: { amp: 1, filter: false, state: 'preview', since: 0, frozenAt: 0, nr: 0, field: 0, editing: false, sex: '--', age: null }, lz: { speed: 25, t0: null, active: true }, trendSpanMin: 0,
    };
  }

  /** Uhrzeit des Geräts zum Simulationszeitpunkt tMs */
  clockDate(tMs: number) {
    // Die Geräteuhr läuft mit der Simulationszeit; an die Wanduhr gebunden wird sie nur einmal (erster Takt). Früher
    // Date.now() bei jedem Aufruf: Uhrzeiten vergangener Ereignisse (CPR-Beginn im Ausdruck) verschoben sich, sobald
    // Simulations- und Wanduhr nicht gleich schnell liefen (Zeitraffer, gedrosselter Tab)
    const base = this.clockBase ?? Date.now() - this.nowMs;
    return new Date(base + this.clockOffset + tMs);
  }
  clockStr(tMs: number) {
    const d = this.clockDate(tMs);
    return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
  }

  msg(t: number, text: string, sim = false) {
    this.s.message = { text, until: t + TIMING.messageMs.value, sim };
  }
  cue(c: Cue) {
    this.cues.push(c);
  }
  energy() {
    return ENERGY[this.s.defi.energyIdx];
  }
  /** höchste Energiestufe (Index) für die gesteckten Therapieelektroden: mit corPatch easy Pediatric 100 J (GAN S. 83) */
  maxEnergyIdx() {
    return this.s.defi.child ? idxOfEnergy(CHILD_MAX_ENERGY_J.value) : ENERGY.length - 1;
  }
  /** Voreinstellung „Auto Energie“ (Defi ► Einstellungen) für Modus und Elektrodentyp (Erwachsene oder Kind, GAN Tab. 7-15) */
  presetEnergyIdx(mode: 'aed' | 'manual') {
    const key = `Defi.Einstellungen.${mode === 'aed' ? 'aed' : 'man'}${this.s.defi.child ? 'Kind' : 'Erw'}`;
    const fallback = this.s.defi.child ? CHILD_MAX_ENERGY_J.value : mode === 'aed' ? 200 : DEFAULT_MANUAL_ENERGY_J.value;
    return Math.min(this.maxEnergyIdx(), idxOfEnergy(Number(this.cfg.get(key)) || fallback));
  }
  /** Elektrodenerkennung: Das Gerät erkennt Kinder-Klebeelektroden an der Codierung und stellt die Energie darauf ein
   *  (GAN S. 65). Wechsel des Elektrodentyps während Laden/Schockbereitschaft entlädt intern (ANNAHME). */
  private syncPadsType(t: number) {
    const d = this.s.defi;
    const child = this.monitor.padsChild();
    if (child === d.child) return;
    d.child = child;
    this.log.add(t, 'defi.padsType', { child });
    if (d.phase === 'charging' || d.phase === 'ready') this.therapy.discharge(t, 'energyChange');
    if (this.s.mode === 'aed') d.energyIdx = this.presetEnergyIdx('aed');
    if (this.s.mode === 'manual') {
      // ANNAHME: neue Elektroden = neue Voreinstellung, die im Einsatz gewählte Energie gilt für den anderen Typ nicht
      this.manualEnergyIdx = null;
      d.energyIdx = this.presetEnergyIdx('manual');
      d.energyByWheel = true;
    }
  }
  view(): ViewDef {
    if (this.s.mode === 'aed' || this.s.mode === 'manual') return this.viewDefi;
    if (this.s.mode === 'pacer') return this.viewPacer;
    return this.views[this.s.view];
  }
  focusItems(): FocusItem[] {
    const v = this.view();
    const curves = this.s.mode === 'monitor' ? v.curves : v.curves.slice(1); // erste Defi-Kurve fest (GAN S. 71)
    return [...v.params.filter((id) => id !== 'Uhrzeit').map((id) => ({ kind: 'param' as const, id })), ...(v.vparams ?? []).map((id) => ({ kind: 'param' as const, id })), ...curves.map((id) => ({ kind: 'curve' as const, id }))];
  }
  /** Stoppuhr in ms */
  stopwatchMs(tMs: number) {
    const sw = this.s.stopwatch;
    return sw.accMs + (sw.running ? tMs - sw.startedAt : 0);
  }
  defibMode() {
    return this.s.mode === 'aed' || this.s.mode === 'manual';
  }
  pacerActive() {
    return this.s.pacer.on && this.s.pacer.intensityMa > 0 && !this.s.pacer.paused;
  }

  // ════════════════════ Zeit ════════════════════
  tick(t: number) {
    this.nowMs = t;
    if (this.clockBase === null) this.clockBase = Date.now() - t;
    const s = this.s;
    const ts = t / 1000;
    this.physio.advance(ts);
    if (s.power === 'off') return;
    if (s.panel === 'rekg' && s.rekg.state === 'preview') this.rekg.rekgRecord(ts);
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      if (t >= this.scheduled[i].at) this.scheduled.splice(i, 1)[0].fn();
    }
    if (s.power === 'booting' && t >= s.bootUntil) {
      s.power = 'on';
      if (this.codeAfterBoot) { this.codeAfterBoot = false; s.overlay = { k: 'pin', purpose: 'manDefi', digits: [], page: 0 }; }
      this.log.add(t, 'power.ready');
      if (s.mode === 'aed') this.enterAed(t);
    }
    if (s.message && t >= s.message.until) s.message = null;
    if (s.overlay?.k === 'skCtx' && t >= s.overlay.until) this.menus.skCtxPress(s.overlay, t);
    const o = s.overlay;
    if (o?.k === 'prompt' && o.until !== null && t >= o.until) {
      if (o.id === 'pacerFix') { this.log.add(t, 'pacer.fixPromptTimeout'); }
      s.overlay = null;
    }
    this.syncEcgFilter();
    this.monitor.tick(ts);
    this.autoCurves(ts, t);
    this.tickPrinter(t);
    this.syncPadsType(t);
    this.therapy.tickDefi(t);
    this.therapy.tickPacer(t);
    this.cpr.tickMetronome(t);
    this.tickAlarms(t);
    this.tickQrsTone(t);
    this.cpr.tickCprStats(t);
  }

  /** EKG-Filter der Konfiguration an die Messung geben (GAN S. 167: Tiefpass Monitoring/Diagnose, 20-Hz-Filter; S. 176 Netzfilter) */
  private syncEcgFilter() {
    const hz = (k: string, d: number) => parseFloat(String(this.cfg.get(k)).replace(',', '.')) || d;
    this.monitor.filter = { lp: hz('EKG.Einstellungen.lp', 25), f20: !!this.cfg.get('EKG.Einstellungen.f20'), dlp: hz('EKG.Einstellungen.dlp', 150), mainsHz: hz('System.Einstellungen.mains', 50) };
  }

  /** Auto Kurve: Anschlusszustand beim letzten Tick und vorgemerkte Kurven (Sensor angeschlossen, Signal noch nicht gültig) */
  private autoValid: Record<string, boolean> = {};
  private autoPending = new Set<string>();
  /** Liefert die Kurve gerade ein Signal? */
  curveHasSignal(id: string, ts: number): boolean {
    const m = this.monitor;
    const ch = ibpChannel(id);
    if (ch) return m.ibpStatus(ch) === 'ok';
    if (id === 'Pleth') return m.pleth(ts) !== null;
    if (id === 'CO2') return m.measured.etco2 !== null;
    if (id === 'CPR') return m.cprRate() !== null;
    return m.leadAvailable(id === 'II/DE' ? m.autoLead() : (id as Lead));
  }
  /** Auto Kurve (GAN S. 168–171): Nach dem Anschließen eines Sensors im Betrieb erscheint die Kurve, sobald gültige
   *  Werte gemessen werden (Pleth, CO2) bzw. der Druckkanal kalibriert ist (IBD; nicht bei negativer Skala). Beim
   *  Einschalten bereits angeschlossene Sensoren ändern die konfigurierte Ansicht nicht (ANNAHME).
   *  ANNAHME Position: ersetzt die erste Kurve ohne Signal, sonst wird sie angehängt (höchstens 4 Kurven). */
  private autoCurves(ts: number, t: number) {
    const m = this.monitor;
    const cand: [string, string, boolean, boolean][] = [
      ['Pleth', 'Oximetrie.Einstellungen.autoCurve', m.sensors.spo2, m.measured.spo2 !== null],
      ['CO2', 'CO2.Einstellungen.autoCurve', m.sensors.co2, m.measured.etco2 !== null],
      // IBD: „angeschlossen“ = kalibriert (Kurve erscheint nach der Kalibrierung, GAN S. 171)
      ...[1, 2, 3, 4].map((ch): [string, string, boolean, boolean] => {
        const ok = m.ibpStatus(ch) === 'ok';
        return [`P${ch}`, `IBD.Einstellungen.auto${ch}`, ok, ok && !String(this.cfg.get(`IBD.Einstellungen.scale${ch}`)).startsWith('-')];
      }),
    ];
    for (const [id, key, connected, valid] of cand) {
      const was = this.autoValid[id];
      this.autoValid[id] = connected;
      if (was === false && connected) this.autoPending.add(id);
      if (!connected) this.autoPending.delete(id);
      if (!this.autoPending.has(id) || !valid) continue;
      this.autoPending.delete(id);
      if (!this.cfg.get(key) || this.s.mode !== 'monitor') continue;
      const v = this.view();
      if (v.curves.includes(id)) continue;
      const curves = [...v.curves];
      const free = curves.findIndex((c) => c !== id && !this.curveHasSignal(c, ts));
      if (free >= 0) curves[free] = id;
      else if (curves.length < 4) curves.push(id);
      else continue;
      this.dialogs.applyView({ ...v, curves });
      this.log.add(t, 'view.autoCurve', { curve: id });
    }
  }
  /** „Alarm AUS“ eines Vitalparameters wird automatisch wieder aktiviert, wenn dessen Parameterfeld aus der
   *  aktuellen Anzeige entfernt wird (GAN S. 174) */
  private reEnableHiddenAlarms(t: number) {
    const v = this.view();
    const shown = new Set<LimitKey>();
    for (const id of [...v.params, ...(v.vparams ?? [])]) {
      const lk = paramLimitKey(id === 'MAD' ? 'NIBD' : id);
      if (lk) { shown.add(lk); if (lk.endsWith('sys')) shown.add(lk.replace('sys', 'dia') as LimitKey); }
    }
    for (const k of Object.keys(this.alarms.limits) as LimitKey[]) {
      if (this.alarms.limits[k].on || shown.has(k)) continue;
      this.alarms.limits[k].on = true;
      this.log.add(t, 'alarm.paramToggle', { param: k, on: true, reason: 'Feld entfernt' });
    }
  }
  private tickAlarms(t: number) {
    this.reEnableHiddenAlarms(t);
    const m = this.monitor;
    const p = this.physio.state;
    this.alarms.vtvfAlarm = !!this.cfg.get('Alarme.Einstellungen.vtvf');
    this.alarms.suppressS = alarmOffSeconds(this.cfg.get('Alarme.Einstellungen.alarmOffS'));
    this.alarms.evaluate({
      t: t / 1000, measured: m.measured, nibd: m.nibd.last, sensors: m.sensors, defibMode: this.defibMode(),
      vtvf: (p.rhythm === 'VF' || (p.rhythm === 'VT' && p.hr > 150)) && m.leadAvailable(m.autoLead()),
      apnea: p.rr === 0 && !p.cpr, // während der Reanimation atmet der Patient nicht selbst: kein CO2-Apnoe-Alarm
      system: [
        ...this.moduleAlarms().map((a) => ({ key: a.key, text: a.text, short: a.short, prio: a.priority })),
        // eingehende webMessage: Alarm niedriger Priorität, bis sie geöffnet wird (GAN 9.7)
        ...this.comms.webMessages.filter((w) => !w.read).map((w) => ({ key: `WEBMSG${w.nr}`, text: `webMessage Nr. ${w.nr}`, prio: 'low' as const })),
        // Fehler R-EKG-Übertragung, Fehler Server-Verbindung, BT-Verbind. fehlgeschl. (Tab. 11-1): bis zur Bestätigung
        ...this.comms.sysAlarms,
      ],
      ibp: m.measured.ibp,
      // „Kein EKG-Kabel (Schrittm.)“: DEMAND braucht das EKG des 4-pol. Kabels – fehlt das Kabel oder liefert es keine
      // Extremitätenableitung (alle Elektroden lose), stimuliert der Schrittmacher starr
      tech: { ...m.techState(), pacerNoEcg: this.s.pacer.on && this.s.pacer.mode === 'DEMAND' && this.s.pacer.intensityMa > 0 && !(['I', 'II', 'III'] as Lead[]).some((l) => m.leadAvailable(l)) },
    });
    const c = this.comms;
    if (c.sysAlarms.length) c.sysAlarms = c.sysAlarms.filter((a) => !this.alarms.history.some((h) => h.key === a.key && h.acknowledged));
    const top = this.alarms.topActive();
    if (top && !this.cfg.get('Alarme.Einstellungen.covert')) {
      // Eine Tonfolge zur Zeit: Wiederholung im Takt der höchsten Priorität; ein neuer Alarm ertönt sofort,
      // wenn gerade keine Folge läuft oder er eine höhere Priorität hat (die laufende wird dann abgebrochen).
      const rep = (ALARM_SOUND[top.priority].repeatS ?? Infinity) * 1000; // GAN Tab. A-12: hoch 10 s, mittel 20 s, niedrig einmal
      const rank = ({ high: 3, medium: 2, low: 1, reminder: 0 } as const)[top.priority];
      const busy = t - this.alarmSoundAt < ALARM_SOUND_MS;
      const isNew = !this.lastAlarmSound.has(top.key);
      if ((isNew && (!busy || rank > this.alarmSoundRank)) || t - this.alarmSoundAt >= rep) {
        this.lastAlarmSound.set(top.key, t);
        this.alarmSoundAt = t;
        this.alarmSoundRank = rank;
        this.cue({ k: 'alarm', prio: top.priority });
      }
    }
  }

  private tickQrsTone(t: number) {
    if (this.s.qrsVolume === 0 || this.cfg.get('Alarme.Einstellungen.covert')) return;
    const b = this.physio.lastQrs(t / 1000);
    if (b && b.t !== this.lastQrsBeat && t / 1000 - b.t < 0.15) {
      this.lastQrsBeat = b.t;
      // QRS/PT-Ton 430 Hz (Aufnahme Gerät Mattsee); Tonhöhe ändert sich dort nicht
      this.cue({ k: 'qrs', pitch: 430 });
    }
  }

  // ════════════════════ Eingaben ════════════════════
  handle(g: Gesture) {
    const s = this.s;
    const t = g.t;
    this.nowMs = Math.max(this.nowMs, t);
    if (s.power === 'off') {
      if (t < s.shutdownUntil) return; // fährt noch herunter
      if (g.kind === 'short' && g.control === 'POWER') return this.powerOn(t, 'monitor');
      if (g.kind === 'press' && g.control === 'AED') return this.powerOn(t, 'aed');
      if (g.kind === 'press' && g.control === 'MANUAL') return this.powerOn(t, 'manual');
      return;
    }
    if (g.kind === 'veryLong' && g.control === 'POWER') return this.powerOff(t, 'emergency');
    if (s.power === 'booting') return;
    if (g.kind === 'press' && g.control !== 'SHOCK') this.cue({ k: 'key' });
    // Eingabesperre: alles gesperrt außer Entsperren und Home-Halten (GAN S. 38)
    if (s.locked) {
      if (g.kind === 'short' && g.control.startsWith('SK') && this.menus.softkeyLabels()[Number(g.control.slice(2)) - 1] === 'Entsperren') {
        s.locked = null; this.msg(t, 'Eingabegerät entsperrt'); return;
      }
      if (g.kind === 'short' || g.kind === 'press') this.msg(t, 'Eingabegerät gesperrt - Taste HOME gedrückt halten');
      return;
    }
    if (g.kind === 'rotate') return this.rotate(g.delta, t);
    if (g.kind === 'long') return this.long(g.control, t);
    if (g.kind === 'press' && g.control === 'SHOCK') return this.therapy.shockPressed(t);
    if (g.kind === 'release' && g.control === 'SHOCK') return;
    if (g.kind === 'short') return this.short(g.control, t);
  }

  private powerOn(t: number, mode: Mode) {
    // Einschalten über „Manuell“ bei gesperrtem manuellem Defi: im Monitor hochfahren, danach Code-Eingabe (GAN S. 180)
    const askCode = mode === 'manual' && !!this.cfg.get('System.Einstellungen.manDefiPin');
    if (askCode) mode = 'monitor';
    // Gerät wurde beim Ausschalten zurückgesetzt; Instruktor-Vorgaben (Module, Akkus, Papier) bleiben
    const init = this.initial();
    this.s = { ...init, power: 'booting', mode, poweredOnAt: t, modules: this.s.modules, printer: { ...init.printer, paper: this.s.printer.paper } };
    // Hochfahrzeit: „verkürzt sich“ beim Start über AED/Manuell (GAN S. 47, 71) – Dauer ANNAHME
    this.s.bootUntil = t + (mode === 'monitor' && !askCode ? 6000 : 3500);
    this.comms.session();
    this.cprStats = Device.emptyCprStats();
    this.trendView = null;
    this.codeAfterBoot = askCode;
    this.s.defi.energyIdx = idxOfEnergy(Number(this.cfg.get('Defi.Einstellungen.manErw')) || DEFAULT_MANUAL_ENERGY_J.value);
    this.monitor.nibd.mode = String(this.cfg.get('NIBD.Einstellungen.patient')) as NibdMode;
    this.monitor.nibd.initial = NIBD_INITIAL[this.monitor.nibd.mode].def;
    this.monitor.nibd.intervalMin = parseInt(String(this.cfg.get('NIBD.Einstellungen.interval'))) || 5;
    const st = this.clockDate(t);
    const p2 = (n: number) => String(n).padStart(2, '0');
    const id = `${st.getFullYear()}${p2(st.getMonth() + 1)}${p2(st.getDate())}${p2(st.getHours())}${p2(st.getMinutes())}${p2(st.getSeconds())}`;
    this.einsaetze.unshift({ id, start: st, startMs: t, endMs: null, patient: '' });
    this.einsaetze = this.einsaetze.slice(0, 200);
    this.s.einsatzNr = this.einsaetze.length;
    this.log.add(t, 'power.on', { mode, einsatz: id });
  }
  powerOff(t: number, reason: string) {
    this.log.add(t, 'power.off', { reason });
    if (this.einsaetze[0] && this.einsaetze[0].endMs === null) {
      const e = this.einsaetze[0];
      e.endMs = t; e.patient = this.s.patientName;
      e.trend = this.monitor.trend.map((x) => ({ ...x }));
      e.cprSummary = this.cpr.cprSummaryLines(t);
    }
    this.comms.session();
    this.physio.setPacing({ active: false, rate: 70, ma: 0, demand: true }, t / 1000);
    this.cue({ k: 'stopAll' });
    this.monitor.nibdStop(t / 1000);
    // Ausschalten = Werkszustand: nächstes Einschalten wie das erste Hochfahren
    this.resetAll();
    const init = this.initial();
    const m = this.s.modules;
    this.s = { ...init, modules: { ...init.modules, pbox: m.pbox, defi: m.defi, batt: m.batt, mains: m.mains }, printer: { ...init.printer, paper: this.s.printer.paper } };
    // Ausschaltbildschirm „Shutdown…“ (Foto Mattsee); Dauer ANNAHME
    this.s.shutdownUntil = t + TIMING.shutdownMs.value;
  }

  /** HOME: Startbildschirm des aktuellen Modus – keine Menüs, Panels oder Fokus; im Monitor Ansicht „Standard“.
   *  Der Betriebsmodus (AED/Manuell/Schrittmacher) bleibt, damit eine laufende Therapie nicht abbricht. */
  private home(t: number) {
    const s = this.s;
    if (s.overlay?.k === 'prompt') this.log.add(t, 'prompt.cancel', { id: s.overlay.id });
    if (s.overlay?.k === 'config') this.dialogs.configClose(false, t);
    if (s.overlay?.k === 'list') this.lists.listClose(false, t);
    s.overlay = null;
    s.focus = null;
    s.panel = null;
    this.panelReturn = null;
    s.view = 0;
    s.nibdView = 'big';
    s.pacer.modeMenu = false;
    this.nibdInitialEdit = false;
    this.log.add(t, 'display.home');
  }

  prompt(id: Extract<Overlay, { k: 'prompt' }>['id'], text: string, keys: string[], until: number | null = null) {
    this.s.overlay = { k: 'prompt', id, text, keys, until };
  }

  private short(c: ControlId, t: number) {
    const s = this.s;
    const o = s.overlay;
    if (c === 'HOME') return o?.k === 'pin' ? undefined : this.home(t); // PIN-Eingabe bleibt offen
    // Ein/Aus wirkt auch während einer Code-Eingabe oder Bildanzeige: diese schließen, dann „System ausschalten?“
    if (c === 'POWER' && (o?.k === 'pin' || o?.k === 'image')) s.overlay = null;
    else if (o?.k === 'prompt' || o?.k === 'pin' || o?.k === 'image') return this.overlayKey(c, t);

    switch (c) {
      case 'POWER': {
        if (s.demo) return this.prompt('demoOff', 'Demo-Modus verlassen - System ausschalten?', ['', '', '', 'OK', '', '', 'Abbr.'], t + TIMING.powerOffConfirmTimeoutMs.value);
        const text = this.pacerActive() ? 'Schrittmacher ausschalten? - System ausschalten?' : 'System ausschalten?';
        return this.prompt('powerOff', text, ['', '', '', 'OK', '', '', 'Abbr.'], t + TIMING.powerOffConfirmTimeoutMs.value); // OK mittlere Funktionstaste (Foto Mattsee)
      }
      case 'MONITOR': return this.setMode('monitor', t);
      case 'AED': return this.setMode('aed', t);
      case 'MANUAL':
        if (s.mode === 'manual') { s.defi.energyByWheel = true; s.overlay = null; return; }
        return this.setMode('manual', t);
      case 'PACER': return this.setMode('pacer', t);
      // [Analyse] wirkt nur im AED-Modus, [Laden] nur im manuellen Modus – den Modus wechseln nur die Modustasten
      case 'ANALYSE':
        if (s.mode !== 'aed') return;
        return this.therapy.startAnalysis(t);
      case 'CHARGE':
        if (s.mode !== 'manual') return;
        return this.therapy.charge(t);
      case 'EVENT':
        this.log.add(t, 'device.event', { kind: 'manual' });
        return this.msg(t, 'Ereignis aufgezeichnet');
      case 'ALARM': return this.alarmKey(t);
      case 'PRINT': return this.printKey(t);
      case 'EINSATZ':
        this.print(t, 'Protokoll', `Einsatz ${this.einsaetze[0]?.id ?? ''}`);
        return this.msg(t, 'Protokollausdruck');
      case 'BACK': return this.back(t);
      case 'ENC': return this.encoderPress(t);
      default:
        if (c.startsWith('SK')) return this.menus.softkey(Number(c.slice(2)) - 1, t);
    }
  }

  private long(c: ControlId, t: number) {
    const s = this.s;
    switch (c) {
      case 'MONITOR':
        s.colors = s.colors === 'Standard' ? 'Invertiert' : 'Standard'; // GAN S. 41
        this.log.add(t, 'display.colors', { colors: s.colors });
        return;
      case 'ALARM':
        // nur mit konfigurierter Dauer „Alarm AUS“ (GAN S. 30, Kap. 7.4.6), sonst ohne Wirkung
        this.alarms.toggleSuppress(t / 1000);
        // Anzeige „Alarm unterdrückt: … s“ in der Statuszeile, keine Meldung unten (Foto Mattsee)
        this.log.add(t, 'alarm.suppress', { on: this.alarms.suppressed(t / 1000) });
        return;
      case 'EVENT':
        s.overlay = { k: 'eventList', idx: 0 };
        return;
      case 'EINSATZ':
        s.overlay = { k: 'einsatz', idx: 0 };
        return;
      case 'PRINT':
        this.print(t, 'Screenshot', `${this.clockStr(t)} · Einsatz ${s.einsatzNr} · ${s.user}`);
        this.log.add(t, 'device.screenshot');
        return this.msg(t, 'Screenshot gespeichert');
      case 'HOME':
        return this.prompt('lock', 'Eingabegerät sperren?', ['Alle', '', '', '', '', '', 'Abbr.']);
    }
  }

  private overlayKey(c: ControlId, t: number) {
    const s = this.s;
    const o = s.overlay!;
    const label = c.startsWith('SK') ? this.menus.softkeyLabels()[Number(c.slice(2)) - 1] : c === 'ENC' ? 'ENC' : '';
    if (o.k === 'image') {
      if (label === 'OK' || c === 'ENC' || c === 'HOME' || c === 'BACK') s.overlay = null;
      return;
    }
    if (o.k === 'pin') {
      if (!c.startsWith('SK')) { if (c === 'BACK') s.overlay = null; return; }
      const i = Number(c.slice(2)) - 1;
      if (label === 'Abbr.') { s.overlay = null; return; }
      if (label === '→') { o.page = o.page ? 0 : 1; return; }
      const d = Number(label);
      if (Number.isNaN(d) || i > 4) return;
      o.digits.push(d);
      if (o.digits.length === 4) {
        const code = o.digits.join('');
        s.overlay = null;
        if (o.purpose === 'login' && code === '2222') {
          s.user = 'BETREIBER';
          this.log.add(t, 'user.login', { user: 'BETREIBER' });
          return this.msg(t, 'Benutzer BETREIBER erfolgreich angemeldet');
        }
        if (o.purpose === 'login' && code === '1111') { s.user = 'STANDARD'; return this.msg(t, 'Benutzer STANDARD angemeldet'); }
        if (o.purpose === 'manDefi' || o.purpose === 'pacer') {
          if (code !== ACCESS_CODES[o.purpose]) { this.log.add(t, 'access.denied', { purpose: o.purpose }); return this.msg(t, 'Falscher Code'); }
          s.unlocked[o.purpose] = true;
          this.log.add(t, 'access.granted', { purpose: o.purpose });
          return this.setMode(o.purpose === 'manDefi' ? 'manual' : 'pacer', t);
        }
        return this.msg(t, 'Falscher Code');
      }
      return;
    }
    if (o.k !== 'prompt') return;
    const yes = label === 'OK' || label === 'Ja' || label === 'Alle' || label === 'Start' || label === 'Öffnen';
    const no = label === 'Abbr.' || label === 'Nein' || c === 'BACK' || c === 'HOME';
    if (!yes && !no) return;
    s.overlay = null;
    if (no) return void this.log.add(t, 'prompt.cancel', { id: o.id });
    switch (o.id) {
      case 'powerOff': case 'demoOff': return this.powerOff(t, 'user');
      case 'lock': s.locked = 'all'; return this.msg(t, 'Alles gesperrt');
      case 'upload': return this.telemetry.startUpload(t);
      case 'webMessage': return this.lists.openList('webMsg', t, this.comms.webMessages.findIndex((m) => !m.read));
      case 'pacerOff':
        s.pacer = { ...s.pacer, ...PACER.defaults.value, adjust: null, on: false, paused: false, modeMenu: false };
        this.therapy.updatePacing(t);
        return void this.log.add(t, 'pacer.off');
      case 'pacerPause': s.pacer.paused = true; this.therapy.updatePacing(t); return void this.log.add(t, 'pacer.pause');
      case 'pacerResume': s.pacer.paused = false; this.therapy.updatePacing(t); return void this.log.add(t, 'pacer.resume');
      case 'pacerFix': s.pacer.mode = 'FIX'; this.therapy.updatePacing(t); return void this.log.add(t, 'pacer.mode', { mode: 'FIX' });
    }
  }

  private setMode(m: Mode, t: number) {
    const s = this.s;
    if (s.mode === m) { s.overlay = null; s.panel = null; this.panelReturn = null; return; }
    // Bei laufendem Schrittmacher: Abfrage vor Wechsel in Defi-Modus (GAN S. 87)
    if ((m === 'aed' || m === 'manual') && this.pacerActive()) {
      return this.prompt('pacerOff', 'Schrittmacher ausschalten?', ['Ja', '', '', '', '', '', 'Nein']);
    }
    if (s.defi.phase === 'charging' || s.defi.phase === 'ready') this.therapy.discharge(t, 'modeChange');
    if (s.defi.phase === 'analysing') this.therapy.discharge(t, 'modeChange');
    // Zugangscode (GAN S. 180): Modus wechselt erst nach richtiger Eingabe; bis dahin bleibt der bisherige Modus
    if (m === 'pacer' && !s.unlocked.pacer && this.cfg.get('System.Einstellungen.pacerPin')) {
      s.overlay = { k: 'pin', purpose: 'pacer', digits: [], page: 0 };
      return;
    }
    if (m === 'manual' && !s.unlocked.manDefi && this.cfg.get('System.Einstellungen.manDefiPin')) {
      s.overlay = { k: 'pin', purpose: 'manDefi', digits: [], page: 0 };
      return;
    }
    const wasDefi = s.mode === 'aed' || s.mode === 'manual';
    // Energie im manuellen Modus gilt für die ganze Sitzung (bis zum Ausschalten): beim Verlassen merken
    if (s.mode === 'manual') this.manualEnergyIdx = s.defi.energyIdx;
    s.mode = m;
    s.overlay = null;
    s.panel = null;
    this.panelReturn = null;
    s.focus = null;
    this.log.add(t, 'mode.change', { mode: m });
    // Wechsel in die Defi-Modi: Kurven und Parameter der Defi-Ansicht (Foto Mattsee)
    if ((m === 'aed' || m === 'manual') && !wasDefi) this.viewDefi = { ...VIEW_DEFI, curves: [...VIEW_DEFI.curves], params: [...VIEW_DEFI.params] };
    if (m === 'aed') this.enterAed(t);
    if (m === 'manual') {
      // zurück nach Manuell: zuletzt eingestellte Energie, bestätigt (rot hinterlegt); erstes Mal: Voreinstellung, Wahl per Drehrad
      const saved = this.manualEnergyIdx;
      s.defi.child = this.monitor.padsChild();
      s.defi.energyIdx = saved === null ? this.presetEnergyIdx('manual') : Math.min(saved, this.maxEnergyIdx());
      s.defi.energyByWheel = saved === null;
      const auto = String(this.cfg.get('Defi.CPR.autoMan'));
      if (auto !== 'Aus') this.cpr.setMetronome(auto as MetronomeMode, t);
    }
    if (m === 'pacer') {
      if (!s.pacer.shownPlacement) {
        s.pacer.shownPlacement = true;
        s.overlay = { k: 'image', id: 'pacerPlacement', text: 'Empfohlene Elektrodenplatzierung' };
      }
      s.pacer.on = true;
      s.pacer.modeMenu = false;
      if (this.monitor.sensors.pads !== 'corpatch' || !this.monitor.padsOn()) this.msg(t, this.monitor.padsProblem() ?? 'Therapieelektr. anschl.');
      this.therapy.updatePacing(t);
    }
    if (m === 'monitor' || m === 'pacer') {
      if (m === 'monitor' && s.metronome.mode !== 'Aus') this.cpr.setMetronome('Aus', t);
    }
  }

  private enterAed(t: number) {
    const s = this.s;
    s.defi.child = this.monitor.padsChild();
    s.defi.energyIdx = this.presetEnergyIdx('aed');
    s.defi.analysisResult = null;
    const auto = String(this.cfg.get('Defi.CPR.autoAed'));
    if (auto !== 'Aus') this.cpr.setMetronome(auto as MetronomeMode, t);
    if (!this.monitor.padsOn()) {
      // ohne (angelegte) Therapieelektroden zuerst Ansage und Meldung „Therapieelektroden lose“ (Aufnahme Gerät Mattsee)
      this.cue({ k: 'voice', text: 'Therapieelektroden lose.' });
      return this.msg(t, 'Therapieelektroden lose');
    }
    if (this.cfg.get('Defi.Einstellungen.autostart') && this.monitor.sensors.pads === 'corpatch' && this.monitor.padsOn()) {
      this.cue({ k: 'voice', text: 'Patienten nicht berühren. Herzrhythmus wird analysiert.' });
      s.defi.phase = 'analysing'; s.defi.phaseSince = t + 3000; // 3 s Vorwarnzeit (GAN S. 72)
      return;
    }
    if (this.cfg.get('Defi.CPR.aamAed')) this.cue({ k: 'voice', text: 'Drücke Analyse-Taste.' });
  }

  private back(t: number) {
    const s = this.s;
    const o = s.overlay;
    if (o?.k === 'mainMenu' && o.sub !== null) { o.sub = null; return; }
    if (o?.k === 'ctx' && o.editing) { o.editing = false; return; }
    if (o?.k === 'config' && o.editing) { o.editing = false; return; }
    if (o?.k === 'list' && (o.edit || o.editing || o.confirm)) { o.edit = null; o.editing = false; o.confirm = null; return; }
    // nicht mit [OK] bestätigte Änderungen verwerfen (wie [Abbr.])
    if (o?.k === 'config') return this.dialogs.configClose(false, t);
    if (o?.k === 'list') return this.lists.listClose(false, t);
    if (o) { s.overlay = null; return; }
    if (s.mode === 'pacer' && s.pacer.modeMenu) { s.pacer.modeMenu = false; return; }
    if (s.panel) { this.closePanel(); return; }
    if (s.focus !== null) { s.focus = null; return; }
    void t;
  }

  // ════════════════════ Alarm-Taste ════════════════════
  private alarmKey(t: number) {
    const s = this.s;
    const o = s.overlay;
    if (o?.k !== 'alarmHistory') {
      s.overlay = { k: 'alarmHistory', idx: 0 }; // 1. Druck: Historie (GAN S. 38)
      return;
    }
    // weitere Drücke (Alarm-Taste oder Drehrad): gewählten Alarm quittieren – keine Meldung „Alarm quittiert“ unten; mit dem letzten quittierbaren Alarm schließt sich die Historie
    const a = this.alarms.acknowledgeAt(o.idx);
    if (a) {
      this.log.add(t, 'alarm.ack', { text: a.text });
      if (this.alarms.list().some((x) => !x.sticky && !x.acknowledged)) {
        o.idx = Math.max(0, Math.min(o.idx, this.alarms.list().length - 1));
        return;
      }
    }
    // letzter Alarm quittiert oder nichts mehr zu quittieren: Historie schließen
    // keine Meldung in der Meldungszeile: der Alarm steht nur in der Alarmhistorie (Vorgabe Instruktor)
    s.overlay = null;
  }

  // ════════════════════ Drehrad ════════════════════
  private encoderPress(t: number) {
    const s = this.s;
    const o = s.overlay;
    if (o?.k === 'mainMenu') {
      if (o.sub === null) { o.sub = o.idx; o.subIdx = 0; return; }
      return this.menus.openSubmenu(MENU[o.sub].label, MENU[o.sub].children[o.subIdx], t);
    }
    if (o?.k === 'ctx') return this.dialogs.ctxPress(o, t);
    if (o?.k === 'skCtx') return this.menus.skCtxPress(o, t);
    if (o?.k === 'config') return this.dialogs.configPress(o, t);
    if (o?.k === 'list') return this.lists.listPress(o, t);
    if (o?.k === 'alarmHistory') { this.alarmKey(t); return; }
    if (o?.k === 'eventList') { this.confirmEvent(o.idx, t); s.overlay = null; return; }
    if (o?.k === 'info') { s.overlay = null; return; }
    if (o?.k === 'einsatz' || o?.k === 'rekgList') return; // Auswahl nur mit dem Rad, Aktionen über Softkeys
    if (!o && s.panel === 'rekg') { if (s.rekg.state === 'patient') s.rekg.editing = !s.rekg.editing; return; }
    if (s.mode === 'manual' && s.defi.energyByWheel) {
      // Drücken beendet Energiewahl per Rad → danach nur Softkeys (GAN S. 80)
      s.defi.energyByWheel = false;
      return;
    }
    if (s.mode === 'pacer') {
      s.pacer.adjust = s.pacer.adjust === 'intensity' ? 'rate' : 'intensity'; // noch nichts gewählt: zuerst Intensität
      return;
    }
    if (s.panel === 'nibd') return;
    if (s.panel === 'lz' && s.lz.active) return; // Rad wählt nur den Zeitpunkt
    if (s.focus !== null) {
      const item = this.focusItems()[s.focus];
      if (item) s.overlay = { k: 'ctx', target: `${item.kind}:${item.id}`, idx: 0, editing: false };
      return;
    }
    s.overlay = { k: 'mainMenu', idx: 0, sub: null, subIdx: 0 };
  }

  private rotate(delta: number, t: number) {
    const s = this.s;
    const o = s.overlay;
    const clamp = (v: number, n: number) => Math.max(0, Math.min(n - 1, v));
    if (o?.k === 'prompt' || o?.k === 'pin' || o?.k === 'image') return;
    if (o?.k === 'mainMenu') {
      if (o.sub === null) o.idx = wrap(o.idx + delta, MENU.length);
      else o.subIdx = wrap(o.subIdx + delta, MENU[o.sub].children.length);
      return;
    }
    if (o?.k === 'ctx') return this.dialogs.ctxRotate(o, delta, t);
    if (o?.k === 'skCtx') { o.idx = wrap(o.idx + delta, this.menus.skCtxItems(o.which).length); o.until = t + SK_LIST_TIMEOUT_MS; return; }
    if (o?.k === 'config') return this.dialogs.configRotate(o, delta, t);
    if (o?.k === 'list') return this.lists.listRotate(o, delta);
    if (o?.k === 'alarmHistory') { o.idx = wrap(o.idx + delta, Math.max(1, this.alarms.list().length)); return; }
    if (o?.k === 'eventList') {
      // „Letztes löschen“ ist der letzte Eintrag der Liste, anwählbar nur, wenn es ein manuelles Ereignis zu löschen gibt
      const n = EVENTS_PRESET.length + (this.lastManualEvent() ? 1 : 0);
      o.idx = wrap(o.idx + delta, n);
      return;
    }
    if (o?.k === 'einsatz') { o.idx = Math.max(0, Math.min(this.einsaetze.length - 1, o.idx + delta)); return; }
    if (o?.k === 'rekgList') { o.idx = Math.max(0, Math.min((this.einsatzInfo(o.e)?.rekgs.length ?? 1) - 1, o.idx + delta)); return; }
    if (!o && s.panel === 'rekg') {
      const r = s.rekg;
      if (r.state !== 'patient') return;
      if (!r.editing) { r.field = clamp(r.field + delta, 2); return; }
      if (r.field === 0) { const v = ['--', 'männlich', 'weiblich'] as const; r.sex = v[wrap(v.indexOf(r.sex) + delta, 3)]; }
      else r.age = r.age === null ? (delta > 0 ? 50 : 50) : Math.max(0, Math.min(120, r.age + delta));
      return;
    }
    if (s.mode === 'manual' && s.defi.energyByWheel && (s.defi.phase === 'idle' || s.defi.phase === 'ready')) {
      if (s.defi.phase === 'ready') this.therapy.discharge(t, 'energyChange'); // ANNAHME
      s.defi.energyIdx = clamp(s.defi.energyIdx + delta, this.maxEnergyIdx() + 1);
      this.log.add(t, 'defi.energy', { energyJ: this.energy() });
      return;
    }
    if (s.mode === 'pacer' && !s.pacer.modeMenu) {
      const p = s.pacer;
      if (p.adjust === null) return; // erst über Intens./Freq. (oder Drehrad drücken) wählen
      if (p.adjust === 'rate') {
        const r = PACER.rate.value;
        const max = p.mode === 'OVERDRIVE' ? 300 : r.max; // OVERDRIVE bis 300/min (SW 3.1-Schulung)
        p.rate = Math.max(r.min, Math.min(max, p.rate + delta * r.step));
        this.log.add(t, 'pacer.rate', { rate: p.rate });
      } else {
        p.intensityMa = stepIntensity(p.intensityMa, delta);
        this.log.add(t, 'pacer.intensity', { mA: p.intensityMa });
      }
      this.therapy.updatePacing(t);
      return;
    }
    if (s.panel === 'nibd' && this.nibdInitialEdit) {
      const n = this.monitor.nibd;
      const lim = NIBD_INITIAL[n.mode];
      n.initial = Math.max(lim.min, Math.min(lim.max, n.initial + delta * 10));
      return;
    }
    if (s.panel === 'lz' && s.lz.active) {
      // gelber Balken: je Raststufe ein Kurvenfeld weiter; am Ende folgt die Kaskade wieder dem aktuellen Zeitpunkt
      const { from, latest } = this.rekg.lzRange(t);
      const row = Device.lzRowS(s.lz.speed) * 1000;
      const cur = s.lz.t0 ?? latest;
      const next = Math.max(from, Math.min(latest, cur + delta * row));
      s.lz.t0 = next >= latest ? null : next;
      return;
    }
    // Fokus über Parameterfelder und Kurven bewegen (GAN S. 51)
    const n = this.focusItems().length;
    if (s.focus === null) s.focus = delta > 0 ? 0 : n - 1;
    else s.focus = (s.focus + delta + n) % n;
  }
  nibdInitialEdit = false;
  /** IBD: Beschriftung des Messorts je Kanal (Anwendereinstellung des Einsatzes) */
  ibpLabels: string[] = ['IBD', 'IBD', 'IBD', 'IBD'];
  /** IBD-Nullkalibrierung P[n] (GAN S. 151) */
  ibpCalibrate(ch: number, t: number) {
    const ok = this.monitor.ibpCalibrate(ch, t / 1000);
    this.log.add(t, 'ibp.calibrate', { ch, ok });
  }

  cfgBackup: Map<string, string | number | boolean | null> | null = null;
  limitsBackup: unknown = null;

  /** Felder des aktuell sichtbaren Reiters, linear (Spalte für Spalte) */
  /** freigeschaltete Optionen (Lizenzen) der EKG-Interpretation – vom Instruktor wählbar */
  licenses = { glasgowFull: true, hesPro: false };

  // ── R-EKG-Aufzeichnung: alle 12 Ableitungen werden während der Vorschau laufend mitgeschrieben (je Abtastung der
  //    gerade aktuelle Wert). [Start] speichert genau diesen Abschnitt – Anzeige und Ausdruck zeigen, was vermessen wurde.
  static readonly REKG_LEADS = REKG_LEADS;
  static readonly REKG_RATE = REKG_RATE;
  rekgBuf: { t0: number; data: number[][] } | null = null;
  rekgSnaps = new Map<string, RekgSnap>();

  static readonly LZ_SPEEDS = LZ_SPEEDS;
  static lzRowS(speed: number) { return lzRowS(speed); }

  /** Einsatz des geöffneten Langzeit-EKGs (Index in der Einsatz-Übersicht, 0 = laufender) */
  lzEinsatz = 0;

  static readonly REKG_AMPS = REKG_AMPS;

  chargingDuringAnalysis = false;
  chargeStartedAt: number | null = null;
  /** CPR-Zyklus (cprTimerStart), für den „Drücke Analyse-Taste“ schon angesagt wurde */
  analysePromptFor: number | null = null;

  // ════════════════════ Drucker (virtuell) ════════════════════
  private printKey(t: number) {
    const p = this.s.printer;
    // Drucken bricht jeden laufenden Druckvorgang ab: Protokoll, R-EKG, Echtzeitausdruck (GAN S. 38)
    if (p.running || this.printerBusy) {
      p.running = false;
      this.log.add(t, 'print.stop', { reason: 'user' });
      return this.msg(t, 'Druckvorgang abgebrochen');
    }
    if (!p.paper) return this.msg(t, 'Papier prüfen');
    p.running = true;
    p.since = t;
    this.print(t, 'Echtzeitausdruck', String(this.cfg.get('Drucker.Kurven.speed')));
  }
  /** Echtzeitausdruck: automatisch beenden nach „AutoAus“ (Drucker - Kurven, GAN S. 162) */
  private tickPrinter(t: number) {
    const p = this.s.printer;
    if (!p.running) return;
    const sec = parseFloat(String(this.cfg.get('Drucker.Kurven.autoOff')));
    if (sec > 0 && t - p.since >= sec * 1000) {
      p.running = false;
      this.log.add(t, 'print.stop', { reason: 'autoOff' });
    }
  }
  print(t: number, kind: string, detail: string) {
    const p = this.s.printer;
    if (!p.paper) { this.msg(t, 'Papier prüfen'); return; }
    p.jobs.unshift({ t, kind, detail: `SIMULATION · ${detail}` });
    p.jobs = p.jobs.slice(0, 50);
    this.log.add(t, 'print', { kind, detail });
  }

  // ════════════════════ Datenmanagement, Telemetrie, Bluetooth (GAN Kap. 8, 9) ════════════════════
  comms = new Comms();
  /** Trend eines früheren Einsatzes (aus der Einsatz-Übersicht geöffnet); null = laufender Einsatz */
  trendView: TrendSample[] | null = null;
  /** Trenddaten der Anzeige: laufender Einsatz oder der in der Einsatz-Übersicht gewählte */
  trendData(): TrendSample[] { return this.trendView ?? this.monitor.trend; }
  listBackup: string | null = null;
  /** zu sendendes R-EKG (Ziel wird im Telefonbuch gewählt) */
  sendRekg: { nr: number; einsatz: number } | null = null;
  /** Rückkehr nach Schließen des Listenfensters (z. B. R-EKG-Übersicht) */
  listReturn: Overlay | null = null;

  // ─── CPR-Auswertung (CPR summary) ───
  static emptyCprStats() { return { first: null as number | null, last: null as number | null, handsOnS: 0, compressions: 0, depthSum: 0, inDepth: 0, inRate: 0, pauses: [] as number[], pauseFrom: null as number | null, lastSample: null as number | null }; }
  cprStats = Device.emptyCprStats();

  // ════════════════════ Module ════════════════════
  setModules(m: Partial<DeviceState['modules']>, t: number) {
    const before = { ...this.s.modules };
    Object.assign(this.s.modules, m);
    // Verbindungswechsel während AED-Analyse bricht die Analyse ab (GAN S. 73)
    if (this.s.defi.phase === 'analysing' && (before.pbox !== this.s.modules.pbox || before.defi !== this.s.modules.defi)) {
      this.s.defi.phase = 'idle';
      this.msg(t, 'Analyse abgebrochen');
    }
    this.log.add(t, 'modules', { ...m });
  }

  /** Systemalarme der Module für die Anzeige (zusätzlich zur Alarm Engine) */
  moduleAlarms(): AlarmRecord[] {
    const out: AlarmRecord[] = [];
    const m = this.s.modules;
    const mk = (key: string, text: string, priority: AlarmRecord['priority'], short?: string): AlarmRecord => ({ key, text, short, priority, type: 'system', active: true, acknowledged: false, since: 0 });
    const cat = (id: 'PBOX' | 'DEFI' | 'AKKU' | 'PAPER') => mk(id, ALARM_CATALOG[id].long, ALARM_CATALOG[id].prio, ALARM_CATALOG[id].short);
    if (m.pbox === 'none') out.push(cat('PBOX'));
    if (m.defi === 'none') out.push(cat('DEFI'));
    // Ladestand < 20 % der Gesamtladung (GAN Tab. 11-1)
    if (Math.min(m.batt.mon, m.batt.pbox, m.batt.defi) < 20 && !m.mains) out.push(cat('AKKU'));
    if (!this.s.printer.paper) out.push(cat('PAPER'));
    if (this.s.mode !== 'monitor' && !this.monitor.padsOn()) out.push(mk('PADS', 'Therapieelektroden lose', 'high'));
    return out;
  }

  // ── MenuUnit (device/menus.ts)
  softkeyLabels() { return this.menus.softkeyLabels(); }
  skCtxItems(which: SkList) { return this.menus.skCtxItems(which); }
  // ── DialogUnit (device/dialogs.ts)
  configFields(o: Extract<Overlay, { k: 'config' }>) { return this.dialogs.configFields(o); }
  configValue(key: string) { return this.dialogs.configValue(key); }
  ctxRowsFor(o: Extract<Overlay, { k: 'ctx' }>) { return this.dialogs.ctxRowsFor(o); }
  ctxList(o: Extract<Overlay, { k: 'ctx' }>) { return this.dialogs.ctxList(o); }
  // ── RekgUnit (device/rekg.ts)
  rekgValue(lead: Lead, ts: number) { return this.rekg.rekgValue(lead, ts); }
  rekgSnap(einsatzId: string, nr: number) { return this.rekg.rekgSnap(einsatzId, nr); }
  lzRange(t: number) { return this.rekg.lzRange(t); }
  rekgReady(t: number) { return this.rekg.rekgReady(t); }
  rekgKeyDisabled(label: string, t: number) { return this.rekg.rekgKeyDisabled(label, t); }
  rekgDetail(nr: number, einsatz = 0) { return this.rekg.rekgDetail(nr, einsatz); }
  // ── TherapyUnit (device/therapy.ts)
  isCharging() { return this.therapy.isCharging(); }
  chargeProgress(t: number) { return this.therapy.chargeProgress(t); }
  stimulating(t: number) { return this.therapy.stimulating(t); }
  // ── CprUnit (device/cpr.ts)
  setMetronome(m: MetronomeMode, t: number) { return this.cpr.setMetronome(m, t); }
  metronomeSchedule() { return this.cpr.metronomeSchedule(); }
  cprSummaryLines(t: number) { return this.cpr.cprSummaryLines(t); }
  // ── ListUnit (device/lists.ts)
  listRows(o: Extract<Overlay, { k: 'list' }>) { return this.lists.listRows(o); }
  listKeys(o: Extract<Overlay, { k: 'list' }>) { return this.lists.listKeys(o); }
  patientLines() { return this.lists.patientLines(); }
  // ── TelemetryUnit (device/telemetry.ts)
  setLinks(p: { network?: boolean; btRange?: boolean }, t: number) { return this.telemetry.setLinks(p, t); }
  receiveWebMessage(text: string, t: number) { return this.telemetry.receiveWebMessage(text, t); }
}

/** 0 → 10 mA in einem Schritt, darüber 5-mA-Schritte bis 150 mA (GAN S. 22 Tab. 3-2, S. 89). */
export function stepIntensity(mA: number, delta: number): number {
  const { lowMax, max, highStep } = PACER.intensity.value;
  const lowStep = PACER.intensityLowStepMa.value;
  let v = mA;
  for (let i = 0; i < Math.abs(delta); i++) {
    if (delta > 0) v = v < lowMax ? v + lowStep : Math.min(max, v + highStep);
    else v = v <= lowMax ? Math.max(0, v - lowStep) : v - highStep;
  }
  return v;
}
