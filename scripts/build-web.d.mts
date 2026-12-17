// Typen für scripts/build-web.mjs (für den Test in packages/web-shared)
export const INPUTS: string[];
export function webStamp(root?: string, inputs?: string[]): string;
export function needsBuild(outDir: string, stamp: string): boolean;
