// Catálogo de figuras y materiales.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

function extruded(shape, depth = 0.5) {
  return new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.1,
    bevelSegments: 6,
    curveSegments: 32,
  });
}

function starShape(points = 5, R = 1, r = 0.45) {
  const s = new THREE.Shape();
  for (let i = 0; i <= points * 2; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / points;
    const rad = i % 2 ? r : R;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    i ? s.lineTo(x, y) : s.moveTo(x, y);
  }
  return s;
}

function heartShape() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.9);
  s.bezierCurveTo(-0.2, -0.7, -1.1, -0.2, -1.05, 0.35);
  s.bezierCurveTo(-1.0, 0.85, -0.4, 1.05, 0, 0.6);
  s.bezierCurveTo(0.4, 1.05, 1.0, 0.85, 1.05, 0.35);
  s.bezierCurveTo(1.1, -0.2, 0.2, -0.7, 0, -0.9);
  return s;
}

// Centra la geometría y la escala para que su esfera envolvente tenga radio 1.
function unit(geo, faceted = false) {
  let g = faceted && geo.index ? geo.toNonIndexed() : geo;
  if (faceted) g.computeVertexNormals();
  g.computeBoundingBox();
  const c = new THREE.Vector3();
  g.boundingBox.getCenter(c);
  g.translate(-c.x, -c.y, -c.z);
  g.computeBoundingSphere();
  const r = g.boundingSphere.radius;
  g.scale(1 / r, 1 / r, 1 / r);
  g.computeBoundingSphere();
  return g;
}

export const SHAPES = [
  { key: "cube", label: "Cubo", icon: "🧊", make: () => unit(new RoundedBoxGeometry(1.5, 1.5, 1.5, 5, 0.18)) },
  { key: "sphere", label: "Esfera", icon: "🔮", make: () => unit(new THREE.SphereGeometry(1, 64, 32)) },
  { key: "torus", label: "Dona", icon: "🍩", make: () => unit(new THREE.TorusGeometry(0.8, 0.33, 48, 128)) },
  { key: "knot", label: "Nudo", icon: "🪢", make: () => unit(new THREE.TorusKnotGeometry(0.7, 0.24, 220, 32)) },
  { key: "diamond", label: "Diamante", icon: "💎", make: () => unit(new THREE.OctahedronGeometry(1), true) },
  { key: "ico", label: "Gema", icon: "🔷", make: () => unit(new THREE.IcosahedronGeometry(1, 0), true) },
  { key: "cone", label: "Cono", icon: "🔺", make: () => unit(new THREE.ConeGeometry(0.9, 1.8, 64, 1)) },
  { key: "star", label: "Estrella", icon: "⭐", make: () => unit(extruded(starShape(), 0.35)) },
  { key: "heart", label: "Corazón", icon: "❤️", make: () => unit(extruded(heartShape(), 0.45)) },
  { key: "capsule", label: "Cápsula", icon: "💊", make: () => unit(new THREE.CapsuleGeometry(0.5, 1.0, 16, 48)) },
];

const geoCache = new Map();
export function geometry(key) {
  if (!geoCache.has(key)) geoCache.set(key, SHAPES.find((s) => s.key === key).make());
  return geoCache.get(key);
}

export const MATERIALS = [
  { key: "glossy", label: "Plástico brillante", icon: "✨" },
  { key: "metal", label: "Metal", icon: "🪙" },
  { key: "glass", label: "Vidrio", icon: "🥃" },
  { key: "neon", label: "Neón", icon: "💡" },
  { key: "iridescent", label: "Tornasol", icon: "🫧" },
  { key: "matte", label: "Mate", icon: "🧱" },
];

export const COLORS = ["#7c5cff", "#ff5ca8", "#ff9f1c", "#ffd60a", "#2ec4b6", "#3a86ff", "#f5f5f5", "rainbow"];

export function material(key, color) {
  const c = new THREE.Color(color);
  switch (key) {
    case "metal":
      return new THREE.MeshPhysicalMaterial({ color: c, metalness: 1, roughness: 0.18, clearcoat: 0.4 });
    case "glass":
      return new THREE.MeshPhysicalMaterial({
        color: c,
        metalness: 0,
        roughness: 0.04,
        transmission: 1,
        thickness: 1.4,
        ior: 1.5,
        attenuationColor: c,
        attenuationDistance: 2.2,
        specularIntensity: 1,
        envMapIntensity: 1.6,
        emissive: c,
        emissiveIntensity: 0.12, // que se vea también sobre el fondo oscuro del estudio
      });
    case "neon":
      return new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(0.25), emissive: c, emissiveIntensity: 1.15, roughness: 0.35 });
    case "iridescent":
      return new THREE.MeshPhysicalMaterial({
        color: c,
        metalness: 0.55,
        roughness: 0.12,
        iridescence: 1,
        iridescenceIOR: 1.35,
        iridescenceThicknessRange: [120, 480],
        clearcoat: 1,
      });
    case "matte":
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0 });
    default:
      return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.26, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 });
  }
}

export function randomColor() {
  return new THREE.Color().setHSL(Math.random(), 0.75, 0.58).getStyle();
}
