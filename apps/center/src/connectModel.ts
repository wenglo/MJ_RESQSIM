/**
 * Center · links to the views. Pure functions, tested.
 */

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i;

/**
 * Link for opening a view on this computer. QR code and copied links use the network address (for the other devices),
 * but the laptop itself opens its views via localhost: only there (or via https) do browsers give a page the
 * microphone, which the announcement button in the instructor needs.
 */
export function openHere(shared: string, lanBase: string, here: { origin: string; hostname: string }): string {
  if (!shared || !lanBase || !LOOPBACK.test(here.hostname) || !shared.startsWith(`${lanBase}/`)) return shared;
  return here.origin + shared.slice(lanBase.length);
}
