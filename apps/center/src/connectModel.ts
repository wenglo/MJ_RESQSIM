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

export type Role = 'monitor' | 'instructor' | 'audience' | 'observer' | 'center';

/** Views for everybody in the room: the link carries no session key, the QR code may be shown on the beamer */
export const isPublicRole = (r: Role): boolean => r === 'audience' || r === 'observer';

/** Rows for the card chosen in the plan (null: all); the audience card also offers the phones of the observers */
export const visibleRoles = (only: Role | null, all: readonly Role[]): Role[] =>
  all.filter((r) => only === null || r === only || (only === 'audience' && r === 'observer'));
