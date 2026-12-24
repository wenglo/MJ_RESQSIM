// Procedural studio materials: no image files, no brands.
import * as THREE from 'three';

/** Small seeded generator, so that every load looks the same */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const grain = canvasTexture(256, 256, (g) => {
  const r = seeded(7), d = g.createImageData(256, 256);
  for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 110 + r() * 60; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
});
/** Layer lines of a 3D print */
const layers = canvasTexture(8, 512, (g) => {
  for (let y = 0; y < 512; y++) { const v = 120 + 70 * Math.abs(Math.sin((y / 512) * Math.PI * 32)); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, 8, 1); }
});
export const weave = canvasTexture(64, 64, (g) => {
  g.fillStyle = '#777'; g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#aaa' : '#555'; g.fillRect(x * 8 + 1, y * 8 + 1, 6, 6); }
});
const wood = canvasTexture(1024, 256, (g) => {
  const r = seeded(21);
  g.fillStyle = '#4a3120'; g.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 420; i++) {
    const y = r() * 256, a = 2 + r() * 7, p = r() * 6;
    g.strokeStyle = r() > 0.45 ? `rgba(24,13,7,${0.08 + r() * 0.25})` : `rgba(150,103,66,${0.05 + r() * 0.14})`;
    g.lineWidth = 0.5 + r() * 2;
    g.beginPath();
    for (let x = 0; x <= 1024; x += 32) g.lineTo(x, y + Math.sin((x / 1024) * Math.PI * 2 + p) * a);
    g.stroke();
  }
}, true);

type P = THREE.MeshPhysicalMaterialParameters;
const phys = (p: P) => () => new THREE.MeshPhysicalMaterial(p);

/** Each call returns a new material: every part fades on its own. */
export const mat = {
  shell: phys({ color: 0xa3a099, roughness: 0.62, bumpMap: layers, bumpScale: 0.35 }),
  offwhite: phys({ color: 0xb0b0ad, roughness: 0.52, bumpMap: layers, bumpScale: 0.3 }),
  bumper: phys({ color: 0x35373b, roughness: 0.72, bumpMap: layers, bumpScale: 0.3 }),
  gloss: phys({ color: 0x08090a, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 }),
  satin: phys({ color: 0x292b2e, roughness: 0.4, bumpMap: grain, bumpScale: 0.1 }),
  copper: phys({ color: 0xd29a72, metalness: 1, roughness: 0.3 }),
  hair: phys({ color: 0xb08a55, roughness: 0.6 }),
  cloth: (hex: number) => phys({ color: hex, roughness: 0.95, bumpMap: weave, bumpScale: 0.35, sheen: 0.3, sheenColor: hex, side: THREE.DoubleSide })(),
  graphite: phys({ color: 0x24262a, roughness: 0.5, bumpMap: grain, bumpScale: 0.25 }),
  black: phys({ color: 0x0c0d0f, roughness: 0.42, bumpMap: grain, bumpScale: 0.12 }),
  tarp: phys({ color: 0x141518, roughness: 0.42, bumpMap: weave, bumpScale: 0.12, clearcoat: 0.35, clearcoatRoughness: 0.45 }),
  reflex: phys({ color: 0xc4c7ca, roughness: 0.45, bumpMap: weave, bumpScale: 0.1 }),
  rubber: phys({ color: 0x101113, roughness: 0.88 }),
  white: phys({ color: 0xb4b3af, roughness: 0.38, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
  aluminium: phys({ color: 0xb4b7bb, metalness: 1, roughness: 0.34, bumpMap: grain, bumpScale: 0.12 }),
  darkMetal: phys({ color: 0x3a3d42, metalness: 1, roughness: 0.38 }),
  gold: phys({ color: 0xd8a94a, metalness: 1, roughness: 0.3 }),
  steel: phys({ color: 0xd2d5d9, metalness: 1, roughness: 0.2 }),
  pcb: phys({ color: 0x0f3a2a, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
  chip: phys({ color: 0x141518, roughness: 0.55 }),
  skin: phys({ color: 0xc29474, roughness: 0.56, bumpMap: grain, bumpScale: 0.12, sheen: 0.35, sheenRoughness: 0.5, sheenColor: 0xffc9ad, clearcoat: 0.12, clearcoatRoughness: 0.5 }),
  fabric: phys({ color: 0x23303f, roughness: 0.95, bumpMap: weave, bumpScale: 0.8, sheen: 0.4, sheenColor: 0x6d87a5 }),
  wood: phys({ color: 0xffffff, map: wood, roughness: 0.48, clearcoat: 0.3, clearcoatRoughness: 0.35 }),
  lens: phys({ color: 0x05060a, roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 420 }),
  glass: phys({ color: 0xcfe2f2, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.07, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 0.5, side: THREE.DoubleSide, depthWrite: false }),
  glassy: phys({ color: 0xdfe8ef, roughness: 0.12, transparent: true, opacity: 0.45, clearcoat: 1 }),
  color: (hex: number, roughness = 0.5) => phys({ color: hex, roughness })(),
  light: (hex: number, power = 1.6) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: hex, emissiveIntensity: power }),
  /** glossy display showing a canvas */
  screen: (map: THREE.Texture) => new THREE.MeshPhysicalMaterial({ color: 0x050607, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.95 }),
  /** light in the air: waves, cones, floating read-outs */
  air: (p: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, ...p }),
};
