import { describe, expect, it } from 'vitest';
import { ENERGY_STEPS_J, InputEngine, Simulator, stepIntensity, TIMING } from '../src';
import type { ControlId } from '../src';

const press = (sim: Simulator, c: ControlId, t: number, holdMs = 100) => {
  sim.feed({ kind: 'down', control: c, t, source: 'test' });
  for (let x = t; x <= t + holdMs; x += 50) sim.tick(x);
  sim.feed({ kind: 'up', control: c, t: t + holdMs, source: 'test' });
  sim.tick(t + holdMs);
};
const on = () => {
  const sim = new Simulator();
  press(sim, 'POWER', 0);
  return sim;
};

describe('Input Engine', () => {
  it('kurzer Druck → short beim Loslassen', () => {
    const ie = new InputEngine();
    ie.feed({ kind: 'down', control: 'ALARM', t: 0, source: 'test' });
    expect(ie.tick(2999)).toEqual([]);
    const out = ie.feed({ kind: 'up', control: 'ALARM', t: 2999, source: 'test' });
    expect(out.map((g) => g.kind)).toEqual(['short', 'release']);
  });
  it('Langdruck ab 3 s (GAN S. 37–38), danach kein short', () => {
    const ie = new InputEngine();
    ie.feed({ kind: 'down', control: 'ALARM', t: 0, source: 'test' });
    expect(ie.tick(3000).map((g) => g.kind)).toEqual(['long']);
    expect(ie.tick(4000)).toEqual([]); // nur einmal
    expect(ie.feed({ kind: 'up', control: 'ALARM', t: 4000, source: 'test' }).map((g) => g.kind)).toEqual(['release']);
  });
  it('Ein/Aus ≥ 8 s → Notabschaltung', () => {
    const ie = new InputEngine();
    ie.feed({ kind: 'down', control: 'POWER', t: 0, source: 'test' });
    expect(ie.tick(7999)).toEqual([]);
    expect(ie.tick(8000).map((g) => g.kind)).toEqual(['veryLong']);
  });
  it('Tastatur-Autorepeat erzeugt keine Doppelgesten', () => {
    const ie = new InputEngine();
    ie.feed({ kind: 'down', control: 'SK1', t: 0, source: 'keyboard' });
    expect(ie.feed({ kind: 'down', control: 'SK1', t: 30, source: 'keyboard' })).toEqual([]);
  });
});

describe('Ein/Aus (GAN S. 47–49)', () => {
  it('Einschalten über AED startet im AED-Modus', () => {
    const sim = new Simulator();
    press(sim, 'AED', 0);
    expect(sim.device.s.power).toBe('on');
    expect(sim.device.s.mode).toBe('aed');
  });
  it('Einschalten über Manuell startet im manuellen Modus', () => {
    const sim = new Simulator();
    press(sim, 'MANUAL', 0);
    expect(sim.device.s.mode).toBe('manual');
  });
  it('Ausschalten nur nach Bestätigung [OK]', () => {
    const sim = on();
    press(sim, 'POWER', 1000);
    expect(sim.device.view(1200).dialogText).toBe('System ausschalten?');
    press(sim, 'SK1', 2000); // OK
    expect(sim.device.s.power).toBe('off');
  });
  it('Sicherheitsabfrage verschwindet nach 10 s, Gerät bleibt an', () => {
    const sim = on();
    press(sim, 'POWER', 1000);
    sim.tick(1100 + TIMING.powerOffConfirmTimeoutMs.value);
    expect(sim.device.s.dialog).toBeNull();
    expect(sim.device.s.power).toBe('on');
  });
  it('[Abbr.] bricht das Ausschalten ab', () => {
    const sim = on();
    press(sim, 'POWER', 1000);
    press(sim, 'SK7', 1500);
    expect(sim.device.s.power).toBe('on');
  });
  it('aktiver Schrittmacher ändert den Abfragetext', () => {
    const sim = on();
    press(sim, 'PACER', 500);
    press(sim, 'SK3', 600); // Intens.
    sim.feed({ kind: 'rotate', delta: 5, t: 700, source: 'test' });
    press(sim, 'POWER', 800);
    expect(sim.device.view(900).dialogText).toBe('Schrittmacher ausschalten? - System ausschalten?');
  });
});

describe('Manuelle Defibrillation (GAN S. 77–84, 315)', () => {
  it('Energiestufen 2,3,4,5,10…200 J', () => {
    const e = ENERGY_STEPS_J.value;
    expect(e.slice(0, 6)).toEqual([2, 3, 4, 5, 10, 15]);
    expect(e[e.length - 1]).toBe(200);
    expect(e.every((v, i) => i < 4 || v % 5 === 0)).toBe(true);
  });
  it('Werkseinstellung 200 J, Drehrad wählt Energie mit Anschlag', () => {
    const sim = on();
    press(sim, 'MANUAL', 500);
    expect(sim.device.energy()).toBe(200);
    sim.feed({ kind: 'rotate', delta: 3, t: 700, source: 'test' });
    expect(sim.device.energy()).toBe(200);
    sim.feed({ kind: 'rotate', delta: -2, t: 800, source: 'test' });
    expect(sim.device.energy()).toBe(190);
  });
  it('Laden → nach 5 s bereit → Schock nur bei Bereitschaft', () => {
    const sim = on();
    press(sim, 'MANUAL', 500);
    press(sim, 'SHOCK', 600); // ungeladen: nichts
    expect(sim.device.s.defi.shocks).toBe(0);
    press(sim, 'CHARGE', 1000);
    expect(sim.device.s.defi.phase).toBe('charging');
    sim.tick(1100 + TIMING.chargeMs.value);
    expect(sim.device.s.defi.phase).toBe('ready');
    press(sim, 'SHOCK', 7000);
    expect(sim.device.s.defi.shocks).toBe(1);
    expect(sim.device.log.all().some((e) => e.type === 'defi.shock' && e.data?.simulated === true)).toBe(true);
  });
  it('ohne Schock nach 30 s Bereitschaft interne Entladung', () => {
    const sim = on();
    press(sim, 'MANUAL', 500);
    press(sim, 'CHARGE', 1000);
    sim.tick(1100 + TIMING.chargeMs.value);
    sim.tick(1100 + TIMING.chargeMs.value + TIMING.readyHoldMs.value);
    expect(sim.device.s.defi.phase).toBe('idle');
    expect(sim.device.log.all().some((e) => e.type === 'defi.internalDischarge' && e.data?.reason === 'timeout')).toBe(true);
  });
  it('Laden-Taste außerhalb des manuellen Modus wählt zuerst den Modus', () => {
    const sim = on();
    press(sim, 'CHARGE', 500);
    expect(sim.device.s.mode).toBe('manual');
    expect(sim.device.s.defi.phase).toBe('idle');
  });
});

describe('Schrittmacher (GAN S. 86–91)', () => {
  it('Grundwerte DEMAND, 0 mA, 70/min', () => {
    const sim = on();
    press(sim, 'PACER', 500);
    expect(sim.device.s.pacer).toMatchObject({ mode: 'DEMAND', intensityMa: 0, rate: 70 });
  });
  it('Frequenz 30–150/min in 5er-Schritten', () => {
    const sim = on();
    press(sim, 'PACER', 500);
    press(sim, 'SK2', 600);
    sim.feed({ kind: 'rotate', delta: 100, t: 700, source: 'test' });
    expect(sim.device.s.pacer.rate).toBe(150);
    sim.feed({ kind: 'rotate', delta: -100, t: 800, source: 'test' });
    expect(sim.device.s.pacer.rate).toBe(30);
  });
  it('Intensität 0–10 mA, dann 5-mA-Schritte bis 150 mA', () => {
    expect(stepIntensity(0, 10)).toBe(10);
    expect(stepIntensity(10, 1)).toBe(15);
    expect(stepIntensity(0, 100)).toBe(150);
    expect(stepIntensity(15, -1)).toBe(10);
    expect(stepIntensity(3, -10)).toBe(0);
  });
  it('[Aus] fragt nach und setzt auf Grundwerte zurück', () => {
    const sim = on();
    press(sim, 'PACER', 500);
    press(sim, 'SK2', 600);
    sim.feed({ kind: 'rotate', delta: 2, t: 700, source: 'test' });
    press(sim, 'SK7', 800); // Aus
    expect(sim.device.view(850).dialogText).toBe('Schrittmacher ausschalten?');
    press(sim, 'SK1', 900); // Ja
    expect(sim.device.s.pacer).toMatchObject({ mode: 'DEMAND', intensityMa: 0, rate: 70 });
  });
});

describe('Menü und Bedienung', () => {
  it('Drehrad öffnet Hauptmenü, Ebene 2, Zurück und Home', () => {
    const sim = on();
    press(sim, 'ENC', 500);
    expect(sim.device.s.menu).toEqual({ level: 1, idx: 0 });
    sim.feed({ kind: 'rotate', delta: 12, t: 600, source: 'test' });
    expect(sim.device.view(600).menuItems[(sim.device.s.menu as { idx: number }).idx]).toBe('System');
    press(sim, 'ENC', 700);
    expect(sim.device.view(800).subItems[0]).toBe('Einstellungen');
    press(sim, 'BACK', 900);
    expect(sim.device.s.menu).toEqual({ level: 1, idx: 12 });
    press(sim, 'HOME', 1000);
    expect(sim.device.s.menu).toBeNull();
  });
  it('Monitor lang invertiert, Alarm lang unterdrückt, Ereignis protokolliert', () => {
    const sim = on();
    press(sim, 'MONITOR', 500, 3100);
    expect(sim.device.s.inverted).toBe(true);
    press(sim, 'ALARM', 4000, 3100);
    expect(sim.device.s.alarmSuppressed).toBe(true);
    press(sim, 'EVENT', 8000);
    expect(sim.device.view(8200).messageLine).toBe('Ereignis aufgezeichnet');
  });
  it('nicht implementierte Funktionen erzeugen einen [SIM]-Hinweis statt Fantasieverhalten', () => {
    const sim = on();
    press(sim, 'PRINT', 500);
    const v = sim.device.view(700);
    expect(v.messageIsSim).toBe(true);
    expect(v.messageLine).toMatch(/^\[SIM\]/);
  });
});
