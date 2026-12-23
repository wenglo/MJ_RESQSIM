/**
 * Vollbild und Zoom-Sperre am Tablet (iPadOS/Safari ab 16.4, Android/Chrome).
 *
 * Vollbild: Der Browser erlaubt es nur aus einer Benutzergeste. Eine Geste ist nach HTML-Spezifikation bei Berührung
 * erst das Loslassen (touchend/pointerup), nicht pointerdown. Daher: beim Loslassen anfordern, solange kein Vollbild
 * besteht – auch nach dem Verlassen (Wischen, ✕) beim nächsten Antippen wieder. Solange Vollbild besteht, trägt
 * <body> das Attribut data-fs: Safari blendet dann oben links sein ✕ und oben die Statusleiste blass ein; die Seiten
 * halten diese Stellen per CSS frei (body[data-fs]).
 * Only finger and pen: a mouse click on a laptop does not switch to fullscreen (the page would lay out anew under the
 * cursor, and a desktop has no Safari ✕ to keep clear).
 */
interface FsElement { requestFullscreen?(): Promise<void>; webkitRequestFullscreen?(): void }
type Doc = Pick<Document, 'addEventListener'> & {
  documentElement: FsElement;
  body: { toggleAttribute(n: string, on: boolean): void };
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
};

/** Vollbild beim Antippen einrichten; liefert, ob die Plattform Vollbild überhaupt anbietet */
export function fullscreenOnTouch(doc: Doc = document as never): boolean {
  const el = doc.documentElement;
  if (!el.requestFullscreen && !el.webkitRequestFullscreen) return false;
  const isFs = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
  const enter = () => {
    if (isFs()) return;
    try {
      if (el.requestFullscreen) void el.requestFullscreen().catch(() => { /* abgelehnt: bleibt Fenster */ });
      else el.webkitRequestFullscreen?.();
    } catch { /* ältere Engines werfen synchron */ }
  };
  const mark = () => doc.body.toggleAttribute('data-fs', isFs());
  doc.addEventListener('touchend', enter, { passive: true });
  doc.addEventListener('pointerup', (e: Event) => { if ((e as PointerEvent).pointerType !== 'mouse') enter(); }, { passive: true });
  doc.addEventListener('fullscreenchange', mark);
  doc.addEventListener('webkitfullscreenchange', mark);
  return true;
}

/**
 * Zoomen unterbinden: iPadOS ignoriert user-scalable=no im Viewport. Pinch-Gesten (gesture*-Ereignisse von WebKit
 * und Bewegungen mit zwei Fingern) werden abgefangen; Doppeltipp-Zoom verhindert touch-action im CSS.
 */
export function blockZoom(doc: Pick<Document, 'addEventListener'> = document) {
  const stop = (e: Event) => e.preventDefault();
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) doc.addEventListener(ev, stop, { passive: false });
  doc.addEventListener('touchmove', (e) => { if ((e as TouchEvent).touches.length > 1) e.preventDefault(); }, { passive: false });
}
