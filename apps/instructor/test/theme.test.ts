import { describe, expect, it } from 'vitest';
import { resolveTheme, THEMES, themeChoice } from '../src/theme';

describe('Design des Instruktors', () => {
  it('Standard ist hell, auch bei unbekanntem Wert', () => {
    expect([null, undefined, '', 'blau', 'light'].map(themeChoice)).toEqual(['light', 'light', 'light', 'light', 'light']);
    expect(themeChoice('dark')).toBe('dark');
    expect(themeChoice('system')).toBe('system');
  });
  it('nur „Systemeinstellungen“ folgt dem System', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect([resolveTheme('system', true), resolveTheme('system', false)]).toEqual(['dark', 'light']);
  });
  it('Auswahl: Systemeinstellungen, Hell, Dunkel', () => expect(THEMES.map((t) => t[1])).toEqual(['Systemeinstellungen', 'Hell', 'Dunkel']));
});
