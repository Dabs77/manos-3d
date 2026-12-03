// Formas 3D con las manos — crea, agarra, estira, lanza y explota figuras 3D con hand tracking.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import {
  HandLandmarker,
  FilesetResolver,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
import { HandTracker, makeScreenMap } from "./hands.js";
import { SHAPES, MATERIALS, COLORS, geometry, material, randomColor } from "./shapes.js";
import { Explosions } from "./effects.js";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const FLOOR_Y = -3;
const FIST_MS = 450; // puño sostenido sobre una figura para explotarla
const DWELL_MS = 600; // apuntar a un botón para elegirlo
const MAX_OBJECTS = 40;

const $ = (s) => document.querySelector(s);
const video = $("#video");
const glCanvas = $("#gl");
const handsCanvas = $("#hands");
const hctx = handsCanvas.getContext("2d");

const state = {
  shape: "cube",
  mat: "glossy",
  color: COLORS[0],
  gravity: false,
  camera: false, // pasa a true al activar la cámara
  mode: "",
};

// ---------------------------------------------------------------- Escena
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(0, 0, 9);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2550, 0.7));
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(3, 8, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 0.5, far: 40 });
sun.shadow.bias = -0.0004;
scene.add(sun);
const rim = new THREE.PointLight(0x9a7bff, 40, 40);
rim.position.set(-6, 4, 3);
scene.add(rim);
const rim2 = new THREE.PointLight(0xff5ca8, 25, 40);
rim2.position.set(6, -1, 4);
scene.add(rim2);

// Piso: en modo cámara solo recibe sombras (las figuras "proyectan sombra" sobre tu cuarto)
const floorGeo = new THREE.PlaneGeometry(80, 80);
const shadowFloor = new THREE.Mesh(floorGeo, new THREE.ShadowMaterial({ opacity: 0.38 }));
const studioFloor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ color: 0x0f1119, roughness: 0.3, metalness: 0.3 }));
for (const f of [shadowFloor, studioFloor]) {
  f.rotation.x = -Math.PI / 2;
  f.position.y = FLOOR_Y;
  f.receiveShadow = true;
  scene.add(f);
}
const grid = new THREE.GridHelper(80, 80, 0x3b3366, 0x1a1d2b);
grid.position.y = FLOOR_Y + 0.002;
scene.add(grid);

const videoTex = new THREE.VideoTexture(video);
videoTex.colorSpace = THREE.SRGBColorSpace;
const STUDIO_BG = new THREE.Color(0x0b0d14);

function applyBackground() {
  if (state.camera) {
    scene.background = videoTex;
    scene.backgroundIntensity = 0.8;
    scene.fog = null;
  } else {
    scene.background = STUDIO_BG;
    scene.fog = new THREE.Fog(STUDIO_BG, 16, 45);
  }
  shadowFloor.visible = state.camera;
  studioFloor.visible = grid.visible = !state.camera;
  $('[data-action="background"]').classList.toggle("active", state.camera);
}

// Post-procesado: brillo (bloom) para el neón y los reflejos fuertes
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.5, 0.86);
composer.addPass(bloom);
composer.addPass(new OutputPass());

let W = 0;
let H = 0;
let DPR = 1;
function resize() {
  W = window.innerWidth;
  H = window.innerHeight;
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setSize(W, H, false);
  composer.setSize(W, H);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  handsCanvas.width = Math.round(W * DPR);
  handsCanvas.height = Math.round(H * DPR);
  hctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  fitVideo();
}

// Video de fondo como "cover" y en espejo
function fitVideo() {
  const va = video.videoWidth ? video.videoWidth / video.videoHeight : 16 / 9;
  const sa = W / H;
  if (sa > va) {
    const ry = va / sa;
    videoTex.repeat.set(-1, ry);
    videoTex.offset.set(1, (1 - ry) / 2);
  } else {
    const rx = sa / va;
    videoTex.repeat.set(-rx, 1);
    videoTex.offset.set((1 + rx) / 2, 0);
  }
}

// ---------------------------------------------------------------- Pantalla ↔ mundo 3D
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function setRay(p) {
  ndc.set((p.x / W) * 2 - 1, -(p.y / H) * 2 + 1);
  ray.setFromCamera(ndc, camera);
}

function screenToWorld(p, z = 0) {
  setRay(p);
  const o = ray.ray.origin;
  const d = ray.ray.direction;
  return o.clone().addScaledVector(d, (z - o.z) / d.z);
}

function worldToScreen(v) {
  const p = v.clone().project(camera);
  return { x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H };
}

// ---------------------------------------------------------------- Figuras
const objects = [];
const undoStack = [];
const explosions = new Explosions(scene);

function makeObject({ shapeKey, matKey, color, position, quaternion, scale, pop = true }) {
  const col = color === "rainbow" ? randomColor() : color;
  const mesh = new THREE.Mesh(geometry(shapeKey), material(matKey, col));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.copy(position);
  if (quaternion) mesh.quaternion.copy(quaternion);
  mesh.scale.setScalar(pop ? 0.001 : scale);
  scene.add(mesh);
  const o = {
    mesh,
    shapeKey,
    matKey,
    color: col,
    vel: new THREE.Vector3(),
    angVel: new THREE.Vector3(0, 0.3, 0),
    size: scale,
    popT: pop ? 0 : 1,
  };
  objects.push(o);
  while (objects.length > MAX_OBJECTS) removeObject(objects[0]);
  updateCount();
  return o;
}

function snapshot(o) {
  return { shapeKey: o.shapeKey, matKey: o.matKey, color: o.color, position: o.mesh.position.clone(), quaternion: o.mesh.quaternion.clone(), scale: o.size };
}

function removeObject(o) {
  const i = objects.indexOf(o);
  if (i < 0) return;
  objects.splice(i, 1);
  scene.remove(o.mesh);
  o.mesh.material.dispose();
  for (const [id, g] of grabs) if (g.obj === o) grabs.delete(id);
  updateCount();
}

function explode(o) {
  undoStack.push({ type: "delete", snaps: [snapshot(o)] });
  explosions.burst(o.mesh);
  removeObject(o);
}

function undo() {
  const a = undoStack.pop();
  if (!a) return;
  if (a.type === "create") removeObject(a.obj);
  if (a.type === "delete") for (const s of a.snaps) makeObject({ ...s, pop: true });
}

function clearAll() {
  if (!objects.length) return;
  undoStack.push({ type: "delete", snaps: objects.map(snapshot) });
  for (const o of [...objects]) {
    explosions.burst(o.mesh, 40);
    removeObject(o);
  }
}

function updateCount() {
  $("#count").textContent = objects.length ? `${objects.length} figura${objects.length > 1 ? "s" : ""}` : "";
}

// Escoge la figura bajo un punto de la pantalla (con algo de tolerancia).
function pick(p) {
  setRay(p);
  const hits = ray.intersectObjects(objects.map((o) => o.mesh), false);
  if (hits.length) return objects.find((o) => o.mesh === hits[0].object);
  let best = null;
  let bd = Infinity;
  for (const o of objects) {
    const c = worldToScreen(o.mesh.position);
    const e = worldToScreen(o.mesh.position.clone().add(new THREE.Vector3(o.mesh.scale.x, 0, 0)));
    const r = Math.abs(e.x - c.x) * 1.2 + 25;
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < r && d < bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}

// ---------------------------------------------------------------- Interacción con las manos
const tracker = new HandTracker();
const grabs = new Map(); // id de mano → agarre
let creation = null; // figura que se está creando con dos manos
const fists = new Map(); // id de mano → { obj, t0 }
const twoHand = new Map(); // figura → estado del agarre con dos manos

const qz = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
const angleOf = (a, b) => Math.atan2(-(b.y - a.y), b.x - a.x);

function startGrab(h, obj, t) {
  const z = obj.mesh.position.z;
  const hw = screenToWorld(h.pinchPoint, z);
  grabs.set(h.id, {
    obj,
    z0: z,
    s0: h.size,
    offset: obj.mesh.position.clone().sub(hw),
    qHand0: h.q.clone(),
    qObj0: obj.mesh.quaternion.clone(),
    hist: [{ t, p: obj.mesh.position.clone() }],
  });
  obj.vel.set(0, 0, 0);
  obj.angVel.set(0, 0, 0);
}

function releaseGrab(id, t) {
  const g = grabs.get(id);
  if (!g) return;
  grabs.delete(id);
  const obj = g.obj;
  twoHand.delete(obj);
  // Si otra mano sigue agarrando la figura, continúa con ella
  for (const [oid, og] of grabs) {
    if (og.obj === obj) {
      const h = tracker.hands.find((x) => x.id === oid);
      if (h) startGrab(h, obj, t);
      return;
    }
  }
  // Lanzamiento: velocidad de los últimos ~120 ms
  const hist = g.hist.filter((s) => t - s.t < 0.14);
  if (hist.length >= 2) {
    const a = hist[0];
    const b = hist[hist.length - 1];
    const v = b.p.clone().sub(a.p).divideScalar(Math.max(b.t - a.t, 0.016));
    if (v.length() > 16) v.setLength(16);
    obj.vel.copy(v.length() > 0.6 ? v : new THREE.Vector3());
    obj.angVel.set(-v.y * 0.6, v.x * 0.6, 0).add(new THREE.Vector3(0, 0.3, 0));
  }
}

function startCreation(a, b) {
  const mesh = new THREE.Mesh(geometry(state.shape), material(state.mat, state.color === "rainbow" ? randomColor() : state.color));
  mesh.castShadow = true;
  scene.add(mesh);
  creation = { a: a.id, b: b.id, mesh, size: 0.3, spin: 0 };
}

function finishCreation() {
  const c = creation;
  creation = null;
  scene.remove(c.mesh);
  if (c.size < 0.25) {
    c.mesh.material.dispose();
    return;
  }
  const o = makeObject({
    shapeKey: state.shape,
    matKey: state.mat,
    color: c.mesh.material.color.getStyle(),
    position: c.mesh.position,
    quaternion: c.mesh.quaternion,
    scale: c.size,
    pop: false,
  });
  // conserva el color real (para el arcoíris) y el material ya creado
  o.mesh.material.dispose();
  o.mesh.material = c.mesh.material;
  o.color = c.mesh.material.color.getStyle();
  undoStack.push({ type: "create", obj: o });
  o.popT = 0.55; // pequeño rebote al soltarla
}

function interact(t, dt) {
  const hands = tracker.hands;
  const byId = new Map(hands.map((h) => [h.id, h]));

  // Manos que desaparecieron = soltar
  for (const h of tracker.lost ?? []) {
    releaseGrab(h.id, t);
    fists.delete(h.id);
    if (creation && (creation.a === h.id || creation.b === h.id)) finishCreation();
  }

  for (const h of hands) {
    if (h.pinchEnd) {
      releaseGrab(h.id, t);
      if (creation && (creation.a === h.id || creation.b === h.id)) finishCreation();
    }
  }

  for (const h of hands) {
    if (!h.pinchStart || creation) continue;
    const target = pick(h.pinchPoint);
    if (target) {
      startGrab(h, target, t);
      continue;
    }
    // ¿La otra mano también pellizca en el aire? → crear figura entre las dos
    const other = hands.find((o) => o.id !== h.id && o.pinching && !grabs.has(o.id));
    if (other) startCreation(other, h);
  }

  // ---- Creación con dos manos
  if (creation) {
    const a = byId.get(creation.a);
    const b = byId.get(creation.b);
    if (!a || !b) finishCreation();
    else {
      const pa = screenToWorld(a.pinchPoint, 0);
      const pb = screenToWorld(b.pinchPoint, 0);
      const size = THREE.MathUtils.clamp(pa.distanceTo(pb) / 2, 0.15, 4);
      creation.size += (size - creation.size) * 0.5;
      creation.spin += dt * 1.2;
      const m = creation.mesh;
      m.position.copy(pa.clone().add(pb).multiplyScalar(0.5));
      m.scale.setScalar(creation.size);
      m.quaternion
        .copy(qz(angleOf(a.pinchPoint, b.pinchPoint)))
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, creation.spin, 0)));
    }
  }

  // ---- Agarres
  const byObj = new Map();
  for (const [id, g] of grabs) {
    if (!byId.has(id)) continue;
    if (!byObj.has(g.obj)) byObj.set(g.obj, []);
    byObj.get(g.obj).push(id);
  }
  for (const [obj, ids] of byObj) {
    const m = obj.mesh;
    if (ids.length >= 2) {
      // Dos manos: estirar y girar
      const ha = byId.get(ids[0]);
      const hb = byId.get(ids[1]);
      const d = Math.hypot(ha.pinchPoint.x - hb.pinchPoint.x, ha.pinchPoint.y - hb.pinchPoint.y);
      const ang = angleOf(ha.pinchPoint, hb.pinchPoint);
      let st = twoHand.get(obj);
      if (!st) {
        st = { d0: d, s0: obj.size, a0: ang, q0: m.quaternion.clone(), z: m.position.z };
        twoHand.set(obj, st);
      }
      obj.size = THREE.MathUtils.clamp((st.s0 * d) / Math.max(st.d0, 1), 0.15, 5);
      m.scale.setScalar(obj.size);
      m.quaternion.copy(qz(ang - st.a0)).multiply(st.q0);
      const mid = { x: (ha.pinchPoint.x + hb.pinchPoint.x) / 2, y: (ha.pinchPoint.y + hb.pinchPoint.y) / 2 };
      m.position.lerp(screenToWorld(mid, st.z), 0.6);
      for (const id of ids) grabs.get(id).hist.push({ t, p: m.position.clone() });
    } else {
      // Una mano: mover (también en profundidad) y girar con la muñeca
      const h = byId.get(ids[0]);
      const g = grabs.get(ids[0]);
      if (twoHand.has(obj)) {
        twoHand.delete(obj);
        startGrab(h, obj, t);
        continue;
      }
      const z = THREE.MathUtils.clamp(g.z0 + (h.size / g.s0 - 1) * 5, -7, 3);
      const target = screenToWorld(h.pinchPoint, z).add(g.offset);
      m.position.lerp(target, 0.65);
      const dq = h.q.clone().multiply(g.qHand0.clone().invert());
      m.quaternion.slerp(dq.multiply(g.qObj0), 0.5);
      g.hist.push({ t, p: m.position.clone() });
    }
  }
  for (const g of grabs.values()) while (g.hist.length > 12) g.hist.shift();

  // ---- Puño sobre una figura → explota
  for (const h of hands) {
    if (h.gesture !== "fist" || h.pinching || grabs.has(h.id)) {
      fists.delete(h.id);
      continue;
    }
    const target = pick(h.palm);
    const f = fists.get(h.id);
    if (!target) fists.delete(h.id);
    else if (!f || f.obj !== target) fists.set(h.id, { obj: target, t0: t });
    else if ((t - f.t0) * 1000 >= FIST_MS) {
      explode(target);
      fists.delete(h.id);
    }
  }

  // ---- Paleta: apuntar con el índice
  const pointer = hands.find((h) => h.gesture === "point" && !h.pinching);
  updateDwell(pointer ? hitPalette(pointer.indexTip) : null, t * 1000);

  // ---- Texto de estado
  let mode = hands.length ? "🖐 Pellizca con las dos manos para crear" : "Muestra tus manos a la cámara";
  if (hands.length === 1 && !grabs.size) mode = "🤏 Pellizca una figura o usa las dos manos para crear";
  if (creation) mode = `✨ Creando ${SHAPES.find((s) => s.key === state.shape).label.toLowerCase()}… suelta para dejarla`;
  else if ([...byObj.values()].some((ids) => ids.length >= 2)) mode = "↔️ Estirando y girando";
  else if (grabs.size) mode = "✊ Agarrando · gira la muñeca · suelta en movimiento para lanzar";
  else if (fists.size) mode = "💥 Mantén el puño para explotar";
  setMode(mode);
}

function setMode(m) {
  if (m !== state.mode) {
    state.mode = m;
    $("#mode").textContent = m;
  }
}

// ---------------------------------------------------------------- Física sencilla
const _q = new THREE.Quaternion();
function physics(dt) {
  const grabbed = new Set([...grabs.values()].map((g) => g.obj));
  for (const o of objects) {
    const m = o.mesh;
    // animación de aparición (rebote elástico)
    if (o.popT < 1) {
      o.popT = Math.min(1, o.popT + dt * 1.8);
      const k = o.popT;
      const e = k === 1 ? 1 : 1 - Math.pow(2, -10 * k) * Math.cos(k * 10 * Math.PI * 0.75) ;
      if (!grabbed.has(o) && !twoHand.has(o)) m.scale.setScalar(Math.max(0.001, o.size * e));
    } else if (!twoHand.has(o)) m.scale.setScalar(o.size);
    if (grabbed.has(o)) continue;

    const r = o.size * 0.85;
    if (state.gravity) o.vel.y -= 14 * dt;
    else {
      o.vel.multiplyScalar(Math.exp(-1.1 * dt));
      o.angVel.lerp(new THREE.Vector3(0, 0.3, 0), 1 - Math.exp(-0.6 * dt));
    }
    m.position.addScaledVector(o.vel, dt);

    // piso
    if (m.position.y < FLOOR_Y + r) {
      m.position.y = FLOOR_Y + r;
      if (o.vel.y < 0) o.vel.y = -o.vel.y * 0.45;
      if (Math.abs(o.vel.y) < 0.5) o.vel.y = 0;
      o.vel.x *= 0.9;
      o.vel.z *= 0.9;
      if (state.gravity) o.angVel.multiplyScalar(0.92);
    }
    // paredes (bordes visibles de la cámara a esa profundidad)
    const dz = camera.position.z - m.position.z;
    const hh = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dz;
    const hw = hh * camera.aspect;
    if (Math.abs(m.position.x) > hw - r) {
      m.position.x = Math.sign(m.position.x) * (hw - r);
      o.vel.x *= -0.6;
    }
    if (m.position.y > hh - r) {
      m.position.y = hh - r;
      o.vel.y *= -0.6;
    }
    if (m.position.z < -8 || m.position.z > 3) {
      m.position.z = THREE.MathUtils.clamp(m.position.z, -8, 3);
      o.vel.z *= -0.6;
    }
    const w = o.angVel.length();
    if (w > 1e-4) {
      _q.setFromAxisAngle(o.angVel.clone().divideScalar(w), w * dt);
      m.quaternion.premultiply(_q);
    }
  }

  // choques entre figuras (esferas envolventes)
  for (let i = 0; i < objects.length; i++) {
    for (let j = i + 1; j < objects.length; j++) {
      const a = objects[i];
      const b = objects[j];
      const ra = a.size * 0.8;
      const rb = b.size * 0.8;
      const d = b.mesh.position.clone().sub(a.mesh.position);
      const L = d.length();
      if (L === 0 || L >= ra + rb) continue;
      const n = d.divideScalar(L);
      const overlap = ra + rb - L;
      const ga = grabbed.has(a);
      const gb = grabbed.has(b);
      if (!ga) a.mesh.position.addScaledVector(n, gb ? -overlap : -overlap / 2);
      if (!gb) b.mesh.position.addScaledVector(n, ga ? overlap : overlap / 2);
      const rel = b.vel.clone().sub(a.vel).dot(n);
      if (rel < 0) {
        const imp = n.clone().multiplyScalar(-rel * 0.8);
        if (!ga) a.vel.addScaledVector(imp, gb ? -2 : -1);
        if (!gb) b.vel.addScaledVector(imp, ga ? 2 : 1);
      }
    }
  }
}

// ---------------------------------------------------------------- Dibujo de las manos
const HAND_BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

function drawHands(t) {
  hctx.clearRect(0, 0, W, H);
  for (const h of tracker.hands) {
    const grabbing = grabs.has(h.id);
    const color = grabbing ? "#2ee6c9" : h.pinching ? "#ffd60a" : h.gesture === "fist" ? "#ff5c7a" : "#b9a6ff";
    hctx.save();
    hctx.shadowColor = color;
    hctx.shadowBlur = 14;
    hctx.strokeStyle = color;
    hctx.globalAlpha = 0.85;
    hctx.lineWidth = 3;
    hctx.lineCap = "round";
    hctx.beginPath();
    for (const [a, b] of HAND_BONES) {
      hctx.moveTo(h.P[a].x, h.P[a].y);
      hctx.lineTo(h.P[b].x, h.P[b].y);
    }
    hctx.stroke();
    hctx.fillStyle = "#fff";
    for (const i of [4, 8, 12, 16, 20]) {
      hctx.beginPath();
      hctx.arc(h.P[i].x, h.P[i].y, 4, 0, Math.PI * 2);
      hctx.fill();
    }
    // indicador de pellizco
    const pp = h.pinchPoint;
    const r = h.pinching ? 10 : 8 + Math.min(20, h.pinchRatio * 30);
    hctx.globalAlpha = h.pinching ? 1 : 0.6;
    hctx.lineWidth = h.pinching ? 4 : 2;
    hctx.beginPath();
    hctx.arc(pp.x, pp.y, r, 0, Math.PI * 2);
    if (h.pinching) {
      hctx.fillStyle = color;
      hctx.fill();
    }
    hctx.stroke();
    // progreso del puño
    const f = fists.get(h.id);
    if (f) {
      const k = Math.min(1, ((t - f.t0) * 1000) / FIST_MS);
      hctx.strokeStyle = "#ff5c7a";
      hctx.lineWidth = 6;
      hctx.beginPath();
      hctx.arc(h.palm.x, h.palm.y, 46, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
      hctx.stroke();
    }
    hctx.restore();
  }
  // línea entre las manos al crear
  if (creation) {
    const a = tracker.hands.find((h) => h.id === creation.a);
    const b = tracker.hands.find((h) => h.id === creation.b);
    if (a && b) {
      hctx.save();
      hctx.setLineDash([10, 10]);
      hctx.lineDashOffset = -t * 40;
      hctx.strokeStyle = "rgba(255,255,255,0.7)";
      hctx.lineWidth = 2;
      hctx.beginPath();
      hctx.moveTo(a.pinchPoint.x, a.pinchPoint.y);
      hctx.lineTo(b.pinchPoint.x, b.pinchPoint.y);
      hctx.stroke();
      hctx.restore();
    }
  }
}

// ---------------------------------------------------------------- Paleta
function tool(parent, cls, html, tip, onClick) {
  const b = document.createElement("button");
  b.className = `tool ${cls}`;
  b.innerHTML = `${html}<span class="tip">${tip}</span><span class="ring"></span>`;
  b.addEventListener("click", onClick);
  parent.appendChild(b);
  return b;
}

function setActive(sel, el) {
  document.querySelectorAll(sel).forEach((b) => b.classList.toggle("active", b === el));
}

function selectShape(key) {
  state.shape = key;
  setActive(".tool.shape", document.querySelector(`.tool.shape[data-key="${key}"]`));
}

function selectMaterial(key) {
  state.mat = key;
  setActive(".tool.mat", document.querySelector(`.tool.mat[data-key="${key}"]`));
}

function buildPalette() {
  SHAPES.forEach((s, i) => {
    const b = tool($("#shapes"), "shape", s.icon, `${i < 9 ? i + 1 : 0} · ${s.label}`, () => selectShape(s.key));
    b.dataset.key = s.key;
  });
  for (const m of MATERIALS) {
    const b = tool($("#materials"), "mat", m.icon, m.label, () => selectMaterial(m.key));
    b.dataset.key = m.key;
  }
  for (const c of COLORS) {
    const rainbow = c === "rainbow";
    const b = tool($("#colors"), rainbow ? "" : "color", rainbow ? "🌈" : "", rainbow ? "Color al azar" : "Color", () => {
      state.color = c;
      setActive("#colors .tool", b);
    });
    if (!rainbow) b.style.setProperty("--c", c);
  }
  // botones de acción: añadir anillo y tip
  document.querySelectorAll("#palette .tool[data-action]").forEach((b) => {
    b.innerHTML += `<span class="tip">${b.title}</span><span class="ring"></span>`;
    b.removeAttribute("title");
  });
  const actions = {
    gravity: (b) => {
      state.gravity = !state.gravity;
      b.classList.toggle("active", state.gravity);
      if (!state.gravity) for (const o of objects) o.vel.y += 3; // al quitarla, flotan un poco
    },
    background: () => {
      state.camera = !state.camera;
      applyBackground();
    },
    undo,
    clear: clearAll,
    photo,
  };
  document.querySelectorAll("[data-action]").forEach((b) => b.addEventListener("click", () => actions[b.dataset.action](b)));
  selectShape(state.shape);
  selectMaterial(state.mat);
  setActive("#colors .tool", $("#colors .tool"));
}

function hitPalette(p) {
  for (const b of document.querySelectorAll("#palette .tool")) {
    const r = b.getBoundingClientRect();
    if (p.x >= r.left - 4 && p.x <= r.right + 4 && p.y >= r.top - 4 && p.y <= r.bottom + 4) return b;
  }
  return null;
}

let dwell = { el: null, start: 0, fired: false };
function updateDwell(el, nowMs) {
  if (el !== dwell.el) {
    if (dwell.el) {
      dwell.el.classList.remove("hover");
      dwell.el.style.setProperty("--p", 0);
    }
    dwell = { el, start: nowMs, fired: false };
    if (el) el.classList.add("hover");
  }
  if (!el || dwell.fired) return;
  const k = Math.min(1, (nowMs - dwell.start) / DWELL_MS);
  el.style.setProperty("--p", k);
  if (k >= 1) {
    dwell.fired = true;
    el.style.setProperty("--p", 0);
    el.click();
  }
}

function photo() {
  composer.render();
  const a = document.createElement("a");
  a.download = `formas-3d-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
  a.href = glCanvas.toDataURL("image/png");
  a.click();
}

// ---------------------------------------------------------------- Ratón (sin cámara también se puede jugar)
let mouseGrab = null;
glCanvas.addEventListener("pointerdown", (e) => {
  const p = { x: e.clientX, y: e.clientY };
  const o = pick(p);
  if (!o) return;
  glCanvas.setPointerCapture(e.pointerId);
  const z = o.mesh.position.z;
  mouseGrab = { o, z, offset: o.mesh.position.clone().sub(screenToWorld(p, z)), hist: [] };
  o.vel.set(0, 0, 0);
});
glCanvas.addEventListener("pointermove", (e) => {
  if (!mouseGrab) return;
  const t = performance.now() / 1000;
  const pos = screenToWorld({ x: e.clientX, y: e.clientY }, mouseGrab.z).add(mouseGrab.offset);
  mouseGrab.o.mesh.position.copy(pos);
  mouseGrab.hist.push({ t, p: pos });
  if (mouseGrab.hist.length > 6) mouseGrab.hist.shift();
});
glCanvas.addEventListener("pointerup", () => {
  if (!mouseGrab) return;
  const h = mouseGrab.hist;
  if (h.length >= 2) {
    const v = h.at(-1).p.clone().sub(h[0].p).divideScalar(Math.max(h.at(-1).t - h[0].t, 0.016));
    mouseGrab.o.vel.copy(v.clampLength(0, 16));
  }
  mouseGrab = null;
});
glCanvas.addEventListener("dblclick", (e) => {
  const p = { x: e.clientX, y: e.clientY };
  const o = pick(p);
  if (o) return explode(o);
  const obj = makeObject({ shapeKey: state.shape, matKey: state.mat, color: state.color, position: screenToWorld(p, 0), scale: 1 });
  obj.mesh.rotation.set(0.45, 0.6, 0);
  undoStack.push({ type: "create", obj });
});

window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (/^[0-9]$/.test(k)) {
    const s = SHAPES[(Number(k) + 9) % 10];
    if (s) selectShape(s.key);
  } else if (k === "m") {
    const i = MATERIALS.findIndex((m) => m.key === state.mat);
    selectMaterial(MATERIALS[(i + 1) % MATERIALS.length].key);
  } else if (k === "g") $('[data-action="gravity"]').click();
  else if (k === "b") $('[data-action="background"]').click();
  else if (k === "z") undo();
  else if (k === "c") clearAll();
  else if (k === "s") photo();
  else if (k === "h") $("#help").classList.toggle("hidden");
});

// ---------------------------------------------------------------- Bucle
let landmarker = null;
let lastVideoTime = -1;
let last = performance.now();
let frames = 0;
let fpsT = last;

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  let res = null;
  if (window.__m3dTestDetect) res = window.__m3dTestDetect(now);
  else if (landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    res = landmarker.detectForVideo(video, now);
  }
  if (res) {
    tracker.update(res, makeScreenMap(video.videoWidth || 1280, video.videoHeight || 720, W, H), t);
    interact(t, dt);
  }

  physics(dt);
  explosions.update(dt, FLOOR_Y);
  composer.render();
  drawHands(t);

  frames++;
  if (now - fpsT > 1000) {
    $("#fps").textContent = `${Math.round((frames * 1000) / (now - fpsT))} fps`;
    frames = 0;
    fpsT = now;
  }
}

async function createLandmarker() {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: "VIDEO",
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.5,
  });
  try {
    return await HandLandmarker.createFromOptions(fileset, opts("GPU"));
  } catch (e) {
    console.warn("GPU no disponible, usando CPU", e);
    return HandLandmarker.createFromOptions(fileset, opts("CPU"));
  }
}

const ready = createLandmarker().then((l) => {
  landmarker = l;
  if (!$("#start").classList.contains("hidden")) setMode("Listo · activa la cámara");
  return l;
});

async function start() {
  const btn = $("#startBtn");
  btn.disabled = true;
  btn.textContent = "Iniciando…";
  $("#error").textContent = "";
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      audio: false,
    });
    await video.play();
    fitVideo();
    state.camera = true;
    applyBackground();
    await ready;
    $("#start").classList.add("hidden");
    setMode("Muestra tus manos a la cámara");
  } catch (e) {
    console.error(e);
    $("#error").textContent =
      e.name === "NotAllowedError"
        ? "Permiso de cámara denegado. Puedes jugar con el ratón: doble clic para crear, arrastra para mover."
        : e.name === "NotFoundError"
          ? "No se encontró ninguna cámara. Doble clic para crear figuras con el ratón."
          : `Error: ${e.message}`;
    btn.disabled = false;
    btn.textContent = "Reintentar";
    state.camera = false;
    applyBackground();
  }
}

// Demo inicial: unas figuras flotando detrás de la pantalla de inicio
function demo() {
  const items = [
    ["knot", "iridescent", "#7c5cff", [-2.6, 0.8, -1]],
    ["diamond", "glass", "#3a86ff", [0, 1.4, 0]],
    ["torus", "neon", "#ff5ca8", [2.7, 0.3, -1]],
    ["sphere", "metal", "#ffd60a", [-1, -1.4, 0.5]],
    ["heart", "glossy", "#ff5ca8", [1.4, -1.3, 0.8]],
  ];
  for (const [shapeKey, matKey, color, p] of items) {
    const o = makeObject({ shapeKey, matKey, color, position: new THREE.Vector3(...p), scale: 0.85 });
    o.mesh.rotation.set(Math.random(), Math.random(), 0);
    o.angVel.set(0.1, 0.4, 0);
  }
}

window.__m3dCamera = camera;
window.__m3d = { add: makeObject, objects, state, grabs, tracker, get creation() { return creation; } };
window.addEventListener("resize", resize);
$("#startBtn").addEventListener("click", start);
buildPalette();
resize();
applyBackground();
demo();
requestAnimationFrame(loop);
