export * from './input';
export * from './device';
export * from './events';
export * from './profile';
export * from './physio';
export * from './monitor';
export * from './alarms';
export * from './config';
export * from './journal';

import { Device } from './device';
import { InputEngine, RawInput } from './input';

/** Bündelt Input Engine und Device State Engine; die Zeit (ms) gibt der Aufrufer vor. */
export class Simulator {
  readonly input = new InputEngine();
  readonly device = new Device();

  feed(ev: RawInput) {
    for (const g of this.input.feed(ev)) this.device.handle(g);
  }
  tick(t: number) {
    for (const g of this.input.tick(t)) this.device.handle(g);
    this.device.tick(t);
  }
}
export * from './rekgAnalysis';
export * from './artifacts';
export * from './comms';
