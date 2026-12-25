// Phones and tablets: their graphics chip has a fraction of the power, but the finest screens. They get the same scene with less work per picture.
const touch = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false, pad = globalThis.navigator?.platform === 'MacIntel' && navigator.maxTouchPoints > 1; // an iPad with a keyboard calls itself a Mac with a mouse
export const LIGHT = touch || pad;
/** redraws of a display per second */
export const rate = (fps: number, light = LIGHT) => (light ? Math.max(Math.min(fps, 2), fps / 2) : fps);
