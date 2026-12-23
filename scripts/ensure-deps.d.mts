// Types for scripts/ensure-deps.mjs (for the test in packages/web-shared)
export function workspaces(root?: string): { dir: string; name: string }[];
export function depsStamp(root?: string): string;
export function needsInstall(root?: string, stamp?: string): boolean;
export function writeStamp(root?: string, stamp?: string): void;
