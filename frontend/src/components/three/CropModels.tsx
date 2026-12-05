import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { SupportedCrop } from '@/types/agrotwin';
import { isPointInFootprint } from './terrainGeometry';
import { seededRand } from './soilMaterials';

interface CropModelsProps {
  crop: SupportedCrop;
  footprint: Array<{ x: number; z: number }>;
  width: number;
  depth: number;
  growthProgress: number; // 0.06 (sowing) -> 1.0 (harvest)
  windSpeedKmh?: number;
}

/**
 * High-density multi-part instanced botanical crop canopy for Rice, Wheat, and Maize
 * delivering dense full-field coverage, multi-leaf foliage, cobs, husks, and panicles.
 */
export const CropModels: React.FC<CropModelsProps> = ({
  crop,
  footprint,
  width,
  depth,
  growthProgress,
  windSpeedKmh = 10,
}) => {
  const stalkRef = useRef<THREE.InstancedMesh>(null);
  const leafARef = useRef<THREE.InstancedMesh>(null);
  const leafBRef = useRef<THREE.InstancedMesh>(null);
  const leafCRef = useRef<THREE.InstancedMesh>(null);
  const leafDRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const cobRef = useRef<THREE.InstancedMesh>(null);

  const stage = THREE.MathUtils.clamp(growthProgress, 0.06, 1.0);
  const windStrength = THREE.MathUtils.clamp(0.035 + windSpeedKmh * 0.0028, 0.035, 0.15);

  const stageColors = useMemo(() => {
    if (crop === 'wheat') {
      const ripe = THREE.MathUtils.smoothstep(stage, 0.52, 0.9);
      const stalk = new THREE.Color('#5A8246').lerp(new THREE.Color('#D3A449'), ripe);
      const leaf = new THREE.Color('#66964B').lerp(new THREE.Color('#C49E4E'), ripe);
      const head = new THREE.Color('#95AC58').lerp(new THREE.Color('#E8B54C'), ripe);
      return {
        stalk: `#${stalk.getHexString()}`,
        leaf: `#${leaf.getHexString()}`,
        head: `#${head.getHexString()}`,
      };
    }
    if (crop === 'rice') {
      const ripe = THREE.MathUtils.smoothstep(stage, 0.68, 1.0);
      const stalk = new THREE.Color('#447E35').lerp(new THREE.Color('#7FA043'), ripe);
      const leaf = new THREE.Color('#5EA83A').lerp(new THREE.Color('#8EAD48'), ripe);
      const head = new THREE.Color('#A9C454').lerp(new THREE.Color('#E3C959'), ripe);
      return {
        stalk: `#${stalk.getHexString()}`,
        leaf: `#${leaf.getHexString()}`,
        head: `#${head.getHexString()}`,
      };
    }
    return {
      stalk: '#437B33',
      leaf: '#4E9438',
      head: '#DCB258',
    };
  }, [crop, stage]);

  // Ultra-dense crop distribution filling the entire plot
  const instances = useMemo(() => {
    const pts: Array<{
      x: number;
      z: number;
      hScale: number;
      rotY: number;
      phase: number;
      surfaceY: number;
    }> = [];

    const margin = 0.11;
    const minX = -width / 2 + margin;
    const maxX = width / 2 - margin;
    const minZ = -depth / 2 + margin;
    const maxZ = depth / 2 - margin;

    if (crop === 'rice') {
      // Lush 11-tiller paddy hills tightly spaced across the flooded field
      const rowStep = 0.34;
      const colStep = 0.34;
      let seed = 100;
      for (let z = minZ + 0.08; z <= maxZ - 0.08; z += rowStep) {
        for (let x = minX + 0.08; x <= maxX - 0.08; x += colStep) {
          if (!isPointInFootprint(x, z, footprint)) continue;
          const tillers = 11;
          for (let t = 0; t < tillers; t++) {
            seed += 1;
            const angle = (t / tillers) * Math.PI * 2 + seededRand(seed) * 0.45;
            const rad = t === 0 ? 0 : 0.028 + seededRand(seed * 3) * 0.055;
            pts.push({
              x: x + Math.cos(angle) * rad,
              z: z + Math.sin(angle) * rad,
              hScale: 0.8 + seededRand(seed * 5) * 0.36,
              rotY: angle,
              phase: x * 1.3 + z * 0.9,
              surfaceY: 0.24,
            });
          }
        }
      }
    } else if (crop === 'wheat') {
      // Thick carpet of golden wheat (~2,500+ stalks on a standard block!)
      const rowStep = 0.115;
      const colStep = 0.095;
      let seed = 400;
      for (let z = minZ; z <= maxZ; z += rowStep) {
        for (let x = minX; x <= maxX; x += colStep) {
          if (!isPointInFootprint(x, z, footprint)) continue;
          for (let t = 0; t < 3; t++) {
            seed += 1;
            const jx = (seededRand(seed * 3) - 0.5) * 0.085;
            const jz = (seededRand(seed * 5) - 0.5) * 0.08;
            pts.push({
              x: x + jx,
              z: z + jz,
              hScale: 0.8 + seededRand(seed * 7) * 0.38,
              rotY: seededRand(seed * 11) * Math.PI * 2,
              phase: (x + jx) * 1.5 + (z + jz) * 0.9,
              surfaceY: 0.245,
            });
          }
        }
      }
    } else {
      // Rich organized Maize rows on tall raised beds spanning the full field
      const rowStep = 0.54;
      const colStep = 0.27;
      let seed = 800;
      for (let z = minZ + 0.14; z <= maxZ - 0.14; z += rowStep) {
        for (let x = minX + 0.06; x <= maxX - 0.06; x += colStep) {
          if (!isPointInFootprint(x, z, footprint)) continue;
          seed += 1;
          pts.push({
            x: x + (seededRand(seed * 3) - 0.5) * 0.04,
            z: z + (seededRand(seed * 5) - 0.5) * 0.03,
            hScale: 0.9 + seededRand(seed * 7) * 0.24,
            rotY: seededRand(seed * 11) * Math.PI * 2,
            phase: x * 1.2 + z * 0.8,
            surfaceY: 0.32,
          });
        }
      }
    }

    return pts;
  }, [crop, footprint, width, depth]);

  const baseHeight =
    crop === 'maize' ? 1.62 * stage : crop === 'wheat' ? 0.92 * stage : 0.84 * stage;
  const showHeads = stage >= 0.42;
  const showCobs = crop === 'maize' && stage >= 0.52;

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (!stalkRef.current || !leafARef.current || !leafBRef.current) return;

    const headScale = showHeads ? THREE.MathUtils.smoothstep(stage, 0.42, 0.8) : 0.001;
    const cobScale = showCobs ? THREE.MathUtils.smoothstep(stage, 0.52, 0.86) : 0.001;

    for (let i = 0; i < instances.length; i++) {
      const p = instances[i];
      const wind =
        Math.sin(t * 1.9 - p.x * 1.5 - p.z * 0.85 + p.phase * 0.25) * windStrength +
        Math.cos(t * 1.15 + p.z * 2.1) * (windStrength * 0.28);

      const h = baseHeight * p.hScale;
      const swayZ = crop === 'maize' ? wind * 0.45 : wind;

      // Stalk
      dummy.position.set(p.x + swayZ * h * 0.25, p.surfaceY + h * 0.48, p.z);
      dummy.rotation.set(0.03, p.rotY, swayZ);
      dummy.scale.set(1, p.hScale * stage, 1);
      dummy.updateMatrix();
      stalkRef.current.setMatrixAt(i, dummy.matrix);

      // Lower Leaf Pair (A & B)
      const reach = crop === 'maize' ? 0.23 * stage : 0.14 * stage;
      dummy.position.set(
        p.x + Math.cos(p.rotY) * reach + swayZ * h * 0.34,
        p.surfaceY + h * 0.44,
        p.z - Math.sin(p.rotY) * reach,
      );
      dummy.rotation.set(0.45, p.rotY, (crop === 'maize' ? 0.96 : 0.68) + swayZ);
      dummy.scale.set(1, Math.max(0.2, stage), 1);
      dummy.updateMatrix();
      leafARef.current.setMatrixAt(i, dummy.matrix);

      dummy.position.set(
        p.x - Math.cos(p.rotY) * reach + swayZ * h * 0.4,
        p.surfaceY + h * 0.58,
        p.z + Math.sin(p.rotY) * reach,
      );
      dummy.rotation.set(-0.45, p.rotY + Math.PI, -(crop === 'maize' ? 0.96 : 0.68) + swayZ);
      dummy.scale.set(1, Math.max(0.2, stage), 1);
      dummy.updateMatrix();
      leafBRef.current.setMatrixAt(i, dummy.matrix);

      // Upper Cross-Axis Leaf Pair (C & D) for rich 360-degree volume
      if (leafCRef.current && leafDRef.current) {
        const rot90 = p.rotY + Math.PI * 0.5;
        dummy.position.set(
          p.x + Math.cos(rot90) * (reach * 0.9) + swayZ * h * 0.48,
          p.surfaceY + h * 0.72,
          p.z - Math.sin(rot90) * (reach * 0.9),
        );
        dummy.rotation.set(0.38, rot90, (crop === 'maize' ? 0.82 : 0.56) + swayZ);
        dummy.scale.set(0.92, Math.max(0.2, stage), 1);
        dummy.updateMatrix();
        leafCRef.current.setMatrixAt(i, dummy.matrix);

        dummy.position.set(
          p.x - Math.cos(rot90) * (reach * 0.9) + swayZ * h * 0.54,
          p.surfaceY + h * 0.82,
          p.z + Math.sin(rot90) * (reach * 0.9),
        );
        dummy.rotation.set(-0.38, rot90 + Math.PI, -(crop === 'maize' ? 0.82 : 0.56) + swayZ);
        dummy.scale.set(0.88, Math.max(0.2, stage), 1);
        dummy.updateMatrix();
        leafDRef.current.setMatrixAt(i, dummy.matrix);
      }

      // Grain head / drooping panicle / tassel
      if (headRef.current) {
        const nod = crop === 'maize' ? 0.05 : crop === 'rice' ? 0.72 : 0.34;
        dummy.position.set(
          p.x + swayZ * h * 0.85 + (crop === 'rice' ? Math.cos(p.rotY) * 0.065 : 0),
          p.surfaceY + h * 0.96,
          p.z + (crop === 'rice' ? -Math.sin(p.rotY) * 0.065 : 0),
        );
        dummy.rotation.set(nod, p.rotY, swayZ + nod * 0.45);
        dummy.scale.set(headScale, headScale, headScale);
        dummy.updateMatrix();
        headRef.current.setMatrixAt(i, dummy.matrix);
      }

      // Maize developing golden corn cobs (2 per stalk at mid-nodes)
      if (cobRef.current && crop === 'maize') {
        dummy.position.set(
          p.x + Math.cos(p.rotY + 0.55) * 0.058 + swayZ * h * 0.4,
          p.surfaceY + h * 0.55,
          p.z - Math.sin(p.rotY + 0.55) * 0.058,
        );
        dummy.rotation.set(0.34, p.rotY + 0.55, 0.38 + swayZ * 0.5);
        dummy.scale.set(cobScale, cobScale, cobScale);
        dummy.updateMatrix();
        cobRef.current.setMatrixAt(i, dummy.matrix);
      }
    }

    stalkRef.current.instanceMatrix.needsUpdate = true;
    leafARef.current.instanceMatrix.needsUpdate = true;
    leafBRef.current.instanceMatrix.needsUpdate = true;
    if (leafCRef.current) leafCRef.current.instanceMatrix.needsUpdate = true;
    if (leafDRef.current) leafDRef.current.instanceMatrix.needsUpdate = true;
    if (headRef.current) headRef.current.instanceMatrix.needsUpdate = true;
    if (cobRef.current && crop === 'maize') cobRef.current.instanceMatrix.needsUpdate = true;
  });

  if (instances.length === 0) return null;

  const stalkRadius = crop === 'maize' ? 0.038 : crop === 'rice' ? 0.013 : 0.011;
  const leafWidth = crop === 'maize' ? 0.115 : crop === 'rice' ? 0.025 : 0.02;
  const leafLength = crop === 'maize' ? 0.68 : crop === 'rice' ? 0.42 : 0.28;

  return (
    <group>
      <instancedMesh
        key={`${crop}-stalk-${instances.length}`}
        ref={stalkRef}
        args={[undefined, undefined, instances.length]}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[stalkRadius * 0.6, stalkRadius, baseHeight / Math.max(stage, 0.1), 6]} />
        <meshStandardMaterial color={stageColors.stalk} roughness={0.74} />
      </instancedMesh>

      <instancedMesh
        key={`${crop}-leafA-${instances.length}`}
        ref={leafARef}
        args={[undefined, undefined, instances.length]}
        castShadow
      >
        <boxGeometry args={[leafWidth, leafLength, 0.005]} />
        <meshStandardMaterial color={stageColors.leaf} roughness={0.62} />
      </instancedMesh>

      <instancedMesh
        key={`${crop}-leafB-${instances.length}`}
        ref={leafBRef}
        args={[undefined, undefined, instances.length]}
        castShadow
      >
        <boxGeometry args={[leafWidth, leafLength, 0.005]} />
        <meshStandardMaterial color={stageColors.leaf} roughness={0.6} />
      </instancedMesh>

      <instancedMesh
        key={`${crop}-leafC-${instances.length}`}
        ref={leafCRef}
        args={[undefined, undefined, instances.length]}
        castShadow
      >
        <boxGeometry args={[leafWidth * 0.9, leafLength * 0.9, 0.005]} />
        <meshStandardMaterial color={stageColors.leaf} roughness={0.64} />
      </instancedMesh>

      <instancedMesh
        key={`${crop}-leafD-${instances.length}`}
        ref={leafDRef}
        args={[undefined, undefined, instances.length]}
        castShadow
      >
        <boxGeometry args={[leafWidth * 0.9, leafLength * 0.85, 0.005]} />
        <meshStandardMaterial color={stageColors.leaf} roughness={0.64} />
      </instancedMesh>

      <instancedMesh
        key={`${crop}-head-${instances.length}`}
        ref={headRef}
        args={[undefined, undefined, instances.length]}
        castShadow
      >
        <capsuleGeometry
          args={[
            crop === 'maize' ? 0.03 : 0.028,
            crop === 'maize' ? 0.23 : 0.16,
            4,
            6,
          ]}
        />
        <meshStandardMaterial color={stageColors.head} roughness={0.55} />
      </instancedMesh>

      {crop === 'maize' && (
        <instancedMesh
          key={`maize-cob-${instances.length}`}
          ref={cobRef}
          args={[undefined, undefined, instances.length]}
          castShadow
        >
          <capsuleGeometry args={[0.052, 0.19, 6, 8]} />
          <meshStandardMaterial color="#EAB938" roughness={0.44} />
        </instancedMesh>
      )}
    </group>
  );
};
