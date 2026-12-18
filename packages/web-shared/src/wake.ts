/**
 * Bildschirm während der Übung nicht abdunkeln (Screen Wake Lock, iPadOS/Safari ab 16.4).
 *
 * Der Browser vergibt die Sperre nur in einem sicheren Kontext (https, localhost) und nach einer Benutzergeste;
 * er gibt sie beim Wechsel in den Hintergrund frei. Daher: bei jedem Antippen und beim Zurückkehren erneut
 * anfordern. Über http im LAN gibt es keine Sperre – dort hilft am iPad nur „Automatische Sperre: Nie“.
 */
interface Sentinel { release(): Promise<void>; addEventListener?(t: 'release', f: () => void): void }
interface WakeApi { request(t: 'screen'): Promise<Sentinel> }
type Doc = Pick<Document, 'addEventListener' | 'visibilityState'>;

/** Wach halten einrichten; liefert, ob eine Sperre gerade gehalten wird (für Tests und Anzeige) */
export function keepScreenAwake(doc: Doc = document, nav: { wakeLock?: WakeApi } = navigator as never): () => boolean {
  let held = false;
  let pending = false;
  const acquire = async () => {
    const wl = nav.wakeLock;
    if (!wl || held || pending || doc.visibilityState !== 'visible') return;
    pending = true;
    try {
      const lock = await wl.request('screen');
      held = true;
      lock.addEventListener?.('release', () => { held = false; });
    } catch { /* nicht erlaubt (Energiesparmodus, keine Geste, kein https) */ } finally { pending = false; }
  };
  doc.addEventListener('pointerdown', () => void acquire(), { passive: true });
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') { held = false; void acquire(); } });
  void acquire();
  return () => held;
}

/** Läuft die Seite so, dass der Bildschirm wach gehalten werden kann? (sonst Hinweis auf „Automatische Sperre: Nie“) */
export const wakeLockPossible = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator && (globalThis.isSecureContext ?? false);
