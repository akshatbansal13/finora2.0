import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Fuses meshes that share a parent and a material into one draw call. Anything posed on its own must be in `moving`. */
export function bake(root: THREE.Object3D, moving: THREE.Object3D[] = []) {
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) groups.push(o);
  });
  for (const group of groups) {
    const batches = new Map<string, THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]>();
    for (const o of group.children) {
      if (!(o instanceof THREE.Mesh) || moving.includes(o)) continue;
      const key = `${o.material.uuid} ${o.castShadow} ${o.frustumCulled} ${!!o.geometry.index}`;
      batches.set(key, [...(batches.get(key) ?? []), o]);
    }
    for (const batch of batches.values()) {
      if (batch.length < 2) continue;
      const parts = batch.map((mesh) => {
        mesh.updateMatrix();
        const g = mesh.geometry.clone().applyMatrix4(mesh.matrix);
        for (const line of [...mesh.children]) {
          line.applyMatrix4(mesh.matrix);
          group.add(line);
        }
        return g;
      });
      const [first] = batch;
      const merged = new THREE.Mesh(mergeGeometries(parts), first.material);
      merged.castShadow = first.castShadow;
      merged.receiveShadow = first.receiveShadow;
      merged.frustumCulled = first.frustumCulled;
      group.remove(...batch);
      group.add(merged);
      for (const g of [...parts, ...batch.map((mesh) => mesh.geometry)]) g.dispose();
    }
  }
}
