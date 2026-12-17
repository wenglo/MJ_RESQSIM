/** Defibrillation (AED nach Anhang H, manuell, synchronisiert) und Schrittmacher. Teil der Device State Engine (device.ts). */
import type { Device } from '../device';
import { idxOfEnergy } from './util';
import { PACER, TIMING } from '../profile';

export class TherapyUnit {
  constructor(private readonly d: Device) {}

  softkeyDefi(label: string, t: number) {
    const s = this.d.s;
    const d = s.defi;
    switch (label) {
      case 'Metronom': return this.d.menus.openSkList('Metronom', this.d.menus.skCtxItems('Metronom').indexOf(s.metronome.mode), t);
      case 'Energie': d.energyByWheel = true; return;
      case 'Sync': {
        const autoAllowed = !!this.d.cfg.get('Defi.Einstellungen.autoSync');
        d.sync = d.sync === 'async' ? 'sync' : d.sync === 'sync' ? (autoAllowed ? 'auto' : 'async') : 'async';
        this.d.log.add(t, 'defi.sync', { mode: d.sync });
        return;
      }
      case '50': case '100': case '200':
        if (d.phase === 'ready') this.discharge(t, 'energyChange');
        d.energyIdx = Math.min(idxOfEnergy(Number(label)), this.d.maxEnergyIdx());
        d.energyByWheel = false; // per Softkey gewählt = bestätigt (Feld rot hinterlegt)
        this.d.log.add(t, 'defi.energy', { energyJ: this.d.energy() });
        return;
      case 'Abbr.': {
        // bricht Analyse/Laden/Schockbereitschaft ab. Nur im AED-Modus und nur, wenn wirklich etwas abgebrochen
        // wurde (oder der Zyklus schon läuft), startet der CPR-Zyklus neu (GAN S. 72) – sonst kein Tortendiagramm
        const was = d.phase;
        if (was !== 'idle') this.discharge(t, 'user');
        if (s.mode === 'aed' && (was !== 'idle' || d.cprTimerStart !== null)) d.cprTimerStart = t;
        return;
      }
      case 'CPR fort.':
        if (d.phase !== 'idle') this.discharge(t, 'user');
        d.cprTimerStart = t;
        d.reminderAt = null;
        return;
      case 'Verbinden':
        // Bluetooth zum corpuls cpr direkt aus dem Defi-Modus; nach bestehender Verbindung ausgegraut (GAN S. 222)
        if (this.d.comms.btLinks.some((l) => l.kind === 'cpr')) return;
        if (!this.d.lists.btAvailable()) return this.d.msg(t, 'BT-Verbindung nicht möglich');
        return this.d.lists.openList('btTarget', t);
    }
  }

  softkeyPacer(label: string, t: number) {
    const p = this.d.s.pacer;
    switch (label) {
      case 'Intens.': p.adjust = 'intensity'; return;
      case 'Freq.': p.adjust = 'rate'; return;
      case 'Modus': p.modeMenu = true; return;
      case 'Zurück': p.modeMenu = false; return;
      case 'OK': p.modeMenu = false; this.d.s.focus = null; return;
      case 'FIX': p.mode = 'FIX'; p.modeMenu = false; this.updatePacing(t); return void this.d.log.add(t, 'pacer.mode', { mode: 'FIX' });
      case 'DEMAND':
        if (!this.d.monitor.leadAvailable('II')) { this.d.msg(t, 'Kein EKG-Kabel (Schrittm.)'); return; }
        p.mode = 'DEMAND'; p.modeMenu = false; this.updatePacing(t); return void this.d.log.add(t, 'pacer.mode', { mode: 'DEMAND' });
      case 'OVR': {
        // OVERDRIVE: Frequenz knapp unterhalb der Patientenfrequenz (GAN S. 91)
        const hf = this.d.monitor.measured.hf ?? 100;
        p.mode = 'OVERDRIVE';
        p.rate = Math.max(30, Math.floor((hf - 5) / 5) * 5);
        p.adjust = 'intensity';
        p.modeMenu = false;
        this.updatePacing(t);
        return void this.d.log.add(t, 'pacer.mode', { mode: 'OVERDRIVE', rate: p.rate });
      }
      case 'Pause': return this.d.prompt('pacerPause', 'Stimulation anhalten?', ['Ja', '', '', '', '', '', 'Nein']);
      case 'Fortsetzen': return this.d.prompt('pacerResume', 'Stimulation fortsetzen?', ['Ja', '', '', '', '', '', 'Nein']);
      case 'Aus': return this.d.prompt('pacerOff', 'Schrittmacher ausschalten?', ['Ja', '', '', '', '', '', 'Nein']);
    }
  }

  // ════════════════════ Defibrillation (rein virtuell) ════════════════════
  startAnalysis(t: number) {
    const s = this.d.s;
    const d = s.defi;
    const padsProblem = this.d.monitor.padsProblem();
    if (padsProblem) { this.d.msg(t, padsProblem); return; }
    if (d.phase === 'ready' || d.phase === 'charging') this.discharge(t, 'reanalysis');
    d.phase = 'analysing';
    d.phaseSince = t;
    d.analysisResult = null;
    d.shockLocked = false;
    d.cprTimerStart = null; // Tortendiagramm steht während der Analyse; läuft nach „kein Schock“ bzw. erst nach dem Schock los
    this.d.log.add(t, 'aed.analysisStart');
    this.d.cue({ k: 'voice', text: 'Patienten nicht berühren. Herzrhythmus wird analysiert.' });
    this.d.msg(t, 'Patienten nicht berühren - Herzrhythmus wird analysiert');
  }

  tickDefi(t: number) {
    const s = this.d.s;
    const d = s.defi;
    if (d.phase === 'analysing') {
      const el = t - d.phaseSince;
      if (el < 0) return;
      // Bewertung in Blöcken à 4 s (GAN Anhang H). Ergebnis aus dem Rhythmusmodell, nicht aus einer Signalanalyse.
      const shockable = this.d.physio.shockable() && !this.d.physio.state.cpr && !this.d.physio.state.motionArtifact;
      if (el >= 4000 && shockable && !this.d.chargingDuringAnalysis) {
        this.d.chargingDuringAnalysis = true;
        if (this.d.cfg.get('Defi.Einstellungen.chargeToneAed')) this.d.cue({ k: 'chargeStart', ms: TIMING.chargeMs.value });
        this.d.chargeStartedAt = t;
        this.d.log.add(t, 'defi.charge', { energyJ: this.d.energy() });
      }
      if (el >= 8000) { // Analysedauer 8–12 s (Produkttraining SW 3.1 Folie 85)
        d.analysisResult = shockable ? 'shock' : 'noShock';
        d.resultAt = t;
        this.d.log.add(t, 'aed.result', { result: d.analysisResult });
        if (shockable) {
          // keine Ansage „Schock empfohlen“: bei schockbarem Rhythmus wird direkt geladen (Gerät Mattsee)
          d.phase = 'charging';
          d.phaseSince = this.d.chargeStartedAt ?? t;
          this.d.msg(t, 'Schock empfohlen');
        } else {
          this.d.cue({ k: 'voice', text: 'Kein Schock empfohlen.' });
          this.d.cue({ k: 'voice', text: 'HLW durchführen.' }); // GAN Meldungstabelle; Ansage aus der Aufnahme
          d.phase = 'idle';
          d.shockLocked = true;
          d.cprTimerStart = t;
          this.d.msg(t, 'Kein Schock empfohlen');
        }
        this.d.chargingDuringAnalysis = false;
        this.d.chargeStartedAt = null;
      }
      return;
    }
    if (d.phase === 'charging' && t - d.phaseSince >= TIMING.chargeMs.value) {
      d.phase = 'ready';
      d.phaseSince = t;
      this.d.cue({ k: 'ready' });
      if (s.mode === 'aed') this.d.msg(t, 'Schock abgeben'); // keine Sprachansage: gibt es in der Aufnahme des Geräts nicht
      else this.d.msg(t, 'Bereit zum Schock');
      this.d.log.add(t, 'defi.ready', { energyJ: this.d.energy() });
    } else if (d.phase === 'ready' && t - d.phaseSince >= TIMING.readyHoldMs.value) {
      this.discharge(t, 'timeout');
    }
    // synchronisierter Schock wartet auf die nächste R-Zacke (Auto Sync: max. 1 s, GAN S. 78)
    if (d.syncArmedAt !== null) {
      const b = this.d.physio.lastQrs(t / 1000);
      if (b && b.t * 1000 >= d.syncArmedAt) return this.deliverShock(t, true);
      if (d.sync === 'auto' && t - d.syncArmedAt > 1000) return this.deliverShock(t, false);
    }
    // Erinnerung Rhythmuskontrolle (Option „Erinnerung Man.“, GAN S. 80)
    const cycleMs = String(this.d.cfg.get('Defi.CPR.interval')) === '3 min' ? 180_000 : 120_000;
    if (s.mode === 'manual' && d.reminderAt !== null && t >= d.reminderAt) {
      d.reminderAt = null;
      this.d.msg(t, 'Rhythmuskontrolle durchführen');
      this.d.cue({ k: 'voice', text: 'Rhythmuskontrolle durchführen.' });
    }
    // „Drücke Analyse-Taste“ genau einmal je abgelaufenem CPR-Zyklus (nicht je Tick)
    if (s.mode === 'aed' && d.cprTimerStart !== null && d.phase === 'idle' && t - d.cprTimerStart >= cycleMs && this.d.analysePromptFor !== d.cprTimerStart) {
      this.d.analysePromptFor = d.cprTimerStart;
      this.d.cue({ k: 'voice', text: 'Drücke Analyse-Taste.' });
      this.d.msg(t, 'Drücke Analyse-Taste');
    }
  }

  /** lädt gerade (auch Vorladen während der AED-Analyse) – für den Hochladeton */
  isCharging() {
    return this.d.s.defi.phase === 'charging' || (this.d.s.defi.phase === 'analysing' && this.d.chargingDuringAnalysis);
  }

  /** Ladefortschritt 0…1 für den Ladebalken – läuft ab Ladebeginn, auch beim Vorladen während der AED-Analyse */
  chargeProgress(t: number) {
    const d = this.d.s.defi;
    if (d.phase === 'ready') return 1;
    const since = d.phase === 'charging' ? d.phaseSince : d.phase === 'analysing' && this.d.chargingDuringAnalysis ? this.d.chargeStartedAt : null;
    return since === null ? 0 : Math.max(0, Math.min(1, (t - since) / TIMING.chargeMs.value));
  }

  charge(t: number) {
    const d = this.d.s.defi;
    if (d.phase !== 'idle') return;
    const padsProblem = this.d.monitor.padsProblem();
    if (padsProblem) return this.d.msg(t, padsProblem);
    d.phase = 'charging';
    d.phaseSince = t;
    // Tortendiagramm startet erst mit dem Schock (deliverShock), nicht schon beim Laden
    this.d.msg(t, 'Defibrillator wird geladen');
    if (this.d.cfg.get('Defi.Einstellungen.chargeToneMan')) this.d.cue({ k: 'chargeStart', ms: TIMING.chargeMs.value });
    this.d.log.add(t, 'defi.charge', { energyJ: this.d.energy() });
  }

  shockPressed(t: number) {
    const s = this.d.s;
    const d = s.defi;
    if ((s.mode !== 'manual' && s.mode !== 'aed') || d.phase !== 'ready') return;
    if (s.mode === 'aed' && d.shockLocked) return;
    // Bei Paddles sind die Tasten an der Monitoreinheit gesperrt (GAN S. 76)
    if (this.d.monitor.sensors.pads === 'paddles') return this.d.msg(t, 'Schock über Paddle-Tasten auslösen');
    if (s.mode === 'manual' && d.sync !== 'async') {
      // SYNC ohne QRS: keine Abgabe (GAN S. 78)
      if (d.sync === 'sync' && !this.d.physio.lastQrs(t / 1000)) return this.d.msg(t, 'Keine QRS-Komplexe');
      d.syncArmedAt = t;
      return;
    }
    this.deliverShock(t, false);
  }

  deliverShock(t: number, synced: boolean) {
    const s = this.d.s;
    const d = s.defi;
    d.syncArmedAt = null;
    d.phase = 'idle';
    d.shocks += 1;
    d.lastShockAt = t;
    d.cprTimerStart = t;
    this.d.cue({ k: 'shock' });
    if (s.mode === 'aed') {
      this.d.msg(t, 'Schock abgegeben - HLW'); // GAN Meldungstabelle
      this.d.cue({ k: 'voice', text: 'HLW durchführen.' });
    } else this.d.msg(t, 'Schock abgegeben');
    this.d.log.add(t, 'defi.shock', { energyJ: this.d.energy(), n: d.shocks, synced, mode: s.mode, simulated: true });
    if (this.d.cfg.get('Defi.Einstellungen.shockPrint')) this.d.print(t, 'Schockprotokoll', `${this.d.energy()} J · Schock ${d.shocks} · ${synced ? 'SYNC' : 'ASYNC'}`);
    if (s.mode === 'manual' && this.d.cfg.get('Defi.Einstellungen.reminder')) {
      d.reminderAt = t + (String(this.d.cfg.get('Defi.CPR.interval')) === '3 min' ? 180_000 : 120_000);
    }
    if (this.d.shockOutcome) {
      this.d.physio.set({ rhythm: this.d.shockOutcome.rhythm, pulse: this.d.shockOutcome.pulse }, t / 1000);
      this.d.log.add(t, 'scenario.shockOutcome', { ...this.d.shockOutcome });
    }
  }

  discharge(t: number, reason: string) {
    const d = this.d.s.defi;
    const was = d.phase;
    d.phase = 'idle';
    d.syncArmedAt = null;
    this.d.chargingDuringAnalysis = false;
    if (was === 'ready' || was === 'charging') {
      this.d.log.add(t, 'defi.internalDischarge', { reason });
      // Schock verfallen (30 s nicht ausgelöst): Reanimation geht weiter, CPR-Zyklus läuft los
      if (reason === 'timeout') d.cprTimerStart = t;
      if (reason === 'timeout' || reason === 'user') this.d.msg(t, 'Schock abgebrochen');
      if (this.d.s.mode === 'manual' && this.d.cfg.get('Defi.Einstellungen.reminder')) d.reminderAt = t + 120_000;
    }
  }

  // ════════════════════ Schrittmacher ════════════════════
  updatePacing(t: number) {
    const p = this.d.s.pacer;
    const active = this.d.s.power !== 'off' && p.on && !p.paused && this.d.monitor.sensors.pads === 'corpatch' && this.d.monitor.padsOn();
    // DEMAND ohne gültiges EKG: Stimulation stoppt, Abfrage FIX (GAN S. 88)
    if (active && p.mode === 'DEMAND' && p.intensityMa > 0 && !this.d.monitor.leadAvailable('II')) {
      if (this.d.s.overlay?.k !== 'prompt') this.d.prompt('pacerFix', 'In Schrittmacher-Modus FIX wechseln?', ['Ja', '', '', '', '', '', 'Nein'], t + TIMING.pacerFixPromptTimeoutMs.value);
      this.d.physio.setPacing({ active: false, rate: p.rate, ma: 0, demand: true }, t / 1000);
      return;
    }
    this.d.physio.setPacing({ active, rate: p.rate, ma: p.intensityMa, demand: p.mode === 'DEMAND' }, t / 1000);
  }

  tickPacer(t: number) {
    const p = this.d.s.pacer;
    if (!p.on) return;
    // Schrittmacher schaltet ab, wenn die Elektroden entfernt werden (GAN S. 87)
    if ((this.d.monitor.sensors.pads !== 'corpatch' || !this.d.monitor.padsOn()) && p.intensityMa > 0) {
      this.d.s.pacer = { ...p, ...PACER.defaults.value, on: this.d.s.mode === 'pacer' };
      this.updatePacing(t);
      this.d.msg(t, 'Schrittm.-Stromkreis offen');
    }
  }

  /** Stimuliert der Schrittmacher gerade? (für „STIM“ blinkend/stehend) */
  stimulating(t: number) {
    return this.d.physio.spikesBetween(t / 1000 - 1.6, t / 1000 + 0.01).length > 0;
  }

}
