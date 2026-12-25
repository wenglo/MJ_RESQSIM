// Geometry helpers. One unit = 10 cm.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function roundRect(w: number, h: number, r: number, path: THREE.Path = new THREE.Shape()) {
  const x = w / 2, y = h / 2;
  path.moveTo(-x + r, -y); path.lineTo(x - r, -y); path.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x, y - r); path.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  path.lineTo(-x + r, y); path.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(-x, -y + r); path.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

/** Plate with rounded corners and bevelled edges, centred, facing +z. hole = [w, h, radius, x, y] */
export function slab(w: number, h: number, d: number, r: number, bevel = 0.03, holes: [number, number, number, number, number][] = []) {
  const s = roundRect(w - bevel * 2, h - bevel * 2, Math.max(0.001, r - bevel)) as THREE.Shape;
  for (const [hw, hh, hr, hx, hy] of holes) {
    const pts = roundRect(hw + bevel * 2, hh + bevel * 2, hr).getPoints(8).map((p) => new THREE.Vector2(p.x + hx, p.y + hy));
    s.holes.push(new THREE.Path(pts.reverse()));
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: bevel < 0.015 ? 1 : 4, curveSegments: r < 0.06 ? 4 : 14 });
  g.translate(0, 0, -(d - bevel * 2) / 2);
  return g;
}

/** Free outline [x, y, corner radius], extruded with a bevel; the front face lies at z = 0 */
export function poly(pts: [number, number, number][], d: number, bevel = 0.02, holes: [number, number, number][][] = [], curve = 10) {
  const trace = (p: [number, number, number][], path: THREE.Path) => {
    p.forEach(([x, y, r], i) => {
      const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length], la = Math.hypot(a[0] - x, a[1] - y), lb = Math.hypot(b[0] - x, b[1] - y), q = Math.min(r, la * 0.49, lb * 0.49);
      const sx = x + ((a[0] - x) / la) * q, sy = y + ((a[1] - y) / la) * q;
      if (i) path.lineTo(sx, sy); else path.moveTo(sx, sy);
      if (q > 0) path.quadraticCurveTo(x, y, x + ((b[0] - x) / lb) * q, y + ((b[1] - y) / lb) * q);
    });
    path.closePath(); return path;
  };
  const s = trace(pts, new THREE.Shape()) as THREE.Shape; for (const h of holes) s.holes.push(trace(h, new THREE.Path()));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: bevel < 0.015 ? 1 : 3, curveSegments: curve });
  g.translate(0, 0, bevel - d);
  return g;
}

export function mesh(g: THREE.BufferGeometry, m: THREE.Material, at?: THREE.Vector3, rot?: [number, number, number]) {
  const o = new THREE.Mesh(g, m);
  o.castShadow = o.receiveShadow = true;
  if (at) o.position.copy(at);
  if (rot) o.rotation.set(...rot);
  return o;
}
export const box = (w: number, h: number, d: number, r: number, m: THREE.Material, at?: THREE.Vector3, rot?: [number, number, number]) =>
  mesh(new RoundedBoxGeometry(w, h, d, r < 0.03 ? 1 : 3, Math.min(r, w / 2, h / 2, d / 2)), m, at, rot);
export const cyl = (r1: number, r2: number, h: number, m: THREE.Material, at?: THREE.Vector3, rot?: [number, number, number], seg = 48) =>
  mesh(new THREE.CylinderGeometry(r1, r2, h, seg), m, at, rot);
export const lathe = (pts: [number, number][], m: THREE.Material, at?: THREE.Vector3, rot?: [number, number, number]) =>
  mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 72), m, at, rot);
export const tube = (pts: THREE.Vector3[], r: number, m: THREE.Material) =>
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), Math.min(pts.length * 14, 320), r, 10), m);
export function group(...o: THREE.Object3D[]) { const g = new THREE.Group(); if (o.length) g.add(...o); return g; }
/** Joins the still meshes of a group that look the same: a few draw calls instead of hundreds */
export function fuse<T extends THREE.Object3D>(root: T): T {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), sets = new Map<string, THREE.Mesh[]>();
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || m === (root as unknown)) return;
    const q = m.material as THREE.MeshPhysicalMaterial;
    const key = [q.type, q.color.getHex(), q.emissive?.getHex(), q.emissiveIntensity, q.roughness, q.metalness, q.clearcoat, q.opacity, q.map?.id, q.bumpMap?.id, q.emissiveMap?.id, m.userData.air, m.castShadow].join();
    sets.set(key, [...(sets.get(key) ?? []), m]);
  });
  for (const list of sets.values()) {
    if (list.length < 2) continue;
    const parts = list.map((m) => {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      return g.applyMatrix4(inv.clone().multiply(m.matrixWorld));
    });
    const one = new THREE.Mesh(mergeGeometries(parts), list[0].material);
    one.castShadow = list[0].castShadow; one.receiveShadow = list[0].receiveShadow; one.userData = { ...list[0].userData };
    for (const m of list) m.removeFromParent();
    root.add(one);
  }
  return root;
}
/** Things made of light: no shadow, no contact shading, not clickable */
export function airy<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => { c.castShadow = c.receiveShadow = false; c.userData.air = true; });
  return o;
}
