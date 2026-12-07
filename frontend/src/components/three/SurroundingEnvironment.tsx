import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer, Sky, Stars } from '@react-three/drei';
import * as THREE from 'three';
import type { FarmSolarLightingState } from '@/hooks/useOpenMeteo';
import { seededRand } from './soilMaterials';

export type RegionalBiome =
  | 'tropical'
  | 'temperate'
  | 'mountainous'
  | 'semi_arid'
  | 'open_agricultural';

export interface SurroundingEnvironmentProps {
  latitude?: number;
  longitude?: number;
  elevationMeters?: number;
  climateZone?: string;
  plotWidth: number;
  plotDepth: number;
  showCanal?: boolean;
  lightingPhase: 'day' | 'golden' | 'night';
  lightingState?: FarmSolarLightingState;
  cloudCoverPct: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
  rainIntensityMm: number;
  humidityPct?: number;
  temperatureC?: number;
  moistureFactor: number;
}

/**
 * Classifies representative surrounding landscape style automatically from farm coordinates,
 * elevation, and live climate signals (representative biome, not a geographic/satellite replica).
 */
export function inferRegionalBiome(
  latitude = 12.52,
  elevationMeters = 200,
  humidityPct = 62,
  rainIntensityMm = 0,
  climateZone = '',
): RegionalBiome {
  const cz = climateZone.toLowerCase();
  if (elevationMeters >= 1050 || cz.includes('alpine') || cz.includes('highland') || cz.includes('mountain')) {
    return 'mountainous';
  }
  const absLat = Math.abs(latitude);
  if (
    cz.includes('arid') ||
    cz.includes('desert') ||
    cz.includes('steppe') ||
    (absLat >= 15 && absLat <= 36 && humidityPct < 44 && rainIntensityMm < 0.2)
  ) {
    return 'semi_arid';
  }
  if (absLat <= 23.5 || cz.includes('tropical') || cz.includes('monsoon')) {
    return 'tropical';
  }
  if (absLat > 23.5 && absLat <= 54 && (elevationMeters >= 240 || humidityPct >= 55)) {
    return 'temperate';
  }
  return 'open_agricultural';
}

interface BiomePalette {
  grassBase: string;
  grassRich: string;
  distantFieldA: string;
  distantFieldB: string;
  distantFieldC: string;
  mountainRock: string;
  mountainPeak: string;
  pathSoil: string;
  foliageA: string;
  foliageB: string;
  trunk: string;
  canalWater: string;
  hillAmp: number;
  mountainAmp: number;
  treeDensity: number;
}

const BIOME_PALETTES: Record<RegionalBiome, BiomePalette> = {
  tropical: {
    grassBase: '#3A5F2E',
    grassRich: '#4E7D38',
    distantFieldA: '#4B8236',
    distantFieldB: '#669440',
    distantFieldC: '#3B5E33',
    mountainRock: '#334B39',
    mountainPeak: '#455F4D',
    pathSoil: '#755B41',
    foliageA: '#2D6930',
    foliageB: '#448238',
    trunk: '#574330',
    canalWater: '#34665E',
    hillAmp: 2.2,
    mountainAmp: 10.5,
    treeDensity: 84,
  },
  temperate: {
    grassBase: '#456334',
    grassRich: '#597D3E',
    distantFieldA: '#648543',
    distantFieldB: '#9E8C4D',
    distantFieldC: '#496839',
    mountainRock: '#435246',
    mountainPeak: '#657268',
    pathSoil: '#7D6A52',
    foliageA: '#355E32',
    foliageB: '#4E753B',
    trunk: '#4C3B2C',
    canalWater: '#3B656F',
    hillAmp: 2.8,
    mountainAmp: 11.5,
    treeDensity: 76,
  },
  mountainous: {
    grassBase: '#435938',
    grassRich: '#516B43',
    distantFieldA: '#546E42',
    distantFieldB: '#6C734B',
    distantFieldC: '#394D35',
    mountainRock: '#4D5255',
    mountainPeak: '#8B908E',
    pathSoil: '#6E6356',
    foliageA: '#254730',
    foliageB: '#325C3C',
    trunk: '#453528',
    canalWater: '#396B78',
    hillAmp: 4.5,
    mountainAmp: 21.0,
    treeDensity: 82,
  },
  semi_arid: {
    grassBase: '#7D7447',
    grassRich: '#948651',
    distantFieldA: '#8D814D',
    distantFieldB: '#AD9458',
    distantFieldC: '#6B5C3E',
    mountainRock: '#7A5E46',
    mountainPeak: '#9B7B5B',
    pathSoil: '#9C805E',
    foliageA: '#586936',
    foliageB: '#707D3F',
    trunk: '#5E4B39',
    canalWater: '#4B6B65',
    hillAmp: 2.4,
    mountainAmp: 11.0,
    treeDensity: 38,
  },
  open_agricultural: {
    grassBase: '#4B6936',
    grassRich: '#60803E',
    distantFieldA: '#708E48',
    distantFieldB: '#B0944E',
    distantFieldC: '#4E6B3C',
    mountainRock: '#4B574B',
    mountainPeak: '#677368',
    pathSoil: '#7F6C54',
    foliageA: '#3C6934',
    foliageB: '#537E3E',
    trunk: '#4F3E2D',
    canalWater: '#3E6B72',
    hillAmp: 1.3,
    mountainAmp: 5.5,
    treeDensity: 54,
  },
};

function noise2D(x: number, z: number): number {
  const s = Math.sin(x * 0.12 + z * 0.08) * Math.cos(x * 0.07 - z * 0.13);
  const c = Math.sin(x * 0.037 - z * 0.041 + 1.4);
  const d = Math.cos(x * 0.21 + z * 0.19 - 0.7) * 0.35;
  return s * 0.5 + c * 0.35 + d * 0.15;
}

function fbm(x: number, z: number): number {
  return noise2D(x, z) * 0.65 + noise2D(x * 2.1 + 13.7, z * 2.1 - 7.3) * 0.35;
}

function sampleTerrainHeight(
  x: number,
  z: number,
  clearanceR: number,
  palette: BiomePalette,
  biome: RegionalBiome,
): number {
  const r = Math.hypot(x, z);
  const baseY = -0.785;
  if (r <= clearanceR) return baseY;

  // Keep front camera corridor (+Z wedge) low so 3D & Soil Cutaway views remain 100% unobstructed
  const frontFactor = z > 1.5 && r < 24 ? THREE.MathUtils.smoothstep(Math.abs(x) / Math.max(z, 1), 0.35, 1.35) : 1.0;

  const ruralBlend = THREE.MathUtils.smoothstep(r, clearanceR, clearanceR + 9.0);
  const hillNoise = (fbm(x * 0.9, z * 0.9) * 0.5 + 0.5) * palette.hillAmp;

  const mtnBlend = THREE.MathUtils.smoothstep(r, 34, 78);
  const ridgeSeed = Math.abs(fbm(x * 0.55 + 21, z * 0.55 - 11));
  const mtnShape = biome === 'semi_arid' ? Math.min(0.68, ridgeSeed) * 1.35 : Math.pow(ridgeSeed, 1.15);
  const mtnHeight = mtnShape * palette.mountainAmp;

  // Slightly depress distant horizon south (+Z) so front camera never gets occluded
  const rearBias = z < 4 ? 1.0 : THREE.MathUtils.smoothstep(r, 26, 62) * 0.7;

  return baseY + (hillNoise * ruralBlend + mtnHeight * mtnBlend * rearBias) * frontFactor;
}

function createCountrysideTextures(
  biome: RegionalBiome,
  palette: BiomePalette,
  wetness: number,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 1024;
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const ctx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = 512;
  bump.height = 512;
  const bCtx = bump.getContext('2d')!;

  const rough = document.createElement('canvas');
  rough.width = 512;
  rough.height = 512;
  const rCtx = rough.getContext('2d')!;

  ctx.fillStyle = palette.grassBase;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 512);
  rCtx.fillStyle = wetness > 0.65 ? '#969696' : '#E2E2E2';
  rCtx.fillRect(0, 0, 512, 512);

  // Patchwork surrounding neighboring agricultural fields outside the central farmstead
  const patches = [
    { x: 60, y: 70, w: 320, h: 240, col: palette.distantFieldA, angle: 0.08 },
    { x: 580, y: 80, w: 360, h: 260, col: palette.distantFieldB, angle: -0.05 },
    { x: 90, y: 650, w: 310, h: 280, col: palette.distantFieldC, angle: -0.09 },
    { x: 640, y: 580, w: 300, h: 310, col: palette.distantFieldA, angle: 0.04 },
    { x: 350, y: 120, w: 210, h: 160, col: palette.grassRich, angle: 0.02 },
  ];

  patches.forEach((p, idx) => {
    ctx.save();
    ctx.translate(p.x + p.w * 0.5, p.y + p.h * 0.5);
    ctx.rotate(p.angle);
    ctx.fillStyle = p.col;
    ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.roundRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h, 24);
    ctx.fill();

    // Subtle furrow / tractor row lines on neighboring crop blocks
    ctx.strokeStyle = idx % 2 === 0 ? 'rgba(20,30,15,0.22)' : 'rgba(255,245,210,0.12)';
    ctx.lineWidth = 3;
    for (let ry = -p.h * 0.45; ry <= p.h * 0.45; ry += 14) {
      ctx.beginPath();
      ctx.moveTo(-p.w * 0.46, ry);
      ctx.lineTo(p.w * 0.46, ry);
      ctx.stroke();
    }
    ctx.restore();
  });

  // Organic grassy variation & earth speckles
  for (let i = 0; i < 4200; i++) {
    const rx = seededRand(i * 3 + 11) * size;
    const ry = seededRand(i * 5 + 17) * size;
    const rad = 2 + seededRand(i * 7 + 19) * 14;
    ctx.fillStyle = i % 3 === 0 ? palette.grassRich : i % 3 === 1 ? palette.grassBase : 'rgba(42,35,22,0.25)';
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(rx, ry, rad, 0, Math.PI * 2);
    ctx.fill();

    bCtx.fillStyle = i % 2 === 0 ? '#999999' : '#6A6A6A';
    bCtx.globalAlpha = 0.28;
    bCtx.beginPath();
    bCtx.arc(rx * 0.5, ry * 0.5, rad * 0.45, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Winding rural earth pathway curving gently outside the plot edge
  ctx.save();
  ctx.globalAlpha = 0.88;
  ctx.strokeStyle = palette.pathSoil;
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 390);
  ctx.bezierCurveTo(280, 355, 680, 350, size, 430);
  ctx.stroke();

  // Subtle wagon/tractor tire tracks & moisture darkening along path
  ctx.strokeStyle = wetness > 0.55 ? 'rgba(28,22,15,0.45)' : 'rgba(60,48,32,0.28)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 385);
  ctx.bezierCurveTo(280, 350, 680, 345, size, 425);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 395);
  ctx.bezierCurveTo(280, 360, 680, 355, size, 435);
  ctx.stroke();
  ctx.restore();

  if (wetness > 0.6) {
    // Low glossy puddle patches on rural track during rainfall
    rCtx.fillStyle = '#2B2B2B';
    for (let i = 0; i < 8; i++) {
      rCtx.beginPath();
      rCtx.ellipse(90 + i * 52, 185 + Math.sin(i * 1.4) * 14, 18, 8, 0.1, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  if (biome === 'semi_arid') {
    // Sunbaked ochre soil cracks & gravel highlights
    ctx.globalAlpha = 0.25;
    ctx.strokeStyle = '#5B452C';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 240; i++) {
      const sx = seededRand(i * 13) * size;
      const sy = seededRand(i * 17) * size;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + (seededRand(i * 19) - 0.5) * 28, sy + (seededRand(i * 23) - 0.5) * 28);
      ctx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bump);
  const roughnessMap = new THREE.CanvasTexture(rough);

  return { map, bumpMap, roughnessMap };
}

/**
 * Instanced organic surrounding countryside trees synchronized with biome & wind vector.
 */
const SurroundingTrees: React.FC<{
  biome: RegionalBiome;
  palette: BiomePalette;
  clearanceR: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
}> = ({ biome, palette, clearanceR, windSpeedKmh, windDirectionDeg }) => {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const crownARef = useRef<THREE.InstancedMesh>(null);
  const crownBRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const trees = useMemo(() => {
    const items: Array<{
      x: number;
      y: number;
      z: number;
      scale: number;
      rotY: number;
      lean: number;
      phase: number;
      isAccent: boolean;
    }> = [];

    const total = palette.treeDensity;
    let seed = 1001;
    let attempts = 0;
    while (items.length < total && attempts < total * 6) {
      attempts += 1;
      seed += 1;
      const angle = seededRand(seed * 3) * Math.PI * 2;
      const rad = clearanceR + 3.4 + Math.pow(seededRand(seed * 7), 0.75) * 34;
      const x = Math.cos(angle) * rad;
      const z = Math.sin(angle) * rad;

      // Never place trees in front camera corridor (+Z wedge looking at field/soil cutaway)
      if (z > 0.8 && Math.abs(x) < Math.max(6.2, z * 0.95)) continue;
      // Keep rural canal bank corridor clear on immediate left
      if (Math.abs(x + clearanceR + 2.2) < 1.3 && Math.abs(z) < 20) continue;

      const y = sampleTerrainHeight(x, z, clearanceR, palette, biome);
      items.push({
        x,
        y,
        z,
        scale: 0.72 + seededRand(seed * 11) * 0.85,
        rotY: seededRand(seed * 13) * Math.PI * 2,
        lean: (seededRand(seed * 17) - 0.5) * 0.14,
        phase: x * 0.4 + z * 0.3,
        isAccent: seededRand(seed * 19) > 0.55,
      });
    }
    return items;
  }, [biome, palette, clearanceR]);

  const windRad = (windDirectionDeg * Math.PI) / 180;
  const windAmp = THREE.MathUtils.clamp(0.015 + windSpeedKmh * 0.0022, 0.015, 0.11);

  useEffect(() => {
    if (!crownARef.current || !crownBRef.current) return;
    const baseCol = new THREE.Color(palette.foliageA);
    const altCol = new THREE.Color(palette.foliageB);
    const col = new THREE.Color();
    trees.forEach((tr, i) => {
      col.copy(tr.isAccent ? altCol : baseCol).offsetHSL(
        (seededRand(i * 23) - 0.5) * 0.04,
        (seededRand(i * 29) - 0.5) * 0.06,
        (seededRand(i * 31) - 0.5) * 0.06,
      );
      crownARef.current!.setColorAt(i, col);
      crownBRef.current!.setColorAt(i, col.clone().multiplyScalar(1.06));
    });
    if (crownARef.current.instanceColor) crownARef.current.instanceColor.needsUpdate = true;
    if (crownBRef.current.instanceColor) crownBRef.current.instanceColor.needsUpdate = true;
  }, [trees, palette]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (!trunkRef.current || !crownARef.current || !crownBRef.current) return;

    const isPine = biome === 'mountainous';
    const isPalm = biome === 'tropical';
    const isAcacia = biome === 'semi_arid';

    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      const gust = Math.sin(t * 1.4 + tr.phase) * windAmp;
      const sx = Math.cos(windRad) * gust;
      const sz = Math.sin(windRad) * gust;
      const h = (isPalm ? 2.4 : isPine ? 2.6 : 1.9) * tr.scale;

      // Trunk
      dummy.position.set(tr.x, tr.y + h * 0.42, tr.z);
      dummy.rotation.set(sz * 0.35 + tr.lean, tr.rotY, -sx * 0.35);
      dummy.scale.set(tr.scale * 0.85, h * 0.85, tr.scale * 0.85);
      dummy.updateMatrix();
      trunkRef.current.setMatrixAt(i, dummy.matrix);

      // Crown Primary
      const cScaleXZ = isAcacia ? tr.scale * 1.45 : isPalm ? tr.scale * 1.2 : tr.scale;
      const cScaleY = isAcacia ? tr.scale * 0.48 : isPalm ? tr.scale * 0.36 : isPine ? tr.scale * 1.45 : tr.scale * 0.92;
      dummy.position.set(tr.x + sx * h * 0.6, tr.y + h * 0.88, tr.z + sz * h * 0.6);
      dummy.rotation.set(sz * 0.85, tr.rotY, -sx * 0.85);
      dummy.scale.set(cScaleXZ, cScaleY, cScaleXZ);
      dummy.updateMatrix();
      crownARef.current.setMatrixAt(i, dummy.matrix);

      // Asymmetric Secondary Canopy Lobe (eliminates repetitive round spheres)
      dummy.position.set(
        tr.x + Math.cos(tr.rotY) * 0.35 * tr.scale + sx * h * 0.55,
        tr.y + h * (isPine ? 1.15 : 0.76),
        tr.z + Math.sin(tr.rotY) * 0.35 * tr.scale + sz * h * 0.55,
      );
      dummy.rotation.set(sz * 0.7, tr.rotY + 0.8, -sx * 0.7);
      dummy.scale.set(cScaleXZ * 0.72, cScaleY * 0.74, cScaleXZ * 0.72);
      dummy.updateMatrix();
      crownBRef.current.setMatrixAt(i, dummy.matrix);
    }

    trunkRef.current.instanceMatrix.needsUpdate = true;
    crownARef.current.instanceMatrix.needsUpdate = true;
    crownBRef.current.instanceMatrix.needsUpdate = true;
  });

  if (trees.length === 0) return null;

  return (
    <group>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, trees.length]} castShadow receiveShadow>
        <cylinderGeometry args={[0.06, 0.12, 1.0, 6]} />
        <meshStandardMaterial color={palette.trunk} roughness={0.92} />
      </instancedMesh>

      <instancedMesh ref={crownARef} args={[undefined, undefined, trees.length]} castShadow receiveShadow>
        {biome === 'mountainous' ? (
          <coneGeometry args={[0.68, 1.45, 7]} />
        ) : (
          <dodecahedronGeometry args={[0.72, 1]} />
        )}
        <meshStandardMaterial roughness={0.84} />
      </instancedMesh>

      <instancedMesh ref={crownBRef} args={[undefined, undefined, trees.length]} castShadow>
        {biome === 'mountainous' ? (
          <coneGeometry args={[0.56, 1.2, 7]} />
        ) : (
          <dodecahedronGeometry args={[0.62, 1]} />
        )}
        <meshStandardMaterial roughness={0.86} />
      </instancedMesh>
    </group>
  );
};

/**
 * Drifting soft cloud clusters driven by live cloudCoverPct & wind velocity vector.
 */
const MovingClouds: React.FC<{
  cloudCoverPct: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
  lightingPhase: 'day' | 'golden' | 'night';
}> = ({ cloudCoverPct, windSpeedKmh, windDirectionDeg, lightingPhase }) => {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const MAX_CLOUDS = 36;

  const cloudData = useMemo(
    () =>
      Array.from({ length: MAX_CLOUDS }, (_, i) => ({
        x: (seededRand(i * 7 + 3) - 0.5) * 140,
        y: 16 + seededRand(i * 11 + 5) * 12,
        z: (seededRand(i * 13 + 7) - 0.5) * 140,
        sx: 4.5 + seededRand(i * 17 + 9) * 7.5,
        sy: 1.2 + seededRand(i * 19 + 11) * 1.4,
        sz: 3.4 + seededRand(i * 23 + 13) * 5.0,
        rotY: seededRand(i * 29 + 15) * Math.PI,
      })),
    [],
  );

  const activeClouds = Math.round(THREE.MathUtils.clamp(cloudCoverPct / 100, 0.08, 1.0) * MAX_CLOUDS);
  const windRad = (windDirectionDeg * Math.PI) / 180;
  const speed = 0.25 + windSpeedKmh * 0.032;

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    const t = clock.getElapsedTime();
    const wrapRange = 150;
    for (let i = 0; i < MAX_CLOUDS; i++) {
      if (i >= activeClouds) {
        dummy.position.set(0, -50, 0);
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.updateMatrix();
        meshRef.current.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const c = cloudData[i];
      const dx = ((((c.x + t * speed * Math.cos(windRad)) % wrapRange) + wrapRange * 1.5) % wrapRange) - wrapRange * 0.5;
      const dz = ((((c.z + t * speed * Math.sin(windRad)) % wrapRange) + wrapRange * 1.5) % wrapRange) - wrapRange * 0.5;
      dummy.position.set(dx, c.y, dz);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(c.sx, c.sy, c.sz);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  const cloudColor =
    lightingPhase === 'night'
      ? '#263447'
      : lightingPhase === 'golden'
        ? cloudCoverPct > 65
          ? '#9FA5A8'
          : '#FFD5A6'
        : cloudCoverPct > 65
          ? '#BCC6C2'
          : '#F7FAF8';

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, MAX_CLOUDS]}>
      <icosahedronGeometry args={[1, 2]} />
      <meshStandardMaterial
        color={cloudColor}
        transparent
        opacity={THREE.MathUtils.clamp(0.28 + (cloudCoverPct / 100) * 0.45, 0.25, 0.72)}
        roughness={0.98}
        depthWrite={false}
      />
    </instancedMesh>
  );
};

export const SurroundingEnvironment: React.FC<SurroundingEnvironmentProps> = ({
  latitude = 12.52,
  elevationMeters = 350,
  climateZone = '',
  plotWidth,
  plotDepth,
  showCanal = true,
  lightingPhase,
  lightingState,
  cloudCoverPct,
  windSpeedKmh,
  windDirectionDeg,
  rainIntensityMm,
  humidityPct = 62,
  moistureFactor,
}) => {
  const biome = useMemo(
    () => inferRegionalBiome(latitude, elevationMeters, humidityPct, rainIntensityMm, climateZone),
    [latitude, elevationMeters, humidityPct, rainIntensityMm, climateZone],
  );
  const palette = BIOME_PALETTES[biome];

  const clearanceR = Math.max(plotWidth, plotDepth) * 0.78 + 2.2;

  const terrainGeometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(176, 176, 108, 108);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const lowCol = new THREE.Color('#FFFFFF');
    const rockCol = new THREE.Color(palette.mountainRock);
    const peakCol = new THREE.Color(palette.mountainPeak);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = sampleTerrainHeight(x, z, clearanceR, palette, biome);
      pos.setY(i, y);

      // Blend altitude into rocky ridgeline / high peak coloration while preserving low grassy UV texture tint
      const hAboveFloor = Math.max(0, y - (-0.785));
      const rockBlend = THREE.MathUtils.smoothstep(hAboveFloor, 2.2, Math.max(4.5, palette.mountainAmp * 0.55));
      const peakBlend = THREE.MathUtils.smoothstep(hAboveFloor, Math.max(5.5, palette.mountainAmp * 0.6), Math.max(8, palette.mountainAmp * 0.92));

      tmpCol.copy(lowCol).lerp(rockCol, rockBlend).lerp(peakCol, peakBlend);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, [clearanceR, palette, biome]);

  const wetness = Math.max(moistureFactor, rainIntensityMm > 0.3 ? 0.85 : 0.25);
  const { map: groundMap, bumpMap: groundBump, roughnessMap: groundRough } = useMemo(() => {
    const maps = createCountrysideTextures(biome, palette, wetness);
    maps.map.repeat.set(6, 6);
    maps.bumpMap.repeat.set(6, 6);
    maps.roughnessMap.repeat.set(6, 6);
    return maps;
  }, [biome, palette, wetness]);

  const sunSkyPos = useMemo<[number, number, number]>(() => {
    const elev = lightingState?.sunElevationDeg ?? (lightingPhase === 'night' ? -15 : lightingPhase === 'golden' ? 11 : 52);
    const az = lightingState?.sunAzimuthDeg ?? (lightingPhase === 'golden' ? 245 : 155);
    const elevRad = THREE.MathUtils.degToRad(Math.max(2, elev));
    const azRad = THREE.MathUtils.degToRad(az);
    return [
      Math.cos(azRad) * Math.cos(elevRad) * 100,
      Math.sin(elevRad) * 100,
      Math.sin(azRad) * Math.cos(elevRad) * 100,
    ];
  }, [lightingState, lightingPhase]);

  const showWaterCanal = showCanal && biome !== 'semi_arid';
  const canalWaterRef = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (canalWaterRef.current) {
      const mat = canalWaterRef.current.material as THREE.MeshStandardMaterial;
      mat.roughness = 0.08 + Math.sin(clock.getElapsedTime() * 1.8) * 0.02;
    }
  });

  return (
    <group>
      {/* Zero-Network Local Procedural HDRI Environment Map for Realistic PBR Reflections */}
      <Environment resolution={128} frames={1}>
        <Lightformer
          form="ring"
          intensity={lightingPhase === 'night' ? 0.25 : 1.6}
          color={lightingPhase === 'night' ? '#6D89B3' : lightingPhase === 'golden' ? '#FFD190' : '#FFF8E8'}
          scale={18}
          position={[0, 12, -10]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={lightingPhase === 'night' ? 0.15 : 0.85}
          color={lightingPhase === 'night' ? '#364A66' : '#CDE0D4'}
          scale={[30, 8, 1]}
          position={[-12, 4, 8]}
          target={[0, 0, 0]}
        />
      </Environment>

      {/* Photorealistic Physical Sky (Daylight/Sunrise/Sunset) OR Starlit Night Sky */}
      {lightingPhase !== 'night' ? (
        <Sky
          distance={4500}
          sunPosition={sunSkyPos}
          turbidity={lightingPhase === 'golden' ? 7.5 : 3.2 + (cloudCoverPct / 100) * 5.0}
          rayleigh={lightingPhase === 'golden' ? 2.6 : 1.15}
          mieCoefficient={0.005 + (cloudCoverPct / 100) * 0.012}
          mieDirectionalG={0.82}
        />
      ) : (
        <Stars radius={95} depth={45} count={1300} factor={2.6} saturation={0.18} fade speed={0.35} />
      )}

      {/* Drifting Volumetric Cloud Deck */}
      <MovingClouds
        cloudCoverPct={cloudCoverPct}
        windSpeedKmh={windSpeedKmh}
        windDirectionDeg={windDirectionDeg}
        lightingPhase={lightingPhase}
      />

      {/* Expansive Countryside Terrain + Distant Hills + Distant Mountain Ranges */}
      <mesh geometry={terrainGeometry} receiveShadow>
        <meshStandardMaterial
          map={groundMap}
          bumpMap={groundBump}
          bumpScale={0.04}
          roughnessMap={groundRough}
          roughness={rainIntensityMm > 0.3 ? 0.48 : 0.92}
          metalness={rainIntensityMm > 0.3 ? 0.1 : 0.02}
          vertexColors
        />
      </mesh>

      {/* Outer Earthen Rural Feeder Canal (Strictly outside field clearance) */}
      {showWaterCanal && (
        <group position={[-clearanceR - 1.85, -0.77, -6]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[1.35, 58]} />
            <meshStandardMaterial color="#4B4333" roughness={0.94} />
          </mesh>
          <mesh ref={canalWaterRef} position={[0, 0.022, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[0.92, 58]} />
            <meshStandardMaterial
              color={palette.canalWater}
              roughness={0.09}
              metalness={0.45}
              transparent
              opacity={0.88}
            />
          </mesh>
        </group>
      )}

      {/* Rain-Responsive Surface Puddles along Rural Edge Road */}
      {(rainIntensityMm > 0.4 || moistureFactor > 0.88) && (
        <group position={[0, -0.768, -clearanceR - 1.1]}>
          {[-3.2, 0.6, 4.4].map((px, idx) => (
            <mesh key={idx} position={[px, 0, Math.sin(idx * 2) * 0.4]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.68 + (idx % 2) * 0.25, 18]} />
              <meshStandardMaterial color="#58707A" roughness={0.06} metalness={0.48} transparent opacity={0.82} />
            </mesh>
          ))}
        </group>
      )}

      {/* Wind-Responsive Natural Trees & Biome Woodlots */}
      <SurroundingTrees
        biome={biome}
        palette={palette}
        clearanceR={clearanceR}
        windSpeedKmh={windSpeedKmh}
        windDirectionDeg={windDirectionDeg}
      />

      {/* Subtle Warm Far-Horizon Farmhouse Lights During Nighttime */}
      {lightingPhase === 'night' && (
        <group>
          {[
            [-22, 0.6, -24],
            [24, 0.5, -28],
          ].map((pos, idx) => (
            <mesh key={idx} position={pos as [number, number, number]}>
              <sphereGeometry args={[0.14, 8, 8]} />
              <meshBasicMaterial color="#FFCC73" />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
};
