// Bilder als URL importieren (Vite; im Einzeldatei-Build als data:-URL eingebettet)
declare module '*.webp' {
  const src: string;
  export default src;
}
declare module '*.png' {
  const src: string;
  export default src;
}
