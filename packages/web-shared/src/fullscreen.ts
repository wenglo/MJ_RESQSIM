/**
 * Vollbild am Tablet (iPadOS/Safari ab 16.4, Android/Chrome): blendet Browserleisten und Statusleiste aus.
 *
 * Der Browser erlaubt das Vollbild nur aus einer Benutzergeste. Eine Geste ist nach HTML-Spezifikation bei
 * Berührung erst das Loslassen (touchend/pointerup), nicht pointerdown. Daher: beim Loslassen anfordern, solange
 * kein Vollbild besteht – auch nach dem Verlassen (Wischen, ✕) beim nächsten Antippen wieder.
 */
interface FsElement { requestFullscreen?(): Promise<void>; webkitRequestFullscreen?(): void }
type Doc = Pick<Document, 'addEventListener'> & {
  documentElement: FsElement;
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
};

/** Vollbild beim Antippen einrichten; liefert, ob die Plattform Vollbild überhaupt anbietet */
export function fullscreenOnTouch(doc: Doc = document as never): boolean {
  const el = doc.documentElement;
  if (!el.requestFullscreen && !el.webkitRequestFullscreen) return false;
  const enter = () => {
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
    try {
      if (el.requestFullscreen) void el.requestFullscreen().catch(() => { /* abgelehnt: bleibt Fenster */ });
      else el.webkitRequestFullscreen?.();
    } catch { /* ältere Engines werfen synchron */ }
  };
  doc.addEventListener('touchend', enter, { passive: true });
  doc.addEventListener('pointerup', enter, { passive: true });
  return true;
}
