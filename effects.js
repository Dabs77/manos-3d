// Efectos: explosión en fragmentos y brillo de aparición.
import * as THREE from "three";

const SHARD = new THREE.TetrahedronGeometry(0.13, 0);
const tmp = new THREE.Object3D();

export class Explosions {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
  }

  /** Revienta una figura: fragmentos que salen volando con su mismo material. */
  burst(mesh, count = 90) {
    const mat = mesh.material.clone();
    mat.transparent = true;
    const inst = new THREE.InstancedMesh(SHARD, mat, count);
    inst.castShadow = true;
    const r = mesh.scale.x;
    const parts = [];
    for (let i = 0; i < count; i++) {
      const dir = new THREE.Vector3().randomDirection();
      parts.push({
        p: mesh.position.clone().addScaledVector(dir, Math.random() * r * 0.8),
        v: dir.multiplyScalar(2.5 + Math.random() * 4.5 * Math.max(0.6, r)),
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3().randomDirection().multiplyScalar(8 + Math.random() * 10),
        s: (0.6 + Math.random() * 1.3) * Math.max(0.6, r),
      });
    }
    this.scene.add(inst);
    this.list.push({ inst, parts, age: 0, life: 1.6 });
  }

  update(dt, floorY) {
    for (const e of this.list) {
      e.age += dt;
      const k = Math.max(0, 1 - e.age / e.life);
      e.inst.material.opacity = Math.min(1, k * 2);
      e.parts.forEach((pt, i) => {
        pt.v.y -= 9.8 * dt;
        pt.v.multiplyScalar(Math.exp(-0.6 * dt));
        pt.p.addScaledVector(pt.v, dt);
        if (pt.p.y < floorY) {
          pt.p.y = floorY;
          pt.v.y *= -0.4;
          pt.v.x *= 0.7;
          pt.v.z *= 0.7;
        }
        pt.rot.x += pt.w.x * dt;
        pt.rot.y += pt.w.y * dt;
        tmp.position.copy(pt.p);
        tmp.rotation.copy(pt.rot);
        tmp.scale.setScalar(pt.s * (0.3 + 0.7 * k));
        tmp.updateMatrix();
        e.inst.setMatrixAt(i, tmp.matrix);
      });
      e.inst.instanceMatrix.needsUpdate = true;
    }
    for (const e of this.list.filter((x) => x.age >= x.life)) {
      this.scene.remove(e.inst);
      e.inst.material.dispose();
      e.inst.dispose();
    }
    this.list = this.list.filter((x) => x.age < x.life);
  }
}
