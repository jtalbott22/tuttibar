import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

// World units are centimeters. Part files are millimeters in the "mount frame":
// +X along the handlebar, +Y up, +Z forward, arm underside at Y = 0.
const MM = 0.1;
const TOP = 24; // mm, the flat face that sits on the print bed
const FULL = 33; // mm, anything past the tallest part
const { clamp, smoothstep, lerp, damp } = THREE.MathUtils;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* ---------- printed plastic: layer lines, print-height cut, infill on the cut face ---------- */
function plastic(color, printable) {
  const uniforms = {
    uPrint: { value: FULL }, uCam: { value: V(0, 0, 0) }, uHot: { value: 0 },
  };
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: 0.52, metalness: 0.0, side: printable ? THREE.DoubleSide : THREE.FrontSide,
  });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMm; varying vec3 vUpV;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMm = position; vUpV = normalMatrix * vec3(0.,1.,0.);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vMm; varying vec3 vUpV;
        uniform float uPrint, uHot; uniform vec3 uCam;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float hMm = ${TOP.toFixed(1)} - vMm.y;
        ${printable ? 'if (hMm > uPrint) discard;' : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float ph = vMm.y * 6.2832 / 0.8;
          float fade = 1. - smoothstep(.6, 2.4, fwidth(ph));
          normal = normalize(normal + normalize(vUpV) * cos(ph) * .17 * fade); }`)
      .replace('#include <opaque_fragment>', `
        ${printable ? `
        if (uPrint < ${(FULL - 0.5).toFixed(1)}) {
          if (!gl_FrontFacing) {
            float t = (${TOP.toFixed(1)} - uPrint - uCam.y) / (vMm.y - uCam.y);
            vec3 p = uCam + (vMm - uCam) * t;
            vec2 g = abs(fract(vec2(p.x + p.z, p.x - p.z) / 9.) - .5);
            float line = 1. - smoothstep(.05, .1, min(g.x, g.y));
            outgoingLight = mix(diffuseColor.rgb * .16, diffuseColor.rgb * .85, line);
          }
          float hot = (1. - smoothstep(0., 1.1, uPrint - hMm)) * uHot;
          outgoingLight += vec3(1., .42, .08) * hot * .9;
        }` : ''}
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'plastic' + printable;
  mat.userData.u = uniforms;
  return mat;
}

/* ---------- geometry helpers ---------- */
const mesh = (g, m, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o;
};
const cyl = (r, h, m, axis = 'y', r2 = r, seg = 48) => {
  const o = mesh(new THREE.CylinderGeometry(r2, r, h, seg), m);
  if (axis === 'x') o.rotation.z = -Math.PI / 2; if (axis === 'z') o.rotation.x = Math.PI / 2;
  return o;
};
/** A flat strap: closed loop of [z,y] points, extruded along x. */
function ribbon(loop, width, thick) {
  const n = loop.length, pos = [], idx = [];
  const nrm = loop.map((p, i) => {
    const a = loop[(i + n - 1) % n], b = loop[(i + 1) % n], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / d, -(b[0] - a[0]) / d];
  });
  loop.forEach(([z, y], i) => {
    const [nz, ny] = nrm[i];
    for (const [w, t] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) pos.push(w * width / 2, y + ny * thick * t, z + nz * thick * t);
  });
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
    const a = i * 4 + k, b = i * 4 + (k + 1) % 4, c = ((i + 1) % n) * 4 + k, d = ((i + 1) % n) * 4 + (k + 1) % 4;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return toCreasedNormals(g, 0.6);
}
/** Taut loop around two circles stacked in Y. */
function loopAround(y1, r1, y2, r2, seg = 28) {
  const d = y1 - y2, a = Math.asin(clamp((r1 - r2) / d, -1, 1)), out = [];
  for (let i = 0; i <= seg; i++) { const t = lerp(-a, Math.PI + a, i / seg); out.push([Math.cos(t) * r1, y1 + Math.sin(t) * r1]); }
  for (let i = 0; i <= seg; i++) { const t = lerp(Math.PI + a, 2 * Math.PI - a, i / seg); out.push([Math.cos(t) * r2, y2 + Math.sin(t) * r2]); }
  return out;
}

/* ---------- the scene ---------- */
export async function createStage(canvas, labels, { reduced }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 1, 400);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  const key = new THREE.DirectionalLight(0xfff3dc, 2.3);
  key.position.set(-16, 34, 18); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.05; key.shadow.radius = 5;
  Object.assign(key.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 90 });
  const rim = new THREE.DirectionalLight(0xbfd4ff, 1.1); rim.position.set(20, 12, -24);
  scene.add(key, rim);

  const world = new THREE.Group(); scene.add(world);
  const rig = new THREE.Group(); world.add(rig);

  /* materials */
  const body = plastic(0xd42a2a, true), tpu = plastic(0x17181a, false); tpu.roughness = 0.7;
  const M = {
    alu: new THREE.MeshStandardMaterial({ color: 0xc3c6ca, metalness: 0.9, roughness: 0.34 }),
    black: new THREE.MeshStandardMaterial({ color: 0x141517, metalness: 0.1, roughness: 0.55 }),
    tape: new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: 0.92 }),
    tie: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.38 }),
    fabric: new THREE.MeshStandardMaterial({ color: 0x3b4146, roughness: 0.95 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x25292c, roughness: 0.7 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc8963e, metalness: 1, roughness: 0.3 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe8eaec, metalness: 1, roughness: 0.12 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xfff6df, toneMapped: false }),
  };

  /* part files */
  const loader = new GLTFLoader(), cache = {};
  const part = (name) => (cache[name] ??= loader.loadAsync(`./models/${name}.glb`).then((g) => {
    let src; g.scene.traverse((o) => { if (o.isMesh) src = o; });
    src.updateWorldMatrix(true, false);
    const p = src.geometry.attributes.position, f = new Float32Array(p.count * 3), v = V(0, 0, 0);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(src.matrixWorld).toArray(f, i * 3); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(f, 3)); geo.setIndex(src.geometry.index);
    return toCreasedNormals(geo, 0.5);
  }));

  const bodyMesh = mesh(new THREE.BufferGeometry(), body); bodyMesh.scale.setScalar(MM); rig.add(bodyMesh);
  const kit = new THREE.Group(); rig.add(kit); // spacers and ties
  const gear = { bar: new THREE.Group(), boom: new THREE.Group() }; rig.add(gear.bar, gear.boom);

  /* print bed */
  const bed = new THREE.Group(); world.add(bed);
  {
    const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d');
    x.fillStyle = '#c4b375'; x.fillRect(0, 0, 1024, 1024);
    const im = x.getImageData(0, 0, 1024, 1024);
    for (let i = 0; i < im.data.length; i += 4) { const n = (Math.random() - 0.5) * 34; im.data[i] += n; im.data[i + 1] += n; im.data[i + 2] += n * 0.8; }
    x.putImageData(im, 0, 0);
    x.strokeStyle = 'rgba(40,32,8,.2)'; x.lineWidth = 1.5;
    for (let i = 1; i < 8; i++) { x.beginPath(); x.moveTo(i * 128, 40); x.lineTo(i * 128, 984); x.moveTo(40, i * 128); x.lineTo(984, i * 128); x.stroke(); }
    x.strokeStyle = 'rgba(40,32,8,.45)'; x.lineWidth = 3; x.strokeRect(38, 38, 948, 948);
    x.fillStyle = 'rgba(40,32,8,.6)'; x.font = '600 21px "Sofia Sans Variable", sans-serif';
    x.fillText('TUTTIBAR  ·  256 × 256 mm  ·  textured PEI', 54, 972);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const top = new THREE.MeshStandardMaterial({ map: t, roughness: 0.62, metalness: 0.35 });
    const slab = mesh(new RoundedBoxGeometry(25.6, 0.25, 25.6, 3, 0.1), new THREE.MeshStandardMaterial({ color: 0x9b8b50, metalness: 0.6, roughness: 0.5 }), 0, -0.135, 0);
    const face = mesh(new THREE.PlaneGeometry(25.3, 25.3), top, 0, -0.004, 0); face.rotation.x = -Math.PI / 2; face.castShadow = false;
    bed.add(slab, face);
  }
  const floor = mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.2 }), 0, -0.27, 0);
  floor.rotation.x = -Math.PI / 2; floor.castShadow = false; world.add(floor);

  /* nozzle */
  const nozzle = new THREE.Group(); world.add(nozzle);
  nozzle.add(cyl(0.05, 0.5, M.brass, 'y', 0.42, 24)); nozzle.children[0].position.y = 0.25;
  { const hex = cyl(0.62, 0.5, M.brass, 'y', 0.62, 6); hex.position.y = 0.75; const block = mesh(new RoundedBoxGeometry(2.2, 1.3, 1.8, 3, 0.15), M.alu, 0.3, 1.65, 0); const tube = cyl(0.55, 5, M.black); tube.position.y = 4.6; nozzle.add(hex, block, tube); }
  const heat = new THREE.PointLight(0xff7a2a, 0, 6, 1.8); heat.position.y = 0.3; nozzle.add(heat);
  let path = null;

  /* ---------- bikes: long road stem / short trail stem, round / aero bar. Top of tube is Y = 0 ---------- */
  const bikes = {}, bikeRoot = new THREE.Group(); world.add(bikeRoot);
  const R = 1.59;
  function bike(long, aero) {
    const id = `${long}${aero}`; if (bikes[id]) return bikes[id];
    const g = new THREE.Group(), squash = aero ? 0.62 : 1, ry = R * squash;
    const tube = (pts, r, m, sq = squash) => {
      const cv = new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), false, 'catmullrom', 0.35);
      const o = mesh(new THREE.TubeGeometry(cv, 90, r, 28), m); if (sq !== 1) { o.scale.set(1, sq, 1.25); } return o;
    };
    const bar = new THREE.Group(); bar.position.y = -ry; g.add(bar);
    for (const s of [-1, 1]) {
      if (long) {
        bar.add(tube([[0, 0, 0], [s * 6, 0, 0], [s * 12, 0, 0], [s * 15, 0, 0]], R, M.alu));
        bar.add(tube([[s * 13, 0, 0], [s * 17, 0, 0.1], [s * 20.2, -0.1, 1.6], [s * 21, -0.5, 5], [s * 21.2, -3.6, 8.2], [s * 21.3, -8, 7.4], [s * 21.4, -11, 3], [s * 21.4, -11.6, -3]], R + 0.12, M.tape, 1));
        const hood = mesh(new THREE.CapsuleGeometry(1.35, 4.6, 8, 20), M.rubber, s * 21, 1.3, 8.4); hood.rotation.x = 1.0; bar.add(hood);
        const lever = mesh(new THREE.CapsuleGeometry(0.42, 8, 6, 14), M.black, s * 21.1, -3.4, 10.7); lever.rotation.x = 0.12; bar.add(lever);
      } else {
        bar.add(tube([[0, 0, 0], [s * 5.5, 0, 0], [s * 9, 0.15, -0.1], [s * 14, 1.7, -0.7], [s * 26, 2.3, -2.6]], R * 0.96, M.alu));
        bar.add(tube([[s * 24, 2.2, -2.3], [s * 30, 2.5, -3.2], [s * 36, 2.8, -4.2]], R + 0.1, M.tape, 1));
      }
    }
    // stem: a rounded block from the bar back to the steerer, flat with the top of the tube
    const L = long ? 12.4 : 8.2;
    const st = mesh(new RoundedBoxGeometry(3.5, 3.2, L, 6, 1.25), M.alu, 0, -1.62, -L / 2 - 0.2); g.add(st);
    const face = mesh(new RoundedBoxGeometry(4.4, 4.1, 2.5, 5, 0.7), M.black, 0, -ry - 0.55, 0.95); g.add(face);
    for (const [x, y] of [[-1.55, 1.3], [1.55, 1.3], [-1.55, -1.3], [1.55, -1.3]]) { const b = cyl(0.32, 0.4, M.chrome, 'z'); b.position.set(x, -ry - 0.55 + y, 2.25); g.add(b); }
    const st2 = cyl(1.95, 4.6, M.alu); st2.position.set(0, -2.2, -L - 0.4); const cap = cyl(1.8, 0.45, M.black, 'y', 1.6); cap.position.set(0, 0.3, -L - 0.4);
    const bolt = cyl(0.4, 0.3, M.chrome, 'y', 0.4, 6); bolt.position.set(0, 0.55, -L - 0.4);
    const spacers = cyl(1.9, 2.4, M.black); spacers.position.set(0, -5.7, -L - 0.4);
    const head = cyl(2.5, 13, M.tape, 'y', 2.3); head.position.set(0, -13.4, -L - 0.4);
    g.add(st2, cap, bolt, spacers, head);
    g.visible = false; bikeRoot.add(g); return (bikes[id] = g);
  }

  /* ---------- accessories ---------- */
  const barZ = 5.5, barY = 0.8;
  const collar = (x, w = 1.4) => { const o = cyl(1.92, w, M.black, 'x'); o.position.set(x, barY, barZ); return o; };
  const items = [];
  { // front light
    const g = new THREE.Group(); g.add(collar(-7.6, 1.8), mesh(new RoundedBoxGeometry(3.2, 2.5, 8, 5, 0.9), M.black, -7.6, 4, 5.6));
    const lens = cyl(0.95, 0.12, M.glow, 'z'); lens.position.set(-7.6, 4, 9.62); g.add(lens);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(9, 0.9, 32, 40, 1, true), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying float k; void main(){ k = uv.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float k; void main(){ gl_FragColor = vec4(1.,.95,.78, pow(1.-k,2.2)*.34); }',
    }));
    cone.rotation.x = Math.PI / 2; cone.position.set(-7.6, 4, 25.7); g.add(cone); gear.bar.add(g); items.push(g);
  }
  { // action camera
    const g = new THREE.Group(); g.add(collar(7.4), cyl(0.55, 2, M.black)); g.children[1].position.set(7.4, 3.3, barZ);
    g.add(mesh(new RoundedBoxGeometry(6.2, 4.3, 2.7, 4, 0.45), M.rubber, 7.4, 6.3, barZ));
    const l = mesh(new RoundedBoxGeometry(2.7, 2.7, 0.8, 4, 0.35), M.black, 8.8, 6.8, barZ + 1.6), gl = cyl(0.95, 0.1, M.chrome, 'z'); gl.position.set(8.8, 6.8, barZ + 2.03); g.add(l, gl);
    const led = mesh(new THREE.SphereGeometry(0.14, 12, 12), new THREE.MeshBasicMaterial({ color: 0xff2b20 }), 5.2, 7.7, barZ - 1.38); g.add(led);
    gear.bar.add(g); items.push(g);
  }
  const phone = () => { // phone facing the rider, on the middle of the platform
    const g = new THREE.Group(), p = new THREE.Group();
    const c = document.createElement('canvas'); c.width = 360; c.height = 760; const x = c.getContext('2d');
    x.fillStyle = '#e8e4d2'; x.fillRect(0, 0, 360, 760); x.lineCap = x.lineJoin = 'round';
    x.fillStyle = '#c3d3a4'; x.beginPath(); x.ellipse(70, 250, 150, 190, 0.4, 0, 7); x.fill(); x.fillStyle = '#a9cbd6'; x.beginPath(); x.ellipse(320, 470, 90, 170, -0.3, 0, 7); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 16; for (const d of [[0, 130, 360, 210], [60, 0, 190, 620], [0, 520, 360, 380]]) { x.beginPath(); x.moveTo(d[0], d[1]); x.lineTo(d[2], d[3]); x.stroke(); }
    x.strokeStyle = '#d42a2a'; x.lineWidth = 13; x.beginPath(); x.moveTo(176, 570); x.bezierCurveTo(150, 430, 230, 400, 180, 290); x.bezierCurveTo(140, 200, 250, 180, 262, 70); x.stroke();
    x.fillStyle = '#1b1b1b'; x.beginPath(); x.moveTo(176, 530); x.lineTo(200, 590); x.lineTo(176, 576); x.lineTo(152, 590); x.fill();
    x.fillRect(0, 624, 360, 136); x.fillStyle = '#fff'; x.font = '800 62px "Sofia Sans Variable", sans-serif'; x.fillText('17.4', 26, 700); x.font = '600 25px "Sofia Sans Variable", sans-serif'; x.fillText('mph', 150, 700); x.fillText('6.2 mi', 252, 700);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    p.add(mesh(new RoundedBoxGeometry(7.4, 15.4, 0.95, 5, 0.42), M.black));
    const scr = mesh(new THREE.PlaneGeometry(6.8, 14.4), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }), 0, 0, 0.49); scr.castShadow = scr.receiveShadow = false; p.add(scr);
    for (const s of [-1, 1]) p.add(mesh(new RoundedBoxGeometry(0.7, 3.4, 1.9, 3, 0.25), M.rubber, s * 3.95, 0, 0));
    p.rotation.set(-0.95, Math.PI, 0, 'YXZ'); p.position.set(0, 6, -1.6);
    const post = mesh(new RoundedBoxGeometry(3.4, 3, 3, 4, 0.5), M.rubber, 0, 3.8, -0.8); g.add(p, post); return g;
  };
  { const g = phone(); gear.bar.add(g); items.push(g); }
  { // bell on the right arm
    const g = new THREE.Group(), r = mesh(new THREE.SphereGeometry(1.9, 40, 20, 0, 7, 0, 1.6), M.chrome, -6.6, 3.2, 0), k = mesh(new THREE.SphereGeometry(0.3, 16, 12), M.chrome, -6.6, 5.1, 0);
    const b = cyl(1.9, 0.9, M.black, 'x'); b.position.set(-6.6, 1.15, 0); b.scale.z = 0.95; g.add(r, k, b); gear.bar.add(g); items.push(g);
  }
  const waves = [];
  { // cylindrical speaker, strapped into the cradle
    const g = new THREE.Group(), r = 3.7, z = 3.7 + r - 0.12, y = 1.2;
    const cloth = document.createElement('canvas'); cloth.width = cloth.height = 64; const x = cloth.getContext('2d'); x.fillStyle = '#8b8b8b'; x.fillRect(0, 0, 64, 64);
    x.fillStyle = '#000'; for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.beginPath(); x.arc(i * 8 + (j % 2) * 4 + 2, j * 8 + 4, 2.2, 0, 7); x.fill(); }
    const t = new THREE.CanvasTexture(cloth); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 11); t.anisotropy = 8;
    const f = M.fabric.clone(); f.bumpMap = t; f.bumpScale = 1.6;
    const s = cyl(r, 16.4, f, 'x', r, 72); s.position.set(0, y, z); g.add(s);
    for (const e of [-1, 1]) {
      const c = cyl(r + 0.03, 1, M.rubber, 'x', r + 0.03, 72); c.position.set(e * 8.7, y, z);
      const cap = cyl(r - 0.6, 0.12, M.black, 'x'); cap.position.set(e * 9.23, y, z);
      // hook-and-loop strap through each cradle slot
      const loop = loopAround(0, r + 0.02, -r - 0.35, 0.55).map(([a, b]) => [z + b, y + a]);
      const strap = mesh(ribbon(loop, 1.9, 0.14), M.tape); strap.position.x = e * 4.85; strap.material = M.tie; strap.material.side = THREE.DoubleSide; g.add(c, cap, strap);
    }
    for (let i = 0; i < 3; i++) {
      const w = new THREE.Mesh(new THREE.TorusGeometry(1, 0.014, 8, 80), new THREE.MeshBasicMaterial({ color: 0x1b1b1b, transparent: true, opacity: 0 }));
      w.rotation.y = Math.PI / 2; w.position.set(0, y, z); w.userData.k = i / 3; g.add(w); waves.push(w);
    }
    gear.boom.add(g); const ph = phone(); gear.boom.add(ph); items.push(g, ph);
  }
  items.forEach((o) => { o.userData.show = 0; });

  /* ---------- configuration ---------- */
  const cfg = { long: true, boom: false, aero: false, h: 1, name: '' };
  const target = new THREE.Color(0xd42a2a);
  let wipe = null, token = 0;
  const heights = { false: [2, 10, 18], true: [2, 8, 18] };

  async function configure(next, animate = true) {
    Object.assign(cfg, next);
    const my = ++token, name = `${cfg.long ? 'tt' : 'lc-tt'}-${cfg.boom ? 'boom' : 'bar'}`, h = heights[cfg.aero][cfg.h];
    const [bg, sg] = await Promise.all([part(name), part(`slipstand-${cfg.aero ? 'aero' : 'bar'}-${h}mm`)]);
    if (my !== token) return;
    if (cfg.name !== name) {
      bodyMesh.geometry = bg;
      if (cfg.name && animate && !reduced) { wipe = 0; }
      cfg.name = name;
    }
    kit.children.slice().forEach((c) => { kit.remove(c); c.userData.tie?.dispose(); });
    const spots = [[4.3, 0, 0], [-4.3, 0, 0], [0, -4.4, Math.PI / 2]], s = h * MM;
    for (const [x, z, ry] of spots) {
      const g = new THREE.Group(), ring = mesh(sg, tpu); ring.scale.setScalar(MM);
      const low = ry ? 1.6 : (cfg.aero ? 1.25 : R);
      const tie = ribbon(loopAround(0.86, 1.64, -s - low, low + 0.04), 0.7, 0.13), t = mesh(tie, M.tie); M.tie.side = THREE.DoubleSide;
      const headBox = mesh(new RoundedBoxGeometry(0.95, 0.75, 0.6, 2, 0.1), M.tie, 0, -s - low, -low - 0.3);
      g.add(ring, t, headBox); g.userData.tie = tie; g.position.set(x, 0, z); g.rotation.y = ry; kit.add(g);
    }
    Object.values(bikes).forEach((b) => { b.visible = false; });
    bike(cfg.long, cfg.aero).visible = true;
    bikeRoot.userData.y = -s;
    wake();
  }

  /* ---------- scroll choreography ---------- */
  // cam: position / target. flip 1 = face-down on the bed. gear: which accessories show.
  const W = {
    hero:  { cam: [-19, 28, 40], at: [1.3, 1.2, 0], flip: 1, bike: 0, gear: 0, boom: false, dist: 1.2 },
    three: { cam: [-15, 20, -33], at: [0, -0.4, -0.6], flip: 0, bike: 1, gear: 0, boom: false, dist: 1.22 },
    load:  { cam: [13, 27, -36], at: [0, 1.8, 1.5], flip: 0, bike: 1, gear: 1, boom: false, dist: 1.34 },
    sound: { cam: [31, 23, 25], at: [0, 1, 2], flip: 0, bike: 1, gear: 1, boom: true, dist: 1.2 },
    build: { cam: [-24, 25, 34], at: [0, 0.4, 0], flip: 0, bike: 1, gear: 0, boom: false, dist: 1.36 },
  };
  const order = Object.keys(W);
  const st = { s: 0, goal: 0, drag: 0, tilt: 0, dragGoal: 0, tiltGoal: 0, time: 0, print: reduced ? FULL : 0, w: 1, h: 1, ox: 0, oy: 0, fit: 1, visible: true, quality: 1, slow: 0 };
  let running = false, last = 0;

  function resize() {
    const r = canvas.parentElement.getBoundingClientRect(); st.w = r.width; st.h = r.height;
    renderer.setPixelRatio(Math.min(devicePixelRatio, st.w < 700 ? 1.75 : 2) * st.quality); renderer.setSize(st.w, st.h, false);
    const narrow = st.w < 900; camera.aspect = st.w / st.h;
    // push the model into the free half of the screen: right on desktop, up on phones
    st.ox = narrow ? 0 : -0.225; st.oy = narrow ? 0.2 : 0;
    st.narrow = narrow; st.fit = narrow ? Math.max(1, 0.98 / camera.aspect) * 0.98 : Math.max(1, 1.45 / camera.aspect);
    wake();
  }

  const a = V(0, 0, 0), b = V(0, 0, 0), ta = V(0, 0, 0), tb = V(0, 0, 0), tmp = V(0, 0, 0);
  let stageIdx = -1, cfgUser = null;
  function applyStage(i) {
    if (i === stageIdx) return; const prev = stageIdx; stageIdx = i; const w = W[order[i]];
    if (order[i] === 'build' && cfgUser) configure({ ...cfgUser });
    else if (prev >= 0 || w.boom) configure({ long: true, boom: w.boom, aero: false, h: 1 });
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (!st.visible || document.hidden) { running = false; return; }
    requestAnimationFrame(frame);
    st.time += dt;
    // sharpness steps down if this machine can't keep up
    st.slow = dt > 0.036 ? st.slow + 1 : Math.max(0, st.slow - 2);
    if (st.slow > 45 && st.quality > 0.55) { st.quality -= 0.2; st.slow = 0; resize(); }
    st.s = reduced ? st.goal : damp(st.s, st.goal, 6, dt);
    st.drag = damp(st.drag, st.dragGoal, 8, dt); st.tilt = damp(st.tilt, st.tiltGoal, 8, dt);
    const i = Math.min(Math.floor(st.s), order.length - 1), j = Math.min(i + 1, order.length - 1), t = st.s - i, e = smoothstep(t, 0, 1);
    const A = W[order[i]], B = W[order[j]];
    applyStage(t > 0.5 ? j : i);

    // print progress: plays on arrival, finishes early if the visitor scrolls on
    if (st.print < FULL) st.print = Math.min(FULL, st.print + dt * (st.s > 0.06 ? 60 : 3.6));
    if (wipe !== null) { wipe += dt * 42; if (wipe >= FULL) wipe = null; }
    const cut = Math.min(st.print, wipe ?? FULL), u = body.userData.u;
    u.uPrint.value = cut; u.uHot.value = cut < FULL ? 1 : 0;
    body.color.lerp(target, 1 - Math.exp(-7 * dt));

    // flip from the bed onto the bike
    const flip = lerp(A.flip, B.flip, smoothstep(t, 0.08, 0.72)), up = lerp(A.flip, B.flip, e);
    const hop = A.flip !== B.flip ? Math.sin(Math.PI * smoothstep(t, 0, 0.95)) * 7 : 0;
    rig.rotation.x = Math.PI * flip; rig.position.set(0, 2.4 * up + hop, -1.75 * flip);
    const on = lerp(A.bike, B.bike, smoothstep(t, 0.3, 0.95));
    bikeRoot.position.y = (bikeRoot.userData.y ?? -1) - (1 - on) * 34; bikeRoot.visible = on > 0.01;
    bed.position.y = floor.position.y = 0; bed.position.y = -(1 - up) * 36; floor.position.y = -0.27 - (1 - up) * 36; bed.visible = floor.visible = up > 0.03;
    kit.visible = on > 0.55; kit.scale.setScalar(smoothstep(on, 0.55, 0.95) * 0.12 + 0.88);

    // accessories pop in one after another
    const want = Math.max(0, lerp(A.gear, B.gear, e)), isBoom = cfg.boom;
    gear.bar.visible = !isBoom; gear.boom.visible = isBoom;
    items.forEach((o, n) => {
      const goal = want > 0.45 + (n % 4) * 0.12 && (o.parent === gear.boom) === isBoom && !(cfg.hideGear && order[stageIdx] === 'build') ? 1 : 0;
      o.userData.show = reduced ? goal : damp(o.userData.show, goal, goal ? 7 : 12, dt);
      const k = o.userData.show; o.visible = k > 0.02; o.scale.setScalar(0.7 + 0.3 * k); o.position.y = (1 - k) * 7;
    });
    waves.forEach((w) => { const k = (st.time * 0.45 + w.userData.k) % 1; w.scale.setScalar(4 + k * 9); w.material.opacity = reduced ? 0.2 : Math.sin(Math.PI * k) * 0.5; });

    // nozzle follows the real contour of the current layer
    const printing = st.print < FULL && st.s < 0.06 && path;
    nozzle.visible = !!printing || (st.print >= FULL && st.s < 0.5 && nozzle.position.y < 15 && nozzle.position.y > 0);
    if (printing) {
      const L = path[Math.min(path.length - 1, Math.floor((st.print / 32) * path.length))], n = (L.length - 1) / 2, q = (st.time * 0.55 % 1) * (n - 1), k = Math.floor(q), f = q - k;
      const px = lerp(L[1 + k * 2], L[3 + k * 2], f), pz = lerp(L[2 + k * 2], L[4 + k * 2], f);
      nozzle.position.set(px * MM, st.print * MM + 0.03, -pz * MM); heat.intensity = 7;
    } else { nozzle.position.y += dt * 14; heat.intensity = 0; }

    // camera
    a.set(...A.cam).multiplyScalar(A.dist); b.set(...B.cam).multiplyScalar(B.dist);
    const ca = Math.atan2(a.x, a.z), cb0 = Math.atan2(b.x, b.z); let cb = cb0; while (cb - ca > Math.PI) cb -= 2 * Math.PI; while (cb - ca < -Math.PI) cb += 2 * Math.PI;
    const drift = reduced ? 0 : Math.sin(st.time * 0.22) * 0.16, ang = lerp(ca, cb, e) + drift + st.drag;
    const fit = st.fit * (st.narrow ? 1 + 0.16 * Math.max(0, 1 - Math.abs(st.s - 3)) : 1);
    const rad = lerp(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z), e) * fit, hy = lerp(a.y, b.y, e) * fit;
    const el = clamp(Math.atan2(hy, rad) + st.tilt, 0.02, 1.45), D = Math.hypot(hy, rad);
    ta.set(...A.at).lerp(tb.set(...B.at), e); if (st.narrow) ta.x *= 0.2;
    camera.position.set(Math.sin(ang) * Math.cos(el) * D, Math.sin(el) * D, Math.cos(ang) * Math.cos(el) * D).add(ta); camera.lookAt(ta);
    camera.setViewOffset(st.w, st.h, st.ox * st.w, st.oy * st.h, st.w, st.h);
    scene.updateMatrixWorld(); u.uCam.value.copy(bodyMesh.worldToLocal(tmp.copy(camera.position)));

    // the key light rides with the camera so the visible side is always the lit side
    key.position.set(Math.sin(ang - 0.35) * 24, 34, Math.cos(ang - 0.35) * 24); rim.position.set(-Math.sin(ang - 0.5) * 30, 12, -Math.cos(ang - 0.5) * 30);

    // the three contact labels
    const show = smoothstep(1 - Math.abs(st.s - 1), 0.7, 0.95);
    labels.forEach((el2, n) => {
      const p = [[4.3, -0.7, -1.6], [-4.3, -0.7, -1.6], [-1.6, -0.9, -4.4]][n]; tmp.set(...p).project(camera);
      el2.style.opacity = show; el2.style.transform = `translate(${(tmp.x + 1) / 2 * st.w}px, ${(1 - tmp.y) / 2 * st.h}px)`;
    });
    renderer.render(scene, camera);
  }
  function wake() { if (!running && st.visible) { running = true; last = performance.now(); requestAnimationFrame(frame); } }

  addEventListener('resize', resize); document.addEventListener('visibilitychange', wake);
  await configure({}, false);
  resize();
  fetch('./models/toolpath.json').then((r) => r.json()).then((p) => { path = p; });
  // warm the cache for the shapes the scroll will ask for
  setTimeout(() => ['tt-boom', 'lc-tt-bar', 'lc-tt-boom'].forEach(part), 1500);

  return {
    setScroll(s) { st.goal = clamp(s, 0, order.length - 1); wake(); },
    setVisible(v) { st.visible = v; wake(); },
    setColor(hex) { target.set(hex); wake(); },
    setConfig(c) { cfgUser = { ...c }; cfg.hideGear = c.hideGear; if (order[stageIdx] === 'build') configure({ ...c }); },
    drag(dx, dy) { st.dragGoal -= dx * 0.008; st.tiltGoal = clamp(st.tiltGoal + dy * 0.005, -0.9, 0.8); wake(); },
    resetDrag() { st.dragGoal = Math.round(st.dragGoal / (2 * Math.PI)) * 2 * Math.PI; st.tiltGoal = 0; },
    reprint() { st.print = 0; st.time = 0; nozzle.position.y = 0; wake(); },
    // for stills and the README animation: jump to a state, model centered
    debug(s, print = FULL, time = 0, center = false) { st.goal = st.s = s; st.print = print; st.time = time; if (center) { st.ox = st.oy = 0; st.quality = 1; st.slow = -1e6; } wake(); },
  };
}
