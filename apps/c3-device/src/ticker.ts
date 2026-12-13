/**
 * Gleichmäßiger Takt, der auch in einem verdeckten Tab weiterläuft.
 *
 * Browser setzen requestAnimationFrame in Hintergrund-Tabs ganz aus und drosseln setInterval dort auf etwa
 * 1×/s (nach einigen Minuten noch stärker). Timer in einem Web Worker sind davon nicht betroffen: der Worker
 * meldet sich im gewünschten Abstand, die Arbeit läuft weiter im Hauptthread.
 * Ohne Worker-Unterstützung: normales setInterval.
 */
export function every(ms: number, fn: () => void): () => void {
  try {
    const src = `let t;onmessage=(e)=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = () => fn();
    w.postMessage(ms);
    return () => { w.postMessage(0); w.terminate(); };
  } catch {
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  }
}
