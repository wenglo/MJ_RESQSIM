// Names in the picture: they must not cover each other.
const TALL = 36;
export interface Label { x: number; y: number; /** half its width */ half: number }
/** How far each label has to move up. The lowest stays, the next one above goes on top of it if they would touch. */
export function apart(labels: Label[], tall = TALL) {
  const lift = labels.map(() => 0), done: number[] = [];
  for (const i of labels.map((_, k) => k).sort((a, b) => labels[b].y - labels[a].y)) {
    const a = labels[i]; let y = a.y;
    for (const k of done.sort((p, q) => labels[q].y - lift[q] - labels[p].y + lift[p])) { const b = labels[k], by = b.y - lift[k]; if (Math.abs(a.x - b.x) < a.half + b.half + 4 && Math.abs(y - by) < tall) y = by - tall; }
    lift[i] = a.y - y; done.push(i);
  }
  return lift;
}
