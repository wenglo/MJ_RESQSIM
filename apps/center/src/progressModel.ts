/**
 * Center · progress of a network search (cameras, network mics). The hub answers only once at the end, so the bar
 * cannot show real steps: it fills up to the usual duration and then only creeps on – it never shows "done" while the
 * search is still running. Next to it the elapsed seconds, so the user sees that something is happening.
 */

/** Share of the bar (0 … 0.98) after `elapsedMs` for a search that usually takes `expectedMs`. */
export function searchFraction(elapsedMs: number, expectedMs: number): number {
  if (!(elapsedMs > 0) || !(expectedMs > 0)) return 0;
  const x = elapsedMs / expectedMs;
  if (x <= 1) return 0.9 * x;                              // linear up to 90 % at the usual duration
  return 0.98 - 0.08 * Math.exp(-(x - 1) * 2);             // then towards 98 %, never full
}

/** Text next to the bar, e.g. "7 s · meist ~13 s" (UI text in German) */
export function searchLabel(elapsedMs: number, usual: string): string {
  return `${Math.floor(Math.max(0, elapsedMs) / 1000)} s · ${usual}`;
}
