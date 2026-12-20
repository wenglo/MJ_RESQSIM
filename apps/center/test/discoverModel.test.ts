// Zentrale · Kamera hinzufügen · „Im Netz suchen“: Treffer mit automatischer Anmeldung beschreiben und sortieren
import { describe, expect, it } from 'vitest';
import { DiscoverHit, hitStatus, hitTitle, sortHits, suggestName } from '../src/discoverModel';

const hit = (over: Partial<DiscoverHit> = {}): DiscoverHit =>
  ({ host: '192.168.0.50', port: 8000, name: 'IPCAM', hardware: 'C1', known: false, ...over });

describe('Suchtreffer', () => {
  it('Titel: Hersteller und Modell aus der Anmeldung, sonst Name aus der Suche', () => {
    expect(hitTitle(hit({ manufacturer: 'Happytimesoft', model: 'IPCamera' }))).toBe('Happytimesoft IPCamera');
    expect(hitTitle(hit())).toBe('IPCAM C1');
    expect(hitTitle(hit({ name: '', hardware: '' }))).toBe('IP-Kamera');
  });

  it('Zustand: bereit mit Herkunft der Zugangsdaten, Passwort nie', () => {
    const ok = hit({ login: 'ok', user: 'admin', source: 'werk', record: '2304×1296' });
    expect(hitStatus(ok)).toBe('192.168.0.50:8000 · 2304×1296 · Anmeldung „admin“ (Werkseinstellung)');
    expect(hitStatus({ ...ok, source: 'bekannt' })).toContain('schon in RESQSIM verwendet');
    expect(hitStatus(hit({ login: 'login' }))).toContain('Zugangsdaten unbekannt');
    expect(hitStatus(hit({ login: 'error' }))).toContain('Port prüfen');
    // Kamera nimmt die ONVIF-Anmeldung an, sperrt aber den Stream (RTSP 403), bis ONVIF in der App eingeschaltet ist
    expect(hitStatus(hit({ login: 'stream', user: 'admin' }))).toContain('in der Kamera-App ONVIF einschalten');
    expect(hitStatus(hit({ known: true, login: 'ok', user: 'admin' }))).toBe('192.168.0.50:8000 · schon eingerichtet');
  });

  it('Reihenfolge: bereit, Zugangsdaten unbekannt, Fehler, schon eingerichtet', () => {
    const list = [hit({ host: 'k', known: true }), hit({ host: 'e', login: 'error' }), hit({ host: 'l', login: 'login' }), hit({ host: 'o', login: 'ok' })];
    expect(sortHits(list).map((d) => d.host)).toEqual(['o', 'l', 'e', 'k']);
    expect(sortHits([hit({ host: 'e', login: 'error' }), hit({ host: 's', login: 'stream' })]).map((d) => d.host)).toEqual(['s', 'e']);
  });

  it('Namensvorschlag: gleiche Modelle werden durchnummeriert', () => {
    const d = hit({ model: 'IPCamera', manufacturer: '' });
    expect(suggestName(d, [])).toBe('IPCamera');
    expect(suggestName(d, ['IPCamera', 'IPCamera 2'])).toBe('IPCamera 3');
  });
});
