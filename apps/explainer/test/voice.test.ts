import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import script from '../src/script.json';
import { sentenceAt, wordsBegun, type Track } from '../src/narration';

const dir = join(import.meta.dirname, '../voice');
const load = (id: string) => JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8')) as Track;

describe.each(script)('voice-over of $id', ({ id, text }) => {
  const t = load(id);
  it('was recorded from exactly this text (after a change: tools/make-voice.py)', () => {
    expect(existsSync(join(dir, `${id}.mp3`))).toBe(true);
    expect(t.hash).toBe(createHash('sha256').update(text.join('\n')).digest('hex'));
    expect(t.sentences.map((s) => s.words.map((w) => w[0]).join(' '))).toEqual(text);
  });
  it('was understood word for word by the recogniser', () => expect(t.match).toBeGreaterThan(0.97));
  it('has word times that only move forward and end within the file', () => {
    let last = 0;
    for (const s of t.sentences) for (const [w, a, b] of s.words) { expect(a, w).toBeGreaterThanOrEqual(last); expect(b, w).toBeGreaterThan(a); last = b; }
    expect(last).toBeLessThan(t.duration);
    expect(Math.abs(t.duration - (statSync(join(dir, `${id}.mp3`)).size * 8) / 80_000)).toBeLessThan(0.3);
  });
  it('highlights the word that is being spoken', () => {
    let n = 0;
    t.sentences.forEach((s, i) => { for (const w of s.words) { n++; const mid = (w[1] + w[2]) / 2; expect(wordsBegun(t.sentences, mid)).toBe(n); expect(sentenceAt(t.sentences, mid)).toBe(i); } });
  });
});
