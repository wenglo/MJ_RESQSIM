// Studio: renderer, light, floor and post-processing.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LIGHT } from './light';

const BG = 0x36383c;

/** Contact shading that ignores everything made of light or glass */
class ContactPass extends GTAOPass {
  private hidden: THREE.Object3D[] = [];
  _overrideVisibility() {
    this.hidden = [];
    this.scene.traverse((o) => { if ((o.userData.air || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) && o.visible) { o.visible = false; this.hidden.push(o); } });
  }
  _restoreVisibility() { for (const o of this.hidden) o.visible = true; }
}

/** Soft boxes around the set, only seen in reflections */
function studioLight(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene(), panel = (w: number, h: number, power: number, hex: number, p: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(...p); m.lookAt(0, 0, 0); s.add(m);
  };
  s.background = new THREE.Color(0x0b0c0d);
  panel(9, 5, 9, 0xfff1df, [-7, 9, 6]);
  panel(3, 11, 7, 0xdfeaff, [12, 3, -3]);
  panel(3, 9, 5, 0xe6eeff, [-12, 3, -5]);
  panel(14, 1.4, 6, 0xffffff, [0, 11, -7]);
  panel(16, 3, 0.9, 0xfff4e6, [0, 2, 14]);
  const g = new THREE.PMREMGenerator(renderer), t = g.fromScene(s, 0.03).texture;
  g.dispose();
  return t;
}

export function createStage(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 38, 86);
  scene.environment = studioLight(renderer);
  scene.environmentIntensity = 0.85;

  const key = new THREE.SpotLight(0xffeedd, 2250, 0, 0.5, 0.7, 2);
  key.position.set(-13, 21, 15); key.target.position.set(0, 2.5, 0);
  key.castShadow = true; key.shadow.mapSize.setScalar(LIGHT ? 1024 : 2048); key.shadow.radius = 5; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03;
  key.shadow.camera.near = 8; key.shadow.camera.far = 52;
  key.shadow.autoUpdate = false;
  const rim = new THREE.SpotLight(0xe2eaf6, 1250, 0, 0.6, 0.8, 2); rim.position.set(15, 13, -15); rim.target.position.set(0, 3, 0);
  const rim2 = new THREE.SpotLight(0xffe6d0, 800, 0, 0.6, 0.9, 2); rim2.position.set(-17, 8, -11); rim2.target.position.set(0, 3, 0);
  // small lamp that goes along with the speaker: he stands at the edge of the light, now nearer and now farther away
  const follow = new THREE.SpotLight(0xffeedd, 0, 0, 0.42, 0.9, 2); scene.add(follow, follow.target);
  /** light of the big lamp at a place, in candela per square unit */
  const lit = (p: THREE.Vector3) => { const way = p.clone().sub(key.position), axis = key.target.position.clone().sub(key.position).normalize(), d = way.length(); return (key.intensity / (d * d)) * THREE.MathUtils.smoothstep(way.dot(axis) / d, Math.cos(key.angle), Math.cos(key.angle * (1 - key.penumbra))); };
  scene.add(key, key.target, rim, rim.target, rim2, rim2.target);

  const floor = new THREE.Mesh(new THREE.CircleGeometry(90, 96), new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.88, metalness: 0, envMapIntensity: 0.3 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(floor);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 200);
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const contact = new ContactPass(scene, camera, 4, 4);
  contact.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1.2, scale: 1.15, samples: 8 });
  contact.blendIntensity = 0.85;
  contact.enabled = !LIGHT; composer.addPass(contact); // draws the whole scene a second time
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.16, 0.5, 1.0);
  bloom.enabled = !LIGHT; composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let level = 0, slow = 0;
  const maxRatio = () => Math.min(window.devicePixelRatio || 1, (LIGHT ? [1.5, 1.25, 1, 0.75] : [2, 1.4, 1, 0.75])[level]);
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setPixelRatio(maxRatio()); renderer.setSize(w, h, false);
    composer.setPixelRatio(maxRatio()); composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  /** Weak graphics card: lower the resolution step by step, then drop the contact shading */
  function pace(dt: number) {
    slow = dt > 1 / 28 && dt < 0.5 ? slow + dt : Math.max(0, slow - dt * 0.6);
    if (slow > (LIGHT ? 0.9 : 1.6) && level < 3) { slow = 0; level++; contact.enabled = !LIGHT && level < 2; resize(); }
  }
  /** A photo of the set from any point of view, for the video tiles on the displays */
  function photo(from: THREE.Vector3, to: THREE.Vector3, w = 960, h = 540) {
    key.shadow.needsUpdate = true;
    const cam = new THREE.PerspectiveCamera(42, w / h, 0.3, 120); cam.position.copy(from); cam.lookAt(to);
    const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4 }), px = new Uint8Array(w * h * 4);
    const exposure = renderer.toneMappingExposure; renderer.toneMappingExposure = 0.62;
    const post = new EffectComposer(renderer, rt); post.renderToScreen = false; post.setPixelRatio(1); post.setSize(w, h);
    post.addPass(new RenderPass(scene, cam)); post.addPass(new OutputPass()); post.render(); renderer.toneMappingExposure = exposure;
    renderer.readRenderTargetPixels(post.readBuffer, 0, 0, w, h, px); renderer.setRenderTarget(null);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!, d = g.createImageData(w, h);
    for (let y = 0; y < h; y++) d.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    g.putImageData(d, 0, 0); post.dispose(); rt.dispose();
    return c;
  }
  return { follow, lit, /** on a phone every other picture is enough: the shadows are the scene drawn once more */
    shadows: (on: boolean, frame: number) => { key.shadow.needsUpdate ||= on && (!LIGHT || frame % 2 === 0); }, renderer, scene, camera, composer, resize, pace, photo, get level() { return level; } };
}
