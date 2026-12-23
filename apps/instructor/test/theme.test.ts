import { describe, expect, it } from 'vitest';
import { resolveTheme, THEMES, themeChoice } from '../src/theme';

describe('Design des Instruktors', () => {
  it('Standard ist hell, auch bei unbekanntem Wert', () => {
    expect([null, undefined, '', 'blau', 'light'].map(themeChoice)).toEqual(['light', 'light', 'light', 'light', 'light']);
    expect(themeChoice('dark')).toBe('dark');
    expect(themeChoice('system')).toBe('system');
  });
  it('nur „System“ folgt dem System', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect([resolveTheme('system', true), resolveTheme('system', false)]).toEqual(['dark', 'light']);
  });
  it('Auswahl in der Reihenfolge der Taste: Hell, Dunkel, System', () => expect(THEMES.map((t) => t[1])).toEqual(['Hell', 'Dunkel', 'System']));
});
