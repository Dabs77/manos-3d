// Prueba de punta a punta: inyecta manos sintéticas (sin cámara) y ejecuta un guion de gestos.
// Uso: cargar en la página (vía DevTools/CDP) después de activar la cámara falsa.
(() => {
  const W = innerWidth;
  const H = innerHeight;
  const log = (window.__m3dLog = []);
  const m3d = window.__m3d;

  // Mano erguida en píxeles de pantalla relativa a la muñeca
  const MCP = { index: [-30, -85], middle: [-8, -90], ring: [14, -86], pinky: [34, -78] };
  function hand(pose) {
    const P = new Array(21);
    P[0] = [0, 0];
    const thumbOpen = [[-25, -20], [-45, -40], [-58, -60], [-68, -78]];
    const fingers = [
      ["index", 5],
      ["middle", 9],
      ["ring", 13],
      ["pinky", 17],
    ];
    for (const [f, i] of fingers) {
      const [mx, my] = MCP[f];
      const extended = pose === "open" || (pose === "point" && f === "index") || (pose === "pinch" && f !== "index");
      P[i] = [mx, my];
      if (extended) {
        P[i + 1] = [mx, my - 40];
        P[i + 2] = [mx, my - 65];
        P[i + 3] = [mx, my - 85];
      } else {
        P[i + 1] = [mx, my - 25];
        P[i + 2] = [mx + 2, my - 8];
        P[i + 3] = [mx + 3, my + 8];
      }
    }
    if (pose === "pinch") {
      P[6] = [-34, -115];
      P[7] = [-36, -128];
      P[8] = [-38, -118];
      P[1] = [-25, -20];
      P[2] = [-40, -50];
      P[3] = [-40, -85];
      P[4] = [-33, -113];
    } else if (pose === "fist") {
      P[1] = [-25, -20];
      P[2] = [-38, -40];
      P[3] = [-30, -60];
      P[4] = [-15, -68];
    } else {
      thumbOpen.forEach((p, k) => (P[1 + k] = p));
    }
    return P;
  }
  const anchor = (pose) => {
    const P = hand(pose);
    if (pose === "pinch") return [(P[4][0] + P[8][0]) / 2, (P[4][1] + P[8][1]) / 2];
    if (pose === "point") return P[8];
    const ids = [0, 5, 9, 13, 17];
    return [ids.reduce((a, i) => a + P[i][0], 0) / 5, ids.reduce((a, i) => a + P[i][1], 0) / 5];
  };
  // Coloca la mano para que su punto de acción (pellizco / punta del índice / palma) quede en (sx, sy)
  function place(pose, sx, sy) {
    const [ax, ay] = anchor(pose);
    const pts = hand(pose).map(([x, y]) => [sx - ax + x, sy - ay + y]);
    // inverso de makeScreenMap (video en "cover" y en espejo)
    const v = document.querySelector("#video");
    const vw = v.videoWidth || 1280;
    const vh = v.videoHeight || 720;
    const sc = Math.max(W / vw, H / vh);
    const dw = vw * sc;
    const dh = vh * sc;
    const lm = pts.map(([x, y]) => ({ x: (W - x - (W - dw) / 2) / dw, y: (y - (H - dh) / 2) / dh, z: 0 }));
    const wl = pts.map(([x, y]) => ({ x: -(x - pts[0][0]) / 900, y: (y - pts[0][1]) / 900, z: 0 }));
    return { lm, wl };
  }

  const lerp = (a, b, k) => a + (b - a) * Math.max(0, Math.min(1, k));
  const ease = (k) => (k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k));
  const cx = W / 2;
  const cy = H * 0.42;

  // Paleta: centro del botón de la esfera
  const btn = document.querySelector('.tool.shape[data-key="sphere"]').getBoundingClientRect();
  const bx = btn.left + btn.width / 2;
  const by = btn.top + btn.height / 2;

  // Guion: [desde, hasta, fn(k) → lista de manos]
  const S = [
    [0.0, 0.8, () => [place("open", cx - 260, cy), place("open", cx + 260, cy)]],
    [0.8, 1.2, () => [place("pinch", cx - 50, cy), place("pinch", cx + 50, cy)]],
    [1.2, 2.4, (k) => [place("pinch", lerp(cx - 50, cx - 230, ease(k)), cy), place("pinch", lerp(cx + 50, cx + 230, ease(k)), cy)]],
    [2.4, 2.7, () => [place("pinch", cx - 230, cy), place("pinch", cx + 230, cy)], "mid-create"],
    [2.7, 3.6, () => [place("open", cx - 280, cy), place("open", cx + 280, cy)], "created"],
    // agarrar y mover lentamente a la derecha
    [3.6, 4.0, () => [place("pinch", cx, cy)]],
    [4.0, 5.2, (k) => [place("pinch", lerp(cx, cx + 260, ease(k)), lerp(cy, cy - 60, ease(k)))]],
    [5.2, 5.6, () => [place("pinch", cx + 260, cy - 60)], "moved"],
    [5.6, 6.3, () => [place("open", cx + 380, cy + 150)], "released"],
    // agarrar con dos manos y estirar
    [6.3, 6.7, () => [place("pinch", cx + 200, cy - 60), place("pinch", cx + 320, cy - 60)]],
    [6.7, 7.7, (k) => [place("pinch", lerp(cx + 200, cx + 230, k), cy - 60), place("pinch", lerp(cx + 320, cx + 290, k), cy - 60)]],
    [7.7, 8.0, () => [place("pinch", cx + 230, cy - 60), place("pinch", cx + 290, cy - 60)], "stretched"],
    [8.0, 8.6, () => []],
    // elegir esfera en la paleta apuntando
    [8.6, 9.8, () => [place("point", bx, by)], "palette"],
    [9.8, 10.2, () => []],
    // lanzar: agarrar y mover rápido hacia la izquierda, soltar en movimiento
    [10.2, 10.6, () => [place("pinch", cx + 260, cy - 60)]],
    [10.6, 10.9, (k) => [place("pinch", lerp(cx + 260, cx - 60, k), cy - 60)]],
    [10.9, 11.0, () => [place("open", cx - 120, cy - 60)], "thrown"],
    [11.0, 12.2, () => []],
    // puño sobre la figura → explota
    [12.2, 13.4, (k, st) => {
      const o = m3d.objects.at(-1);
      if (!o) return [];
      const p = o.mesh.position.clone().project(window.__m3dCamera);
      return [place("fist", ((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H)];
    }],
    [13.4, 14.0, () => [], "exploded"],
  ];

  let t0 = null;
  const marks = new Set();
  const st = {};
  window.__m3dTestDetect = (now) => {
    if (t0 === null) t0 = now;
    const t = (now - t0) / 1000;
    const seg = S.find(([a, b]) => t >= a && t < b);
    if (!seg) {
      window.__m3dTestDone = true;
      return { landmarks: [], worldLandmarks: [] };
    }
    const [a, b, fn, mark] = seg;
    const hands = fn((t - a) / (b - a), st);
    if (mark && !marks.has(mark) && t > b - 0.05) {
      marks.add(mark);
      const o = m3d.objects.at(-1);
      log.push({
        mark,
        t: +t.toFixed(2),
        objects: m3d.objects.length,
        creating: !!m3d.creation,
        creationSize: m3d.creation ? +m3d.creation.size.toFixed(2) : null,
        grabs: m3d.grabs.size,
        shape: m3d.state.shape,
        last: o && { key: o.shapeKey, size: +o.size.toFixed(2), x: +o.mesh.position.x.toFixed(2), y: +o.mesh.position.y.toFixed(2), vx: +o.vel.x.toFixed(2) },
        mode: m3d.state.mode,
      });
    }
    return { landmarks: hands.map((h) => h.lm), worldLandmarks: hands.map((h) => h.wl) };
  };
})();
