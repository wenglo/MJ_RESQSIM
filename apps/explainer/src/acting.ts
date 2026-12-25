// How Jakob and Markus move: mouth after the recording, gaze, blinking, breathing and gestures.
// Everything is computed in the figure's own space (1 = 10 cm, face towards +z, the wearer's left = +x); its bones rest without rotation.
import * as THREE from 'three';
import type { Track } from './narration';
import { V } from './shapes';

const { abs, sin, max, min, PI } = Math;
const clamp = (v: number, a = 0, b = 1) => min(b, max(a, v));

// ───────────── mouth ─────────────
export interface Mouth { open: number; wide: number; round: number; press: number }
const VOWELS: Record<string, [number, number, number]> = { a: [1, 0.1, 0], ä: [0.7, 0.5, 0], e: [0.55, 0.55, 0], i: [0.32, 0.8, 0], y: [0.3, 0.1, 0.7], o: [0.6, 0, 0.75], ö: [0.45, 0, 0.85], u: [0.3, 0, 1], ü: [0.24, 0, 1] };
const LIPS = new Set('mbp'), TEETH = new Set('fvw'), LETTERS = /[a-zäöüß]/;
/** Sounds of a word with their share of its length: [weight, open, wide, round, press] */
export function sounds(word: string): [number, number, number, number, number][] {
  const w = word.toLowerCase().replace(/eu|äu/g, 'oi').replace(/ei/g, 'ai').replace(/ie/g, 'i').replace(/(.)\1/g, '$1').split('').filter((c) => LETTERS.test(c));
  const out = w.map((c, i): [number, number, number, number, number] => {
    const v = VOWELS[c]; if (v) return [1.7, ...v, 0];
    if (LIPS.has(c)) return [1, 0, 0, 0, 1];
    if (TEETH.has(c)) return [0.9, 0.12, 0.1, 0, 0.45];
    const next = VOWELS[w[i + 1]] ?? [0.3, 0.2, 0]; // the lips are already on their way to the next vowel
    return [0.7, 0.16 + next[0] * 0.15, 0.15 + next[1] * 0.4, next[2] * 0.6 + (c === 's' || c === 'z' ? -0.1 : 0), 0];
  });
  return out.length ? out : [[1, 0.3, 0.2, 0, 0]];
}
const SILENT: Mouth = { open: 0, wide: 0, round: 0, press: 0 };
/** loudness 0 … 1 at t, between the 40 ms steps of the recording */
export function loudAt(tr: Track, t: number) { const x = t / 0.04, i = Math.floor(x), at = (k: number) => Number(tr.loud[k] ?? 0) / 9; return x < 0 ? 0 : at(i) + (at(i + 1) - at(i)) * (x - i); }
export function mouthAt(tr: Track, t: number): Mouth {
  const s = tr.sentences.find((q) => t >= q.start && t <= q.end), w = s?.words.find(([, a, b]) => t >= a && t <= b); if (!w) return SILENT;
  const list = sounds(w[0]), total = list.reduce((a, q) => a + q[0], 0); let u = ((t - w[1]) / max(0.01, w[2] - w[1])) * total, k = 0;
  while (k < list.length - 1 && u > list[k][0]) u -= list[k++][0];
  const [, open, wide, round, press] = list[k], loud = min(1, loudAt(tr, t) * 1.35);
  return { open: open * loud, wide: wide * (0.35 + 0.65 * loud), round: max(0, round) * (0.35 + 0.65 * loud), press };
}

// ───────────── arms ─────────────
/** hand relative to the shoulder in arm lengths, way of the fingers, way of the palm; x counts away from the body. curl = bend of index and other fingers */
export interface Hand { at: THREE.Vector3; fingers: THREE.Vector3; palm: THREE.Vector3; curl: number; index: number }
const hand = (at: [number, number, number], fingers: [number, number, number], palm: [number, number, number], curl: number, index = curl): Hand => ({ at: V(...at), fingers: V(...fingers).normalize(), palm: V(...palm).normalize(), curl, index });
export const HANDS = {
  rest: hand([0.15, -0.95, 0.13], [-0.02, -1, 0.16], [-1, 0, -0.12], 0.26, 0.16),
  talk: hand([0.02, -0.53, 0.54], [-0.42, 0.18, 0.9], [-0.62, 0.62, -0.1], 0.3, 0.2),
  open: hand([0.24, -0.50, 0.56], [0.12, 0.12, 1], [-0.25, 0.95, 0.05], 0.2, 0.14),
  hold: hand([-0.10, -0.60, 0.44], [-0.8, 0.1, 0.6], [-0.35, 0.3, -0.8], 0.42, 0.36),
  show: hand([0.62, -0.20, 0.52], [0.78, 0.22, 0.5], [0.1, 0.72, 0.6], 0.16, 0.06),
} satisfies Record<string, Hand>;
const frame = (d: THREE.Vector3, n: THREE.Vector3) => { const z = V().crossVectors(d, n).normalize(); return new THREE.Matrix4().makeBasis(d, V().crossVectors(z, d).normalize(), z); };
const turnOf = (d0: THREE.Vector3, n0: THREE.Vector3, d1: THREE.Vector3, n1: THREE.Vector3) => new THREE.Quaternion().setFromRotationMatrix(frame(d1, n1).multiply(frame(d0, n0).transpose()));
/** Elbow for a shoulder, a hand and two lengths; the elbow points towards pole */
export function elbow(s: THREE.Vector3, h: THREE.Vector3, a: number, b: number, pole: THREE.Vector3) {
  const d = V().subVectors(h, s), l = clamp(d.length(), abs(a - b) + 0.05, (a + b) * 0.992); d.normalize();
  const side = V().copy(pole).addScaledVector(d, -pole.dot(d)).normalize(), c = clamp((a * a + l * l - b * b) / (2 * a * l), -1, 1);
  return { elbow: V().copy(s).addScaledVector(d, a * c).addScaledVector(side, a * Math.sqrt(1 - c * c)), hand: V().copy(s).addScaledVector(d, l), normal: V().crossVectors(side, d).normalize() };
}

export type Face = 'open' | 'wide' | 'round' | 'press' | 'part' | 'smile' | 'blink' | 'brows' | 'squint';
/** What a figure is doing right now; points are in world space */
export interface Act {
  /** seconds, for breathing and blinking */ time: number; dt: number;
  /** the recording, if this figure is speaking */ voice: { track: Track; t: number; playing: boolean; sentence: number; since: number; scene: number } | null;
  look: THREE.Vector3; part: THREE.Vector3 | null; calm: boolean;
}
type Rig = { by: Record<string, THREE.Bone>; rest: Record<string, THREE.Vector3>; fig: THREE.Object3D; eyes: THREE.Object3D[]; face: Record<Face, number>; smile: number; seed: number; blinkRest: number };

export function createActor({ by, rest, fig, eyes, face, smile, seed, blinkRest }: Rig) {
  const arms = ([['L', 1], ['R', -1]] as const).map(([s, q]) => {
    const S = rest[`up${s}`], E = rest[`fore${s}`], H = rest[`hand${s}`], d1 = V().subVectors(E, S), d2 = V().subVectors(H, E), a = d1.length(), b = d2.length(), n = V().crossVectors(d1, d2).normalize();
    const mid = V().subVectors(rest[`f31${s}`], H).normalize(), palm = V().crossVectors(V().subVectors(rest[`f21${s}`], H), V().subVectors(rest[`f51${s}`], H)).multiplyScalar(q).normalize(); // index, little finger
    // out of the palm: the thumb side is known, the sign follows from the way the resting fingers bend
    const bend = V().subVectors(rest[`f33${s}`], rest[`f32${s}`]).normalize().sub(V().subVectors(rest[`f32${s}`], rest[`f31${s}`]).normalize()); if (bend.dot(palm) < 0) palm.negate();
    const fingers = [1, 2, 3, 4, 5].map((i) => {
      const d = V().subVectors(rest[`f${i}2${s}`], rest[`f${i}1${s}`]).normalize(), flat = V().copy(d).addScaledVector(palm, -d.dot(palm)).normalize(), m = V().copy(mid).addScaledVector(palm, -mid.dot(palm)).normalize();
      const into = i === 1 ? V().subVectors(rest[`f13${s}`], rest[`f12${s}`]).normalize().sub(d) : palm; // the thumb bends in its own plane
      return { i, joints: [1, 2, 3].map((k) => by[`f${i}${k}${s}`]), axis: V().crossVectors(d, into).normalize(), close: new THREE.Quaternion().setFromUnitVectors(flat, m) };
    });
    return { s, q, a, b, d1: d1.normalize(), d2: d2.normalize(), n, mid, palm, fingers, now: { at: HANDS.rest.at.clone(), fingers: HANDS.rest.fingers.clone(), palm: HANDS.rest.palm.clone(), curl: HANDS.rest.curl, index: HANDS.rest.index }, v: V() };
  });
  const gaze = { yaw: 0, pitch: 0, ey: 0, ep: 0 }, tmp = V(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), want: Hand = { at: V(), fingers: V(), palm: V(), curl: 0, index: 0 };
  let blinkAt = 1.5 + seed * 0.3, beat = 0, rnd = seed * 7919 + 1, begun = false;
  const next = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  /** places one arm so that hand, fingers and palm go where `now` says */
  function place(arm: (typeof arms)[number]) {
    const { s, q, a, b, now } = arm, up = by[`up${s}`], L = a + b;
    up.parent!.updateWorldMatrix(true, false); const inv = q1.copy(fig.getWorldQuaternion(q3)).invert(), parent = q2.copy(up.parent!.getWorldQuaternion(new THREE.Quaternion())).premultiply(inv).clone();
    const S = fig.worldToLocal(up.parent!.localToWorld(tmp.copy(up.position))).clone(), chest = by.chest.getWorldQuaternion(new THREE.Quaternion()).premultiply(inv);
    const flip = (v: THREE.Vector3) => V(v.x * q, v.y, v.z).applyQuaternion(chest), H = flip(now.at).multiplyScalar(L).add(S), r = elbow(S, H, a, b, V(q * 0.62, -0.75, -0.42));
    const upQ = turnOf(arm.d1, arm.n, V().subVectors(r.elbow, S).normalize(), r.normal), foreQ = turnOf(arm.d2, arm.n, V().subVectors(r.hand, r.elbow).normalize(), r.normal), handQ = turnOf(arm.mid, arm.palm, flip(now.fingers).normalize(), flip(now.palm).normalize());
    up.quaternion.copy(parent.invert().multiply(upQ)); by[`fore${s}`].quaternion.copy(upQ.clone().invert().multiply(foreQ));
    // the lower half of the forearm shares the turning of the wrist
    const rel = foreQ.clone().invert().multiply(handQ), p = rel.x * arm.d2.x + rel.y * arm.d2.y + rel.z * arm.d2.z, twist = new THREE.Quaternion(arm.d2.x * p, arm.d2.y * p, arm.d2.z * p, rel.w).normalize(); if (twist.w < 0) twist.set(-twist.x, -twist.y, -twist.z, -twist.w);
    const half = new THREE.Quaternion().slerp(twist, 0.62); by[`twist${s}`].quaternion.copy(half); by[`hand${s}`].quaternion.copy(half.invert().multiply(rel));
    for (const f of arm.fingers) {
      const c = f.i === 1 ? 0.04 + now.curl * 0.35 : f.i === 2 ? now.index : now.curl * (1 + (f.i - 3) * 0.2);
      f.joints.forEach((o, k) => { o.quaternion.setFromAxisAngle(f.axis, c * [0.6, 1.0, 0.65][k]); if (!k) o.quaternion.premultiply(q3.identity().slerp(f.close, f.i === 1 ? 0.35 + now.curl * 0.4 : min(1, 0.72 + now.curl * 0.6))); });
    }
  }
  function towards(arm: (typeof arms)[number], h: Hand, k: number) {
    const { now } = arm; now.at.lerp(h.at, k); now.fingers.lerp(h.fingers, k).normalize(); now.palm.lerp(h.palm, k).normalize(); now.curl += (h.curl - now.curl) * k; now.index += (h.index - now.index) * k;
  }
  return {
    arms,
    update(act: Act) {
      const { time: t, dt, voice, calm } = act, speaking = !!voice?.playing, soft = (v: number) => (begun ? 1 - Math.exp(-dt * v) : 1);
      // mouth
      const m = speaking ? mouthAt(voice!.track, voice!.t + 0.03) : SILENT, loud = speaking ? loudAt(voice!.track, voice!.t) : 0, km = soft(speaking ? 24 : 12);
      face.open += ((speaking ? m.open * 0.62 : -0.05) - face.open) * km; face.wide += (m.wide * 0.55 - face.wide) * km; face.round += (m.round * 0.75 - face.round) * km; face.press += ((speaking ? m.press * 0.55 : 0.3) - face.press) * km;
      face.part += ((speaking ? 0.16 : 0) - face.part) * km; face.smile += (smile * (speaking ? 0.6 : 1) - face.smile) * soft(4);
      beat += (loud - beat) * soft(7); face.brows += ((speaking ? clamp((beat - 0.42) * 0.9) * (voice!.sentence % 2 ? 0.7 : 0.35) : 0) - face.brows) * soft(5);
      // lids
      if (t > blinkAt + 0.2) blinkAt = t + 1.8 + next() * 3.4; const u = (t - blinkAt) / 0.17;
      const shut = !calm && u > 0 && u < 1 ? sin(u * PI) : 0;
      // trunk: breathing and a slight sway
      const br = calm ? 0 : sin(t * 1.45 + seed), sway = calm ? 0 : sin(t * 0.52 + seed * 2);
      by.spine.rotation.set(br * 0.004, sway * 0.02, sway * 0.006); by.chest.rotation.set(-0.012 * br + beat * 0.012, sway * 0.018, -sway * 0.006); by.clavL.rotation.z = 0.012 * br; by.clavR.rotation.z = -0.012 * br;
      // gaze: first at the part, then at the viewer; the eyes lead, the head follows
      const atPart = !!voice && !!act.part && speaking && (voice.since < 2.3 || (voice.sentence % 2 === 1 && voice.since > 5 && voice.since < 6.6));
      by.chest.updateWorldMatrix(true, false); const goal = by.chest.worldToLocal(tmp.copy(atPart ? act.part! : act.look)).add(rest.chest).sub(rest.head); goal.y -= 0.35;
      const yaw = clamp(Math.atan2(goal.x, goal.z), -1.15, 1.15), pitch = clamp(-Math.atan2(goal.y, Math.hypot(goal.x, goal.z)), -0.5, 0.55), kh = soft(4.2), ke = soft(17);
      gaze.yaw += (yaw * 0.8 - gaze.yaw) * kh; gaze.pitch += (pitch * 0.75 - gaze.pitch) * kh; gaze.ey += (clamp(yaw - gaze.yaw, -0.5, 0.5) - gaze.ey) * ke; gaze.ep += (clamp(pitch - gaze.pitch, -0.35, 0.35) - gaze.ep) * ke;
      const nod = speaking && !calm ? (beat - 0.4) * 0.05 : 0, tilt = calm ? 0 : sin(t * 0.83 + seed) * 0.018 + (speaking ? sin(t * 1.7) * 0.014 : 0);
      by.neck.rotation.set(gaze.pitch * 0.4, gaze.yaw * 0.42, 0); by.head.rotation.set(gaze.pitch * 0.6 + nod, gaze.yaw * 0.58, tilt);
      for (const e of eyes) e.rotation.set(gaze.ep, gaze.ey, 0);
      face.blink = max(shut, blinkRest + clamp(gaze.ep) * 0.6); face.squint = 0.1;
      // hands
      for (const arm of arms) {
        const near = arm.s === 'L'; // the part always stands at the figure's left
        let h: Hand = HANDS.rest;
        if (voice && speaking) {
          const n = voice.sentence;
          if (near) h = act.part && voice.since < 3.1 ? HANDS.show : n % 3 === 2 ? HANDS.open : HANDS.talk;
          else h = n % 3 === 0 ? HANDS.hold : n % 3 === 1 ? HANDS.rest : HANDS.open;
        }
        want.at.copy(h.at); want.fingers.copy(h.fingers); want.palm.copy(h.palm); want.curl = h.curl; want.index = h.index;
        if (h === HANDS.show && act.part) { // towards the part, whatever its height
          const d = by.chest.worldToLocal(tmp.copy(act.part)).add(rest.chest).sub(rest.upL).normalize(); want.at.set(0.18 + 0.18 * clamp(d.x), clamp(d.y * 0.6 - 0.12, -0.46, 0.12), 0.42 + 0.16 * clamp(d.z)); want.fingers.set(0.85, clamp(d.y, -0.4, 0.4) + 0.1, 0.45 * max(0.3, d.z)).normalize();
        }
        if (h !== HANDS.rest && !calm) { const side = near ? 0 : 1.9; want.at.y += (beat - 0.45) * 0.10 + sin(t * 2.3 + side) * 0.012; want.at.x += sin(t * 1.3 + side) * 0.02; want.at.z += beat * 0.03; }
        else if (!calm) want.at.z += sway * 0.012;
        towards(arm, want, calm && begun ? soft(6) : soft(h === HANDS.rest ? 3.4 : 5.2)); place(arm);
      }
      begun = true;
    },
  };
}
