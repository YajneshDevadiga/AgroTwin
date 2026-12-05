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
  windDirectionDeg?: number;
  stressLevel?: number; // water stress 0..1
  temperatureC?: number;
}

/**
 * Generates an arched, tapered botanical leaf blade starting at origin [0,0,0]
 * extending outward along +X and drooping gracefully along -Y with a center midrib V-fold.
 */
function createCurvedLeafGeometry(
  maxWidth: number,
  length: number,
  archHeight: number,
  droopEnd: number,
): THREE.BufferGeometry {
  const segsL = 9;
  const segsW = 2; // 3 vertices across width (left, midrib, right)
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segsL; i++) {
    const t = i / segsL;
    // Narrow collar -> widest around 30% -> sharp leaf tip
    const widthFactor = Math.sin(Math.pow(t, 0.7) * Math.PI) * 0.92 + (1 - t) * 0.14;
    const halfW = maxWidth * 0.5 * Math.max(0.02, widthFactor) * (1 - Math.pow(t, 3) * 0.85);
    const x = Math.pow(t, 0.92) * length;
    const y = Math.sin(t * Math.PI * 0.78) * archHeight - Math.pow(t, 2.2) * droopEnd;

    for (let j = 0; j <= segsW; j++) {
      const s = j / segsW; // 0, 0.5, 1
      const zOff = (s - 0.5) * 2 * halfW;
      const midribFold = Math.abs(s - 0.5) * halfW * 0.28;
      positions.push(x, y + midribFold, zOff);
      uvs.push(s, t);
    }
  }

  const stride = segsW + 1;
  for (let i = 0; i < segsL; i++) {
    for (let j = 0; j < segsW; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates crop-specific botanical grain heads:
 * - Maize: branched top male tassel panicle
 * - Wheat: layered spikelets with slender projecting awn bristles
 * - Rice: curved nodding compound panicle with drooping spikelet branches
 */
function createGrainHeadGeometry(crop: SupportedCrop): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const appendTri = (
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    vFrac = 0.5,
  ) => {
    const base = positions.length / 3;
    positions.push(...p1, ...p2, ...p3);
    uvs.push(0, vFrac, 1, vFrac, 0.5, Math.min(1, vFrac + 0.15));
    indices.push(base, base + 1, base + 2);
  };

  const appendPrism = (
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    tiltX = 0,
    tiltZ = 0,
    vFrac = 0.5,
  ) => {
    const base = positions.length / 3;
    const pts: Array<[number, number, number]> = [
      [0, ry, 0],
      [-rx, 0, -rz],
      [rx, 0, -rz],
      [rx, 0, rz],
      [-rx, 0, rz],
      [0, -ry * 0.6, 0],
    ];
    const cosX = Math.cos(tiltX);
    const sinX = Math.sin(tiltX);
    const cosZ = Math.cos(tiltZ);
    const sinZ = Math.sin(tiltZ);

    pts.forEach(([px, py, pz]) => {
      // Rotate Z then X
      const x1 = px * cosZ - py * sinZ;
      const y1 = px * sinZ + py * cosZ;
      const y2 = y1 * cosX - pz * sinX;
      const z2 = y1 * sinX + pz * cosX;
      positions.push(cx + x1, cy + y2, cz + z2);
      uvs.push(0.5 + px * 4, vFrac);
    });

    const faces = [
      [0, 1, 2],
      [0, 2, 3],
      [0, 3, 4],
      [0, 4, 1],
      [5, 2, 1],
      [5, 3, 2],
      [5, 4, 3],
      [5, 1, 4],
    ];
    faces.forEach(([a, b, c]) => indices.push(base + a, base + b, base + c));
  };

  if (crop === 'maize') {
    // Central tassel spire + 6 spreading primary tassel branches
    appendPrism(0, 0.16, 0, 0.012, 0.14, 0.012, 0, 0, 0.7);
    for (let b = 0; b < 6; b++) {
      const ang = (b / 6) * Math.PI * 2;
      const bx = Math.cos(ang) * 0.055;
      const bz = Math.sin(ang) * 0.055;
      appendPrism(bx, 0.09 + (b % 2) * 0.03, bz, 0.009, 0.105, 0.009, Math.sin(ang) * 0.6, -Math.cos(ang) * 0.6, 0.45);
    }
  } else if (crop === 'wheat') {
    // Stacked distichous wheat spikelets + delicate awns
    for (let s = 0; s < 10; s++) {
      const y = s * 0.018;
      const side = s % 2 === 0 ? 1 : -1;
      appendPrism(side * 0.008, y, 0, 0.015, 0.018, 0.012, 0, -side * 0.25, s / 10);
      // Slender golden awn bristle projecting upward-outward
      appendTri(
        [side * 0.014, y + 0.01, -0.002],
        [side * 0.014, y + 0.01, 0.002],
        [side * 0.032, y + 0.095, 0],
        1.0,
      );
    }
  } else {
    // Rice arching multi-branched nodding panicle loaded with grains
    for (let s = 0; s < 12; s++) {
      const frac = s / 11;
      const px = Math.pow(frac, 1.35) * 0.12;
      const py = Math.sin(frac * Math.PI * 0.72) * 0.09 - Math.pow(frac, 2.0) * 0.11;
      const pz = Math.sin(s * 2.1) * 0.022;
      appendPrism(px, py, pz, 0.011, 0.016, 0.009, 0.45, -0.55 - frac * 0.6, frac);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createBotanicalLeafTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, 128, 256);

  // Parallel chlorophyll venation + pale center midrib
  ctx.fillStyle = '#EAFFEE';
  ctx.fillRect(60, 0, 8, 256);
  ctx.strokeStyle = 'rgba(0, 35, 10, 0.16)';
  ctx.lineWidth = 2;
  for (let x = 10; x < 120; x += 12) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMaizeKernelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#F2B830';
  ctx.fillRect(0, 0, 128, 256);

  // Tightly staggered maize kernel rows
  for (let row = 0; row < 24; row++) {
    const y = row * 10.6;
    const shift = (row % 2) * 5;
    for (let col = 0; col < 14; col++) {
      const x = ((col * 10 + shift) % 128);
      ctx.fillStyle = (row + col) % 3 === 0 ? '#FFD65A' : '#E59F1C';
      ctx.beginPath();
      ctx.roundRect(x, y + 1, 8, 8, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(130, 75, 8, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-density multi-part instanced botanical crop canopy for Rice, Wheat, and Maize.
 * Uses GPU-instanced curved tapered leaf blades, multi-branched panicles/tassels/spikes,
 * golden kernel-textured maize cobs with green husk bracts, directional wind vectors,
 * and visual drought/thermal stress response.
 */
export const CropModels: React.FC<CropModelsProps> = ({
  crop,
  footprint,
  width,
  depth,
  growthProgress,
  windSpeedKmh = 10,
  windDirectionDeg = 220,
  stressLevel = 0,
  temperatureC = 26,
}) => {
  const stalkRef = useRef<THREE.InstancedMesh>(null);
  const leafARef = useRef<THREE.InstancedMesh>(null);
  const leafBRef = useRef<THREE.InstancedMesh>(null);
  const leafCRef = useRef<THREE.InstancedMesh>(null);
  const leafDRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const cobRef = useRef<THREE.InstancedMesh>(null);
  const huskRef = useRef<THREE.InstancedMesh>(null);

  const stage = THREE.MathUtils.clamp(growthProgress, 0.06, 1.0);
  const stress = THREE.MathUtils.clamp(stressLevel, 0, 1);
  const heatStress =
    crop === 'wheat'
      ? THREE.MathUtils.clamp((temperatureC - 31) / 8, 0, 1)
      : crop === 'rice'
        ? THREE.MathUtils.clamp((temperatureC - 36) / 7, 0, 1)
        : THREE.MathUtils.clamp((temperatureC - 35) / 7, 0, 1);
  const coldStress =
    crop === 'rice'
      ? THREE.MathUtils.clamp((15 - temperatureC) / 8, 0, 1)
      : crop === 'maize'
        ? THREE.MathUtils.clamp((11 - temperatureC) / 7, 0, 1)
        : THREE.MathUtils.clamp((4 - temperatureC) / 6, 0, 1);

  const windStrength = THREE.MathUtils.clamp(0.03 + windSpeedKmh * 0.0036, 0.03, 0.24);
  const windRad = (windDirectionDeg * Math.PI) / 180;
  const windDirX = Math.cos(windRad);
  const windDirZ = Math.sin(windRad);

  const leafTexture = useMemo(() => createBotanicalLeafTexture(), []);
  const kernelTexture = useMemo(() => createMaizeKernelTexture(), []);

  const leafGeoA = useMemo(
    () =>
      createCurvedLeafGeometry(
        crop === 'maize' ? 0.11 : crop === 'rice' ? 0.03 : 0.024,
        crop === 'maize' ? 0.64 : crop === 'rice' ? 0.44 : 0.3,
        crop === 'maize' ? 0.18 : 0.13,
        (crop === 'maize' ? 0.26 : 0.21) + stress * 0.14,
      ),
    [crop, stress],
  );

  const headGeo = useMemo(() => createGrainHeadGeometry(crop), [crop]);

  const stageColors = useMemo(() => {
    const stressTint = new THREE.Color('#B59A4B');
    const heatScorch = new THREE.Color('#C47F38');
    const chillTint = new THREE.Color('#5A7058');

    let stalk: THREE.Color;
    let leaf: THREE.Color;
    let head: THREE.Color;

    if (crop === 'wheat') {
      const ripe = THREE.MathUtils.smoothstep(stage, 0.52, 0.9);
      stalk = new THREE.Color('#588544').lerp(new THREE.Color('#D5A84A'), ripe);
      leaf = new THREE.Color('#5FA047').lerp(new THREE.Color('#C89F48'), ripe);
      head = new THREE.Color('#95AE56').lerp(new THREE.Color('#EBB94E'), ripe);
    } else if (crop === 'rice') {
      const ripe = THREE.MathUtils.smoothstep(stage, 0.68, 1.0);
      stalk = new THREE.Color('#3F7C32').lerp(new THREE.Color('#8BA645'), ripe);
      leaf = new THREE.Color('#54A336').lerp(new THREE.Color('#9AB24B'), ripe);
      head = new THREE.Color('#B5CC58').lerp(new THREE.Color('#E6C956'), ripe);
    } else {
      const ripe = THREE.MathUtils.smoothstep(stage, 0.78, 1.0);
      stalk = new THREE.Color('#3E792F').lerp(new THREE.Color('#778A43'), ripe);
      leaf = new THREE.Color('#4B9635').lerp(new THREE.Color('#859E46'), ripe);
      head = new THREE.Color('#DFBA62').lerp(new THREE.Color('#C99C4A'), ripe);
    }

    if (stress > 0.05) {
      leaf = leaf.clone().lerp(stressTint, stress * 0.55);
      stalk = stalk.clone().lerp(stressTint, stress * 0.32);
    }
    if (heatStress > 0.05) {
      leaf = leaf.clone().lerp(heatScorch, heatStress * 0.42);
    }
    if (coldStress > 0.05) {
      leaf = leaf.clone().lerp(chillTint, coldStress * 0.35);
    }

    return {
      stalk: `#${stalk.getHexString()}`,
      leaf: `#${leaf.getHexString()}`,
      head: `#${head.getHexString()}`,
    };
  }, [crop, stage, stress, heatStress, coldStress]);

  // Dense plot distribution matching crop planting architecture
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
      const rowStep = 0.33;
      const colStep = 0.33;
      let seed = 100;
      for (let z = minZ + 0.08; z <= maxZ - 0.08; z += rowStep) {
        for (let x = minX + 0.08; x <= maxX - 0.08; x += colStep) {
          if (!isPointInFootprint(x, z, footprint)) continue;
          const tillers = 11;
          for (let t = 0; t < tillers; t++) {
            seed += 1;
            const angle = (t / tillers) * Math.PI * 2 + seededRand(seed) * 0.45;
            const rad = t === 0 ? 0 : 0.025 + seededRand(seed * 3) * 0.05;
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
    crop === 'maize' ? 1.66 * stage : crop === 'wheat' ? 0.92 * stage : 0.84 * stage;
  const showHeads = stage >= 0.42;
  const showCobs = crop === 'maize' && stage >= 0.52;

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (!stalkRef.current || !leafARef.current || !leafBRef.current) return;

    const headScale = showHeads ? THREE.MathUtils.smoothstep(stage, 0.42, 0.8) : 0.001;
    const cobScale = showCobs ? THREE.MathUtils.smoothstep(stage, 0.52, 0.86) : 0.001;
    const wiltAngle = stress * 0.32;

    for (let i = 0; i < instances.length; i++) {
      const p = instances[i];
      const waveArg = t * 2.0 - (p.x * windDirX + p.z * windDirZ) * 1.65 + p.phase * 0.2;
      const gust = Math.sin(waveArg) * windStrength + Math.cos(t * 1.1 + p.phase) * (windStrength * 0.28);
      const swayScale = crop === 'maize' ? 0.45 : 1.0;
      const swayX = windDirX * gust * swayScale;
      const swayZ = windDirZ * gust * swayScale;

      const h = baseHeight * p.hScale;
      const topOffX = swayX * h * 0.42;
      const topOffZ = swayZ * h * 0.42;

      // Stalk
      dummy.position.set(p.x + topOffX * 0.45, p.surfaceY + h * 0.48, p.z + topOffZ * 0.45);
      dummy.rotation.set(swayZ, p.rotY, -swayX);
      dummy.scale.set(1, p.hScale * stage, 1);
      dummy.updateMatrix();
      stalkRef.current.setMatrixAt(i, dummy.matrix);

      // Curved Leaf Blades emanating from stem nodes at staggered heights & phyllotaxis angles
      const leafS = Math.max(0.24, stage);
      const setLeaf = (mesh: THREE.InstancedMesh, hFrac: number, yaw: number, pitchOffset: number, sMul: number) => {
        dummy.position.set(
          p.x + topOffX * hFrac,
          p.surfaceY + h * hFrac,
          p.z + topOffZ * hFrac,
        );
        dummy.rotation.set(
          swayZ * 0.7,
          yaw,
          -wiltAngle - pitchOffset - swayX * 0.65,
        );
        dummy.scale.set(leafS * sMul, leafS * sMul, leafS * sMul);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      };

      setLeaf(leafARef.current, 0.38, p.rotY, 0.06, 1.0);
      setLeaf(leafBRef.current, 0.54, p.rotY + Math.PI * 0.95, 0.08, 0.95);
      if (leafCRef.current) {
        setLeaf(leafCRef.current, 0.68, p.rotY + Math.PI * 0.48, 0.14, 0.88);
      }
      if (leafDRef.current) {
        setLeaf(leafDRef.current, 0.82, p.rotY + Math.PI * 1.48, 0.2, 0.76);
      }

      // Botanical grain head / nodding rice panicle / wheat spike with awns / branched maize tassel
      if (headRef.current) {
        const nod = crop === 'maize' ? 0.04 : crop === 'rice' ? 0.32 : 0.18;
        dummy.position.set(
          p.x + topOffX,
          p.surfaceY + h * 0.96,
          p.z + topOffZ,
        );
        dummy.rotation.set(swayZ + nod * 0.35, p.rotY, -swayX - nod);
        dummy.scale.set(headScale, headScale, headScale);
        dummy.updateMatrix();
        headRef.current.setMatrixAt(i, dummy.matrix);
      }

      // Maize kernel cob + green protective husk bract
      if (cobRef.current && crop === 'maize') {
        const cx = p.x + Math.cos(p.rotY + 0.5) * 0.046 + topOffX * 0.55;
        const cy = p.surfaceY + h * 0.54;
        const cz = p.z - Math.sin(p.rotY + 0.5) * 0.046 + topOffZ * 0.55;
        dummy.position.set(cx, cy, cz);
        dummy.rotation.set(0.28 + swayZ * 0.4, p.rotY + 0.5, -0.34 - swayX * 0.4);
        dummy.scale.set(cobScale, cobScale, cobScale);
        dummy.updateMatrix();
        cobRef.current.setMatrixAt(i, dummy.matrix);

        if (huskRef.current) {
          dummy.position.set(cx, cy - 0.032 * cobScale, cz);
          dummy.scale.set(cobScale * 1.15, cobScale * 0.78, cobScale * 1.15);
          dummy.updateMatrix();
          huskRef.current.setMatrixAt(i, dummy.matrix);
        }
      }
    }

    stalkRef.current.instanceMatrix.needsUpdate = true;
    leafARef.current.instanceMatrix.needsUpdate = true;
    leafBRef.current.instanceMatrix.needsUpdate = true;
    if (leafCRef.current) leafCRef.current.instanceMatrix.needsUpdate = true;
    if (leafDRef.current) leafDRef.current.instanceMatrix.needsUpdate = true;
    if (headRef.current) headRef.current.instanceMatrix.needsUpdate = true;
    if (cobRef.current && crop === 'maize') cobRef.current.instanceMatrix.needsUpdate = true;
    if (huskRef.current && crop === 'maize') huskRef.current.instanceMatrix.needsUpdate = true;
  });

  if (instances.length === 0) return null;

  const stalkRadius = crop === 'maize' ? 0.036 : crop === 'rice' ? 0.012 : 0.01;

  return (
    <group>
      <instancedMesh
        key={`${crop}-stalk-${instances.length}`}
        ref={stalkRef}
        args={[undefined, undefined, instances.length]}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[stalkRadius * 0.55, stalkRadius, baseHeight / Math.max(stage, 0.1), 7]} />
        <meshStandardMaterial color={stageColors.stalk} roughness={0.72} />
      </instancedMesh>

      {[leafARef, leafBRef, leafCRef, leafDRef].map((refObj, idx) => (
        <instancedMesh
          key={`${crop}-leaf-${idx}-${instances.length}`}
          ref={refObj}
          args={[leafGeoA, undefined, instances.length]}
          castShadow
        >
          <meshStandardMaterial
            color={stageColors.leaf}
            map={leafTexture}
            roughness={0.54}
            side={THREE.DoubleSide}
          />
        </instancedMesh>
      ))}

      <instancedMesh
        key={`${crop}-head-${instances.length}`}
        ref={headRef}
        args={[headGeo, undefined, instances.length]}
        castShadow
      >
        <meshStandardMaterial color={stageColors.head} roughness={0.5} side={THREE.DoubleSide} />
      </instancedMesh>

      {crop === 'maize' && (
        <>
          <instancedMesh
            key={`maize-cob-${instances.length}`}
            ref={cobRef}
            args={[undefined, undefined, instances.length]}
            castShadow
          >
            <capsuleGeometry args={[0.048, 0.18, 6, 10]} />
            <meshStandardMaterial map={kernelTexture} color="#FFE282" roughness={0.42} />
          </instancedMesh>
          <instancedMesh
            key={`maize-husk-${instances.length}`}
            ref={huskRef}
            args={[undefined, undefined, instances.length]}
            castShadow
          >
            <cylinderGeometry args={[0.052, 0.042, 0.16, 8, 1, true]} />
            <meshStandardMaterial color="#4D8A38" roughness={0.68} side={THREE.DoubleSide} />
          </instancedMesh>
        </>
      )}
    </group>
  );
};
