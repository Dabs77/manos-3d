// Seguimiento de las dos manos: identidad estable entre cuadros, suavizado y gestos.
import * as THREE from "three";

// ---------------------------------------------------------------- Filtro One Euro
class OneEuro {
  constructor(minCutoff = 1.2, beta = 0.015) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.x = null;
    this.dx = 0;
    this.t = 0;
  }
  static a(cutoff, dt) {
    return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
  }
  filter(x, t) {
    if (this.x === null) {
      this.x = x;
      this.t = t;
      return x;
    }
    const dt = Math.max(t - this.t, 1e-3);
    this.t = t;
    this.dx += OneEuro.a(1, dt) * ((x - this.x) / dt - this.dx);
    this.x += OneEuro.a(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (x - this.x);
    return this.x;
  }
}

class Point2Filter {
  constructor() {
    this.fx = new OneEuro();
    this.fy = new OneEuro();
  }
  filter(p, t) {
    return { x: this.fx.filter(p.x, t), y: this.fy.filter(p.y, t) };
  }
}

const PINCH_ON = 0.32; // distancia pulgar–índice / tamaño de la mano
const PINCH_OFF = 0.48;

/**
 * Convierte landmarks de imagen a píxeles de pantalla, igual que un video con object-fit: cover en espejo.
 */
export function makeScreenMap(videoW, videoH, W, H) {
  const s = Math.max(W / videoW, H / videoH);
  const dw = videoW * s;
  const dh = videoH * s;
  return (p) => ({ x: W - (p.x * dw + (W - dw) / 2), y: p.y * dh + (H - dh) / 2 });
}

// Rotación de la mano (base de la palma) en coordenadas de three.js, vista en espejo.
function palmQuaternion(wl) {
  const v = (i) => new THREE.Vector3(-wl[i].x, -wl[i].y, -wl[i].z); // cámara MediaPipe → three (espejo)
  const up = v(9).sub(v(0)).normalize();
  const side = v(5).sub(v(17));
  side.sub(up.clone().multiplyScalar(side.dot(up))).normalize();
  const normal = new THREE.Vector3().crossVectors(side, up).normalize();
  const m = new THREE.Matrix4().makeBasis(side, up, normal);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function gestureOf(P, size) {
  const wrist = P[0];
  const ext = (tip, pip) => dist(P[tip], wrist) > dist(P[pip], wrist) * 1.12;
  const f = { index: ext(8, 6), middle: ext(12, 10), ring: ext(16, 14), pinky: ext(20, 18) };
  const n = f.index + f.middle + f.ring + f.pinky;
  // Puño: dedos enrollados con las puntas pegadas a los nudillos (en un pellizco el índice queda adelante)
  const tucked = [[8, 5], [12, 9], [16, 13]].every(([tip, mcp]) => dist(P[tip], P[mcp]) < size * 0.42);
  if (n === 0 && tucked) return "fist";
  if (f.index && n === 1) return "point";
  if (n >= 4) return "open";
  return "other";
}

export class HandTracker {
  constructor() {
    this.hands = []; // manos de este cuadro
    this.nextId = 1;
  }

  /**
   * @param res   resultado de HandLandmarker (o de la prueba sintética)
   * @param map   función landmark → píxeles de pantalla
   * @param t     tiempo en segundos
   */
  update(res, map, t) {
    const prev = this.hands;
    const found = (res.landmarks ?? []).map((lm, i) => {
      const P = lm.map(map);
      return { P, wl: res.worldLandmarks?.[i], wrist: P[0] };
    });

    // Emparejar con las manos del cuadro anterior por cercanía de la muñeca
    const used = new Set();
    const next = [];
    for (const f of found) {
      let best = null;
      let bestD = Infinity;
      for (const h of prev) {
        if (used.has(h.id)) continue;
        const d = dist(h.rawWrist, f.wrist);
        if (d < bestD) {
          bestD = d;
          best = h;
        }
      }
      const size = dist(f.P[0], f.P[9]);
      const h = best && bestD < size * 2.5 ? best : this.#newHand();
      used.add(h.id);
      next.push(this.#refresh(h, f, size, t));
    }
    for (const h of prev) if (!used.has(h.id)) h.lost = true;
    this.lost = prev.filter((h) => h.lost);
    this.hands = next;
    return next;
  }

  #newHand() {
    return { id: this.nextId++, pinching: false, pf: new Point2Filter(), cf: new Point2Filter(), sf: new OneEuro(1, 0.01), q: null };
  }

  #refresh(h, f, size, t) {
    const P = f.P;
    const pinchRatio = dist(P[4], P[8]) / size;
    const gesture = gestureOf(P, size);
    const was = h.pinching;
    // en un puño el pulgar también queda cerca del índice: no es pellizco
    const pinching = gesture !== "fist" && (was ? pinchRatio < PINCH_OFF : pinchRatio < PINCH_ON);
    const mid = { x: (P[4].x + P[8].x) / 2, y: (P[4].y + P[8].y) / 2 };
    const palm = { x: (P[0].x + P[5].x + P[9].x + P[13].x + P[17].x) / 5, y: (P[0].y + P[5].y + P[9].y + P[13].y + P[17].y) / 5 };
    const q = f.wl ? palmQuaternion(f.wl) : new THREE.Quaternion();
    // suavizado de la rotación
    h.q = h.q ? h.q.slerp(q, 0.35) : q;
    return Object.assign(h, {
      lost: false,
      P,
      rawWrist: f.wrist,
      size: h.sf.filter(size, t),
      pinchRatio,
      pinching,
      pinchStart: pinching && !was,
      pinchEnd: !pinching && was,
      pinchPoint: h.pf.filter(mid, t),
      palm: h.cf.filter(palm, t),
      indexTip: P[8],
      gesture,
    });
  }
}
