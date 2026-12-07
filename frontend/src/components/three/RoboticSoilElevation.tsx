import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seededRand, SOIL_COLOR_PROFILES } from './soilMaterials';
import type { SoilType } from '@/types/agrotwin';

export const SOIL_BLOCK_DEPTH = 0.96;
export const GROUND_WORLD_Y = -0.785;
export const NATURAL_GROUP_Y = -1.025; // Topsoil cap sits flush at GROUND_WORLD_Y + 0.002
export const ELEVATED_GROUP_Y = -0.06;
export const UNDERGROUND_CLIP_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND_WORLD_Y);

export type SoilElevationPhase = 'natural' | 'elevating' | 'elevated' | 'lowering';

export interface RoboticAnimationSnapshot {
  /** Normalized progress of current transition [0..1] */
  transitionProgress: number;
  /** Normalized field height fraction: 0 = Natural (underground), 1 = Elevated (full soil exposed) */
  liftFraction: number;
  /** Perimeter scan opacity [0..1] */
  scanOpacity: number;
  /** Dust intensity [0..1] */
  dustOpacity: number;
}

/**
 * 4-stage precision hydraulic elevation curve over 3.0s:
 *  - Stage 1 (0.00..0.10 = 0.0–0.3s): perimeter scan activation, stationary block
 *  - Stage 2 (0.10..0.27 = 0.3–0.8s): heavy initial breakaway (0 -> 14%)
 *  - Stage 3 (0.27..0.73 = 0.8–2.2s): smooth controlled acceleration/rise (14% -> 88%)
 *  - Stage 4 (0.73..1.00 = 2.2–3.0s): precision deceleration & mechanical stop (88% -> 100%, zero bounce)
 */
export function evaluateRoboticKinematics(
  tNorm: number,
  direction: 'up' | 'down',
): RoboticAnimationSnapshot {
  const p = THREE.MathUtils.clamp(tNorm, 0, 1);

  let upLift = 0;
  let scanOpacity = 0;
  let dustOpacity = 0;

  if (p < 0.1) {
    // Stage 1: System activation & perimeter scan
    upLift = 0;
    scanOpacity = THREE.MathUtils.smoothstep(p, 0, 0.08);
  } else if (p < 0.267) {
    // Stage 2: Initial heavy mechanical breakaway
    const u = (p - 0.1) / 0.167;
    upLift = 0.14 * (u * u * (3 - 2 * u));
    scanOpacity = 1.0 - 0.2 * u;
    dustOpacity = Math.sin(u * Math.PI * 0.5) * 0.85;
  } else if (p < 0.733) {
    // Stage 3: Smooth controlled hydraulic travel
    const u = (p - 0.267) / 0.466;
    const smoothU = u * u * (3 - 2 * u);
    upLift = 0.14 + 0.74 * smoothU;
    scanOpacity = 0.8 - 0.35 * u;
    dustOpacity = 0.85 * (1 - u * 0.55);
  } else {
    // Stage 4: Precision hydraulic deceleration & mechanical lock (no overshoot/bounce)
    const u = (p - 0.733) / 0.267;
    const decel = 1 - Math.pow(1 - u, 3);
    upLift = 0.88 + 0.12 * decel;
    // Brief golden lock flash at finish then clean fade
    scanOpacity = u < 0.55 ? 0.45 + 0.35 * Math.sin((u / 0.55) * Math.PI) : 0.45 * (1 - (u - 0.55) / 0.45);
    dustOpacity = 0.38 * (1 - u);
  }

  const liftFraction = direction === 'up' ? upLift : 1 - upLift;
  return {
    transitionProgress: p,
    liftFraction,
    scanOpacity: THREE.MathUtils.clamp(scanOpacity, 0, 1),
    dustOpacity: THREE.MathUtils.clamp(dustOpacity, 0, 1),
  };
}

/**
 * Applies world-space horizontal clipping plane (y >= GROUND_WORLD_Y) cleanly
 * to every underground mesh (soil walls, roots, bedrock stones) inside this group.
 */
export const ClippedUndergroundGroup: React.FC<{
  children: React.ReactNode;
  refreshKey?: unknown;
}> = ({ children, refreshKey }) => {
  const groupRef = useRef<THREE.Group>(null);

  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((mat) => {
        if (!mat.clippingPlanes || mat.clippingPlanes[0] !== UNDERGROUND_CLIP_PLANE) {
          mat.clippingPlanes = [UNDERGROUND_CLIP_PLANE];
          mat.clipShadows = true;
          mat.needsUpdate = true;
        }
      });
    });
  }, [refreshKey, children]);

  return <group ref={groupRef}>{children}</group>;
};

/**
 * Subtle ground-level golden perimeter scanning frame active during elevation/lowering stages.
 */
export const BoundaryScanOverlay: React.FC<{
  footprint: Array<{ x: number; z: number }>;
  opacityRef: React.MutableRefObject<number>;
  active: boolean;
}> = ({ footprint, opacityRef, active }) => {
  const innerMatRef = useRef<THREE.LineBasicMaterial>(null);
  const outerMatRef = useRef<THREE.LineBasicMaterial>(null);
  const groupRef = useRef<THREE.Group>(null);

  const { innerGeo, outerGeo } = useMemo(() => {
    const innerPts = footprint.map((p) => new THREE.Vector3(p.x * 1.015, GROUND_WORLD_Y + 0.012, p.z * 1.015));
    const outerPts = footprint.map((p) => new THREE.Vector3(p.x * 1.045, GROUND_WORLD_Y + 0.009, p.z * 1.045));
    if (innerPts.length) innerPts.push(innerPts[0].clone());
    if (outerPts.length) outerPts.push(outerPts[0].clone());
    return {
      innerGeo: new THREE.BufferGeometry().setFromPoints(innerPts),
      outerGeo: new THREE.BufferGeometry().setFromPoints(outerPts),
    };
  }, [footprint]);

  useFrame(({ clock }) => {
    const op = opacityRef.current;
    if (groupRef.current) {
      groupRef.current.visible = active && op > 0.01;
    }
    const pulse = 0.8 + 0.2 * Math.sin(clock.getElapsedTime() * 8.0);
    if (innerMatRef.current) innerMatRef.current.opacity = op * 0.85 * pulse;
    if (outerMatRef.current) outerMatRef.current.opacity = op * 0.42;
  });

  return (
    <group ref={groupRef} visible={false}>
      <lineLoop geometry={innerGeo}>
        <lineBasicMaterial ref={innerMatRef} color="#D4A373" transparent opacity={0} />
      </lineLoop>
      <lineLoop geometry={outerGeo}>
        <lineBasicMaterial ref={outerMatRef} color="#E9C488" transparent opacity={0} />
      </lineLoop>
    </group>
  );
};

/**
 * Minimal natural soil-edge dust specks emitted softly along dry perimeter ground during mechanical movement.
 */
export const EdgeDustParticles: React.FC<{
  footprint: Array<{ x: number; z: number }>;
  dustRef: React.MutableRefObject<number>;
  enabled: boolean;
}> = ({ footprint, dustRef, enabled }) => {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const motes = useMemo(() => {
    const list: Array<{ x: number; z: number; driftX: number; driftZ: number; speed: number; phase: number; size: number }> = [];
    if (footprint.length < 2) return list;
    const perEdge = Math.max(4, Math.floor(28 / footprint.length));
    for (let e = 0; e < footprint.length; e++) {
      const a = footprint[e];
      const b = footprint[(e + 1) % footprint.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = (b.z - a.z) / len;
      const nz = -(b.x - a.x) / len;
      for (let i = 0; i < perEdge; i++) {
        const s = e * 41 + i;
        const frac = (i + seededRand(s * 3)) / perEdge;
        list.push({
          x: THREE.MathUtils.lerp(a.x, b.x, frac) * 1.02,
          z: THREE.MathUtils.lerp(a.z, b.z, frac) * 1.02,
          driftX: nx * (0.08 + seededRand(s * 7) * 0.14),
          driftZ: nz * (0.08 + seededRand(s * 11) * 0.14),
          speed: 0.75 + seededRand(s * 13) * 0.65,
          phase: seededRand(s * 17) * 10,
          size: 0.016 + seededRand(s * 19) * 0.018,
        });
      }
    }
    return list;
  }, [footprint]);

  useFrame(({ clock }) => {
    if (!meshRef.current || !matRef.current) return;
    const intensity = enabled ? dustRef.current : 0;
    meshRef.current.visible = intensity > 0.02 && motes.length > 0;
    if (!meshRef.current.visible) return;
    matRef.current.opacity = intensity * 0.34;
    const t = clock.getElapsedTime();
    motes.forEach((m, i) => {
      const cycle = ((t * m.speed + m.phase) % 1.0);
      dummy.position.set(
        m.x + m.driftX * cycle,
        GROUND_WORLD_Y + 0.015 + cycle * 0.16,
        m.z + m.driftZ * cycle,
      );
      const sc = m.size * Math.sin(cycle * Math.PI);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      meshRef.current!.setMatrixAt(i, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  if (motes.length === 0) return null;

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, motes.length]} visible={false}>
      <dodecahedronGeometry args={[1, 0]} />
      <meshStandardMaterial ref={matRef} color="#B59B79" transparent opacity={0} roughness={1} depthWrite={false} />
    </instancedMesh>
  );
};

/**
 * Clean, non-occluding glassmorphic soil horizon legend displayed while soil profile is elevated.
 */
export const SoilLayerLegend: React.FC<{
  soilType: Exclude<SoilType, 'unknown'>;
  visible: boolean;
}> = ({ soilType, visible }) => {
  if (!visible) return null;

  const palette = SOIL_COLOR_PROFILES[soilType];
  const layers = [
    { name: `Topsoil (${soilType})`, depth: '0–25 cm', color: palette.topWet },
    { name: 'Subsoil & Roots', depth: '25–65 cm', color: palette.subsoil },
    { name: 'Gravel Substratum', depth: '65–96 cm', color: palette.gravelBed },
  ];

  return (
    <div className="pointer-events-none absolute bottom-24 right-3 z-10 rounded-2xl border border-[#D4A373]/40 bg-[#0F1B15]/88 px-3 py-2 text-[10px] text-[#FEFAE0] shadow-lg backdrop-blur-md">
      <p className="mb-1 text-[9px] font-bold uppercase tracking-wider text-[#D4A373]">
        Soil Cross-Section
      </p>
      <div className="space-y-1">
        {layers.map((layer) => (
          <div key={layer.name} className="flex items-center gap-2 whitespace-nowrap">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm border border-white/25"
              style={{ backgroundColor: layer.color }}
            />
            <span className="font-medium capitalize text-[#FEFAE0]">{layer.name}</span>
            <span className="text-[#9EB8AA]">{layer.depth}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
