import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Html, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { Eye, Image as ImageIcon, Layers, Maximize2, Minimize2, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type {
  IrrigationMethod,
  LandShape,
  SoilType,
  SupportedCrop,
} from '@/types/agrotwin';
import type { FarmSolarLightingState } from '@/hooks/useOpenMeteo';
import { ambientNatureAudio } from '@/utils/ambientSounds';
import { CROP_BLOCK_WEBP, WebGLFallbackBoundary } from './WebGLFallbackBoundary';
import { createSoilStrataMaps, seededRand, SOIL_COLOR_PROFILES } from './soilMaterials';
import {
  buildPlotFootprint,
  createExtrudedTerrainGeometry,
} from './terrainGeometry';
import { WaterShaderLayer } from './WaterShader';
import { RootSystem } from './RootSystem';
import { CropModels } from './CropModels';
import { SurroundingEnvironment } from './SurroundingEnvironment';
import {
  BoundaryScanOverlay,
  ClippedUndergroundGroup,
  EdgeDustParticles,
  ELEVATED_GROUP_Y,
  evaluateRoboticKinematics,
  GROUND_WORLD_Y,
  NATURAL_GROUP_Y,
  SOIL_BLOCK_DEPTH,
  SoilLayerLegend,
  type SoilElevationPhase,
} from './RoboticSoilElevation';

export interface DashboardFarmSceneProps {
  crop: SupportedCrop;
  soilType: SoilType;
  irrigationMethod: IrrigationMethod;
  landShape: LandShape;
  hectares?: number;
  dimensions?: { lengthMeters: number; widthMeters: number };
  polygon?: Array<{ x: number; y: number }>;
  latitude?: number;
  longitude?: number;
  elevationMeters?: number;
  climateZone?: string;
  humidityPct?: number;
  growthProgress?: number; // 0.06 (sowing) -> 1.0 (harvest)
  soilMoisturePct?: number;
  stressLevel?: number;
  aerationStressLevel?: number;
  senescencePct?: number;
  plantHeightFactor?: number;
  cropFailed?: boolean;
  temperatureC?: number;
  pondedDepthMm?: number;
  showSoilSection?: boolean;
  onSoilSectionChange?: (revealed: boolean) => void;
  showRoots?: boolean;
  showWater?: boolean;
  showHotspots?: boolean;
  weatherRain?: boolean;
  rainIntensityMm?: number;
  weatherCloudy?: boolean;
  cloudCoverPct?: number;
  windSpeedKmh?: number;
  windDirectionDeg?: number;
  irrigationActive?: boolean;
  timeOfDay?: 'golden' | 'day' | 'night';
  lightingState?: FarmSolarLightingState;
  heightClass?: string;
  enableBenchmarkToggle?: boolean;
}

export interface HotspotInfo {
  id: 'canopy' | 'irrigation' | 'soil';
  title: string;
  subtitle: string;
  position: [number, number, number];
}

const MAX_RAINDROPS = 420;

const IrrigationSystemVisual: React.FC<{
  method: IrrigationMethod;
  footprint: Array<{ x: number; z: number }>;
  width: number;
  depth: number;
  rainActive: boolean;
  rainIntensityMm: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
  pondedDepthMm: number;
  irrigationActive: boolean;
  skyTintHex: string;
  sunDir: [number, number, number];
}> = ({
  method,
  footprint,
  width,
  depth,
  rainActive,
  rainIntensityMm,
  windSpeedKmh,
  windDirectionDeg,
  pondedDepthMm,
  irrigationActive,
  skyTintHex,
  sunDir,
}) => {
  const sprayRef = useRef<THREE.Group>(null);
  const rainRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const activeDrops = useMemo(() => {
    if (!rainActive && method !== 'rainfed') return 0;
    if (rainIntensityMm > 0) {
      return Math.min(MAX_RAINDROPS, Math.max(85, Math.round(rainIntensityMm * 28)));
    }
    return rainActive ? 220 : 0;
  }, [rainActive, rainIntensityMm, method]);

  const raindrops = useMemo(
    () =>
      Array.from({ length: MAX_RAINDROPS }, (_, i) => ({
        x: (seededRand(i * 3 + 1) - 0.5) * width * 1.04,
        z: (seededRand(i * 5 + 2) - 0.5) * depth * 1.04,
        speed: 2.8 + seededRand(i * 7 + 3) * 2.4,
        offset: seededRand(i * 11 + 4) * 3,
      })),
    [width, depth],
  );

  const rippleCenters = useMemo(() => {
    const pts: Array<{ x: number; z: number }> = [];
    for (let z = -depth * 0.35; z <= depth * 0.35 && pts.length < 12; z += 0.44) {
      for (let x = -width * 0.35; x <= width * 0.35 && pts.length < 12; x += 0.44) {
        pts.push({ x, z });
      }
    }
    return pts;
  }, [width, depth]);

  const windRad = (windDirectionDeg * Math.PI) / 180;
  const slantScale = THREE.MathUtils.clamp(windSpeedKmh / 45, 0.03, 0.36);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (sprayRef.current) {
      sprayRef.current.rotation.y = t * (irrigationActive ? 2.1 : 1.0);
    }
    if (rainRef.current && activeDrops > 0) {
      for (let i = 0; i < MAX_RAINDROPS; i++) {
        if (i >= activeDrops) {
          dummy.position.set(0, -10, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          rainRef.current.setMatrixAt(i, dummy.matrix);
          continue;
        }
        const d = raindrops[i];
        const fallFrac = ((t * d.speed + d.offset) % 2.45) / 2.45;
        const y = 2.65 - fallFrac * 2.42;
        dummy.position.set(
          d.x + Math.cos(windRad) * fallFrac * slantScale * 0.85,
          y,
          d.z + Math.sin(windRad) * fallFrac * slantScale * 0.85,
        );
        dummy.rotation.set(Math.sin(windRad) * slantScale, 0, -Math.cos(windRad) * slantScale);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        rainRef.current.setMatrixAt(i, dummy.matrix);
      }
      rainRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  const showStandingWater =
    method === 'flood' || method === 'alternate_wetting_drying' || pondedDepthMm > 2;
  const waterOpacity =
    method === 'flood' || pondedDepthMm > 25
      ? 0.8
      : pondedDepthMm > 5
        ? 0.56
        : 0.44;
  const waterY = 0.25 + THREE.MathUtils.clamp(pondedDepthMm / 1200, 0, 0.045);

  return (
    <group>
      {showStandingWater && (
        <WaterShaderLayer
          footprint={footprint}
          y={waterY}
          opacity={waterOpacity}
          rippleCenters={rippleCenters}
          skyTintHex={skyTintHex}
          sunDir={sunDir}
        />
      )}

      {method === 'furrow' &&
        [-0.65, -0.22, 0.22, 0.65].map((zNorm, i) => (
          <mesh key={i} position={[0, 0.249, zNorm * (depth * 0.44)]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[width * 0.9, 0.16]} />
            <meshStandardMaterial
              color={irrigationActive ? '#3D8296' : '#4D7E8A'}
              transparent
              opacity={irrigationActive ? 0.86 : 0.64}
              roughness={0.12}
              metalness={0.38}
            />
          </mesh>
        ))}

      {method === 'drip' &&
        [-0.75, -0.25, 0.25, 0.75].map((zNorm, i) => (
          <group key={i} position={[0, 0.254, zNorm * (depth * 0.48)]}>
            <mesh>
              <boxGeometry args={[width * 0.86, 0.014, 0.022]} />
              <meshStandardMaterial color="#1C241E" roughness={0.65} />
            </mesh>
            {[-0.36, -0.18, 0, 0.18, 0.36].map((xNorm, j) => (
              <mesh key={j} position={[xNorm * width, 0.012, 0]}>
                <sphereGeometry args={[irrigationActive ? 0.026 : 0.019, 8, 8]} />
                <meshStandardMaterial
                  color={irrigationActive ? '#75DCFA' : '#58B0C6'}
                  emissive={irrigationActive ? '#267C96' : '#000000'}
                  emissiveIntensity={irrigationActive ? 0.55 : 0}
                  roughness={0.12}
                  metalness={0.35}
                />
              </mesh>
            ))}
          </group>
        ))}

      {method === 'sprinkler' && (
        <group position={[0, 0.25, 0]}>
          <mesh position={[0, 0.34, 0]}>
            <cylinderGeometry args={[0.024, 0.032, 0.68, 8]} />
            <meshStandardMaterial color="#2C382F" metalness={0.45} roughness={0.4} />
          </mesh>
          <group ref={sprayRef} position={[0, 0.68, 0]}>
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.015, 0.015, 0.24, 6]} />
              <meshStandardMaterial color="#D4A373" metalness={0.5} roughness={0.32} />
            </mesh>
            {[-0.65, -0.42, -0.22, 0.22, 0.42, 0.65].map((d, idx) => (
              <mesh key={idx} position={[d, -0.09 * Math.abs(d), 0]}>
                <sphereGeometry args={[irrigationActive ? 0.028 : 0.018, 8, 8]} />
                <meshStandardMaterial
                  color="#9BE0F0"
                  transparent
                  opacity={irrigationActive ? 0.85 : 0.48}
                />
              </mesh>
            ))}
          </group>
        </group>
      )}

      {activeDrops > 0 && (
        <instancedMesh ref={rainRef} args={[undefined, undefined, MAX_RAINDROPS]}>
          <cylinderGeometry args={[0.0045, 0.0045, 0.16, 4]} />
          <meshBasicMaterial color="#AEDDF0" transparent opacity={0.68} />
        </instancedMesh>
      )}
    </group>
  );
};

/**
 * Raised soil ridges & recessed irrigated furrows specifically for Maize plots
 * matching maize-farm.webp.
 */
const MaizeRaisedBeds: React.FC<{
  width: number;
  depth: number;
  soilType: SoilType;
  showWater: boolean;
}> = ({ width, depth, soilType, showWater }) => {
  const rows = useMemo(() => {
    const zs: number[] = [];
    const minZ = -depth / 2 + 0.14;
    const maxZ = depth / 2 - 0.14;
    for (let z = minZ; z <= maxZ; z += 0.54) {
      zs.push(z);
    }
    return zs;
  }, [depth]);

  const ridgeColor = SOIL_COLOR_PROFILES[soilType].topDry;

  return (
    <group>
      {rows.map((z, idx) => (
        <group key={idx}>
          <mesh position={[0, 0.285, z]} castShadow receiveShadow>
            <boxGeometry args={[width * 0.94, 0.09, 0.32]} />
            <meshStandardMaterial color={ridgeColor} roughness={0.94} />
          </mesh>
          {showWater && idx < rows.length - 1 && (
            <mesh position={[0, 0.254, z + 0.27]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[width * 0.92, 0.22]} />
              <meshStandardMaterial
                color="#5B766B"
                transparent
                opacity={0.82}
                roughness={0.1}
                metalness={0.38}
              />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
};

/**
 * Adds organic grass tufts along the soil cutaway rim & 3D river pebbles protruding
 * from the lower gravel bedrock stratum for photographic realism.
 */
const PerimeterMicroDetails: React.FC<{
  footprint: Array<{ x: number; z: number }>;
}> = ({ footprint }) => {
  const { grassTufts, pebbles } = useMemo(() => {
    const tufts: Array<{ pos: [number, number, number]; rot: number; scale: number }> = [];
    const stones: Array<{ pos: [number, number, number]; scale: [number, number, number]; rot: number }> = [];

    for (let e = 0; e < footprint.length; e++) {
      const a = footprint[e];
      const b = footprint[(e + 1) % footprint.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const count = Math.max(4, Math.floor(len * 4.5));
      for (let i = 0; i < count; i++) {
        const t = (i + seededRand(e * 100 + i)) / count;
        const x = THREE.MathUtils.lerp(a.x, b.x, t);
        const z = THREE.MathUtils.lerp(a.z, b.z, t);
        tufts.push({
          pos: [x * 0.97, 0.255, z * 0.97],
          rot: seededRand(e * 200 + i * 3) * Math.PI * 2,
          scale: 0.7 + seededRand(e * 200 + i * 5) * 0.7,
        });
        if (i % 2 === 0) {
          const yDepth = -0.35 - seededRand(e * 300 + i * 7) * 0.34;
          stones.push({
            pos: [x * 1.004, yDepth, z * 1.004],
            scale: [
              0.045 + seededRand(e * 300 + i * 11) * 0.04,
              0.032 + seededRand(e * 300 + i * 13) * 0.025,
              0.042 + seededRand(e * 300 + i * 17) * 0.035,
            ],
            rot: seededRand(e * 300 + i * 19) * Math.PI,
          });
        }
      }
    }
    return { grassTufts: tufts, pebbles: stones };
  }, [footprint]);

  return (
    <group>
      {grassTufts.map((g, idx) => (
        <mesh key={`g-${idx}`} position={g.pos} rotation={[0.15, g.rot, 0.1]} scale={g.scale}>
          <coneGeometry args={[0.035, 0.095, 5]} />
          <meshStandardMaterial color={idx % 2 === 0 ? '#55803D' : '#6A9748'} roughness={0.82} />
        </mesh>
      ))}
      <ClippedUndergroundGroup refreshKey={pebbles.length}>
        {pebbles.map((s, idx) => (
          <mesh key={`s-${idx}`} position={s.pos} rotation={[0, s.rot, 0]} scale={s.scale} castShadow>
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial color={idx % 2 === 0 ? '#7E786E' : '#645F57'} roughness={0.88} />
          </mesh>
        ))}
      </ClippedUndergroundGroup>
    </group>
  );
};

interface RoboticRigControllerProps {
  phase: SoilElevationPhase;
  reducedMotion: boolean;
  fieldGroupRef: React.RefObject<THREE.Group | null>;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  scanOpacityRef: React.MutableRefObject<number>;
  dustOpacityRef: React.MutableRefObject<number>;
  progressBarRef: React.RefObject<HTMLDivElement | null>;
  onComplete: (nextPhase: 'elevated' | 'natural') => void;
}

const RoboticRigController: React.FC<RoboticRigControllerProps> = ({
  phase,
  reducedMotion,
  fieldGroupRef,
  controlsRef,
  scanOpacityRef,
  dustOpacityRef,
  progressBarRef,
  onComplete,
}) => {
  const startTimeMsRef = useRef<number | null>(null);
  const completedPhaseRef = useRef<SoilElevationPhase | null>(null);
  const prevTargetYRef = useRef<number>(-0.46);

  useEffect(() => {
    startTimeMsRef.current =
      phase === 'elevating' || phase === 'lowering' ? performance.now() : null;
    completedPhaseRef.current = null;
    if (phase === 'natural') {
      if (fieldGroupRef.current) fieldGroupRef.current.position.y = NATURAL_GROUP_Y;
      scanOpacityRef.current = 0;
      dustOpacityRef.current = 0;
      prevTargetYRef.current = -0.46;
      if (progressBarRef.current) progressBarRef.current.style.width = '0%';
    } else if (phase === 'elevated') {
      if (fieldGroupRef.current) fieldGroupRef.current.position.y = ELEVATED_GROUP_Y;
      scanOpacityRef.current = 0;
      dustOpacityRef.current = 0;
      prevTargetYRef.current = -0.05;
      if (progressBarRef.current) progressBarRef.current.style.width = '0%';
    }
  }, [phase, fieldGroupRef, scanOpacityRef, dustOpacityRef, progressBarRef]);

  useFrame(() => {
    if (phase !== 'elevating' && phase !== 'lowering') return;

    const durationSec = reducedMotion ? 0.25 : 3.0;
    const startMs = startTimeMsRef.current ?? performance.now();
    const elapsedSec = (performance.now() - startMs) / 1000;
    const tNorm = Math.min(1, Math.max(0, elapsedSec / durationSec));
    const direction = phase === 'elevating' ? 'up' : 'down';
    const snap = evaluateRoboticKinematics(tNorm, direction);

    if (fieldGroupRef.current) {
      fieldGroupRef.current.position.y = THREE.MathUtils.lerp(
        NATURAL_GROUP_Y,
        ELEVATED_GROUP_Y,
        snap.liftFraction,
      );
    }

    scanOpacityRef.current = reducedMotion ? 0 : snap.scanOpacity;
    dustOpacityRef.current = reducedMotion ? 0 : snap.dustOpacity;

    if (progressBarRef.current) {
      progressBarRef.current.style.width = `${Math.round(snap.transitionProgress * 100)}%`;
    }

    if (controlsRef.current) {
      const desiredTargetY = THREE.MathUtils.lerp(-0.46, -0.05, snap.liftFraction);
      const dy = desiredTargetY - prevTargetYRef.current;
      if (Math.abs(dy) > 1e-5) {
        controlsRef.current.target.y += dy;
        controlsRef.current.object.position.y += dy * 0.62;
        controlsRef.current.update();
        prevTargetYRef.current = desiredTargetY;
      }
    }

    if (tNorm >= 1 && completedPhaseRef.current !== phase) {
      completedPhaseRef.current = phase;
      onComplete(phase === 'elevating' ? 'elevated' : 'natural');
    }
  });

  return null;
};

/**
 * Subtle surrounding agricultural valley plane so the cutaway diorama sits
 * within a grounded golden-hour landscape.
 */
export const DashboardFarmScene: React.FC<DashboardFarmSceneProps> = ({
  crop,
  soilType,
  irrigationMethod,
  landShape,
  hectares = 1.82,
  dimensions,
  polygon,
  latitude = 12.52,
  longitude = 76.89,
  elevationMeters = 350,
  climateZone = '',
  humidityPct = 62,
  growthProgress = 0.85,
  soilMoisturePct,
  stressLevel = 0,
  aerationStressLevel = 0,
  senescencePct = 0,
  plantHeightFactor,
  cropFailed = false,
  temperatureC = 26,
  pondedDepthMm = 0,
  showSoilSection = false,
  onSoilSectionChange,
  showRoots = true,
  showWater = true,
  showHotspots = true,
  weatherRain = false,
  rainIntensityMm = 0,
  weatherCloudy = false,
  cloudCoverPct,
  windSpeedKmh = 11,
  windDirectionDeg = 220,
  irrigationActive = false,
  timeOfDay = 'golden',
  lightingState,
  heightClass = 'h-[440px] sm:h-[520px]',
  enableBenchmarkToggle = true,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const fieldGroupRef = useRef<THREE.Group | null>(null);
  const scanOpacityRef = useRef(0);
  const dustOpacityRef = useRef(0);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const [activeHotspot, setActiveHotspot] = useState<HotspotInfo['id'] | null>(null);
  const [viewMode, setViewMode] = useState<'3d' | 'reference'>('3d');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [soilPhase, setSoilPhase] = useState<SoilElevationPhase>(() =>
    showSoilSection ? 'elevated' : 'natural',
  );
  const reducedMotion = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const startElevationTransition = (targetReveal: boolean) => {
    setSoilPhase((curr) => {
      if (curr === 'elevating' || curr === 'lowering') return curr;
      if (targetReveal && curr === 'natural') {
        if (audioEnabled) {
          ambientNatureAudio.playMechanicalActivation();
          ambientNatureAudio.playHydraulicLift(reducedMotion ? 0.25 : 2.65);
        }
        return 'elevating';
      }
      if (!targetReveal && curr === 'elevated') {
        if (audioEnabled) {
          ambientNatureAudio.playMechanicalActivation();
          ambientNatureAudio.playHydraulicLift(reducedMotion ? 0.25 : 2.65);
        }
        return 'lowering';
      }
      return curr;
    });
  };

  useEffect(() => {
    if (showSoilSection && soilPhase === 'natural') {
      startElevationTransition(true);
    } else if (!showSoilSection && soilPhase === 'elevated') {
      startElevationTransition(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSoilSection]);

  const handleToggleSoilProfile = () => {
    if (soilPhase === 'elevating' || soilPhase === 'lowering') return;
    const nextReveal = soilPhase === 'natural';
    onSoilSectionChange?.(nextReveal);
    startElevationTransition(nextReveal);
  };

  const handleRigComplete = (nextPhase: 'elevated' | 'natural') => {
    setSoilPhase(nextPhase);
    if (audioEnabled) {
      ambientNatureAudio.playMechanicalLock();
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      ambientNatureAudio.stop();
    };
  }, []);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void containerRef.current.requestFullscreen();
    }
  };

  const plot = useMemo(
    () => buildPlotFootprint(landShape, hectares, dimensions, polygon),
    [landShape, hectares, dimensions, polygon],
  );

  const terrainGeo = useMemo(
    () => createExtrudedTerrainGeometry(plot.footprint, SOIL_BLOCK_DEPTH),
    [plot.footprint],
  );

  const effectiveCloudPct =
    cloudCoverPct !== undefined ? THREE.MathUtils.clamp(cloudCoverPct, 0, 100) : weatherCloudy ? 78 : 15;
  const effectivePhase = lightingState?.timeOfDay3D ?? timeOfDay;
  const effectiveRain = weatherRain || rainIntensityMm > 0.2;

  useEffect(() => {
    if (audioEnabled) {
      ambientNatureAudio.update(windSpeedKmh, effectiveRain ? Math.max(rainIntensityMm, 2.5) : 0, effectivePhase !== 'night');
    }
  }, [audioEnabled, windSpeedKmh, effectiveRain, rainIntensityMm, effectivePhase]);

  const toggleAmbientAudio = () => {
    if (audioEnabled) {
      ambientNatureAudio.stop();
      setAudioEnabled(false);
    } else {
      ambientNatureAudio.start(windSpeedKmh, effectiveRain ? Math.max(rainIntensityMm, 2.5) : 0, effectivePhase !== 'night');
      setAudioEnabled(true);
    }
  };

  const moistureFactor = useMemo(() => {
    if (soilMoisturePct !== undefined) {
      return THREE.MathUtils.clamp(soilMoisturePct / 90, 0.15, 1.0);
    }
    let m = 0.38;
    if (irrigationMethod === 'flood') m = 0.92;
    else if (irrigationMethod === 'alternate_wetting_drying') m = 0.76;
    else if (irrigationMethod === 'furrow' || irrigationMethod === 'drip' || irrigationMethod === 'sprinkler') m = 0.62;
    if (effectiveRain) m = Math.min(1, m + 0.22);
    return m;
  }, [soilMoisturePct, irrigationMethod, effectiveRain]);

  const effectiveSoil = soilType === 'unknown' ? 'loamy' : soilType;
  const { map: strataMap, bumpMap: strataBump, topMap } = useMemo(
    () => createSoilStrataMaps(effectiveSoil, moistureFactor),
    [effectiveSoil, moistureFactor],
  );

  const hotspots: HotspotInfo[] = [
    {
      id: 'canopy',
      title: `${crop.charAt(0).toUpperCase() + crop.slice(1)} Canopy & Grain`,
      subtitle: `Stage ${(growthProgress * 100).toFixed(0)}% · Wind ${Math.round(windSpeedKmh)} km/h${
        stressLevel > 0.35 ? ' · Illustrative water stress' : ''
      }`,
      position: [-plot.width * 0.22, 0.98 * Math.max(0.45, growthProgress), plot.depth * 0.1],
    },
    {
      id: 'irrigation',
      title: 'Water & Irrigation Regime',
      subtitle: `${irrigationMethod.replace(/_/g, ' ')} · Moisture ${(moistureFactor * 100).toFixed(0)}% (Model)`,
      position: [plot.width * 0.24, 0.52, plot.depth * 0.22],
    },
    {
      id: 'soil',
      title: `${soilType === 'unknown' ? 'Default Loamy' : soilType} Soil Strata & Roots`,
      subtitle: 'Vertical cutaway exaggerated for educational clarity',
      position: [0, -0.18, plot.depth * 0.5 + 0.06],
    },
  ];

  const atmosphere = useMemo(() => {
    const cloudDim = 1 - (effectiveCloudPct / 100) * 0.56;
    const isNight = effectivePhase === 'night';
    const isGolden = effectivePhase === 'golden';
    const sunElev = lightingState?.sunElevationDeg ?? (isNight ? -18 : isGolden ? 16 : 56);
    const sunAz = lightingState?.sunAzimuthDeg ?? (isGolden ? 245 : 155);

    const elevRad = THREE.MathUtils.degToRad(Math.max(8, sunElev));
    const azRad = THREE.MathUtils.degToRad(sunAz);
    const sunR = 11;
    const sunPos: [number, number, number] = isNight
      ? [-5, 7.5, -7]
      : [
          Math.cos(azRad) * Math.cos(elevRad) * sunR,
          Math.sin(elevRad) * sunR,
          Math.sin(azRad) * Math.cos(elevRad) * sunR,
        ];

    const fogColor = isNight
      ? '#091216'
      : effectiveCloudPct > 65
        ? '#3E4C46'
        : isGolden
          ? '#323A2B'
          : '#2C3F31';
    const skyLight = isNight
      ? '#627FA6'
      : effectiveCloudPct > 65
        ? '#CBD5D0'
        : isGolden
          ? '#FFE0AA'
          : '#FFF8E6';
    const sunColor = isNight
      ? '#A8C2E8'
      : effectiveCloudPct > 65
        ? '#DCE4DF'
        : isGolden
          ? '#FFD084'
          : '#FFFCEB';
    const sunIntensity = isNight ? 0.52 : (isGolden ? 2.15 : 2.55) * cloudDim;
    const hemiIntensity = isNight ? 0.36 : (effectiveCloudPct > 65 ? 0.64 : 0.72);
    const exposure = isNight ? 0.46 : THREE.MathUtils.lerp(1.08, 0.78, effectiveCloudPct / 100);
    const waterTint = isNight ? '#3B516E' : isGolden ? '#E0AD6C' : '#96BFCE';

    return {
      isNight,
      isGolden,
      sunPos,
      sunOrbPos: [sunPos[0] * 1.45, Math.max(2.2, sunPos[1] * 0.9), sunPos[2] * 1.45] as [
        number,
        number,
        number,
      ],
      fogColor,
      skyLight,
      sunColor,
      sunIntensity,
      hemiIntensity,
      exposure,
      waterTint,
      sunDir: [sunPos[0], sunPos[1], sunPos[2]] as [number, number, number],
    };
  }, [effectiveCloudPct, effectivePhase, lightingState]);

  const isSoilElevated = soilPhase === 'elevated';
  const isSoilAnimating = soilPhase === 'elevating' || soilPhase === 'lowering';
  const showSoilHotspot = isSoilElevated;

  const setCameraPreset = (preset: 'perspective' | 'top' | 'side' | 'cross_section') => {
    if (!controlsRef.current) return;
    const yCenter = isSoilElevated || soilPhase === 'elevating' ? -0.05 : -0.46;
    if (preset === 'top') {
      controlsRef.current.object.position.set(0.01, yCenter + 6.0, 0.01);
      controlsRef.current.target.set(0, yCenter, 0);
    } else if (preset === 'side') {
      controlsRef.current.object.position.set(5.4, yCenter + 1.15, 0.01);
      controlsRef.current.target.set(0, yCenter + 0.15, 0);
    } else if (preset === 'cross_section') {
      if (soilPhase === 'natural') {
        handleToggleSoilProfile();
      }
      controlsRef.current.object.position.set(0, 0.45, 5.1);
      controlsRef.current.target.set(0, -0.08, 0);
    } else {
      controlsRef.current.object.position.set(4.1, yCenter + 2.35, 4.35);
      controlsRef.current.target.set(0, yCenter, 0);
    }
    controlsRef.current.update();
  };

  const resetCamera = () => setCameraPreset('perspective');

  return (
    <div
      ref={containerRef}
      className={`relative w-full overflow-hidden rounded-[28px] bg-[#0F1413] ${
        isFullscreen ? 'h-screen rounded-none' : heightClass
      }`}
    >
      {/* WebP Crop Reference Layer (used when Reference Preview toggled or behind WebGL mount) */}
      {viewMode === 'reference' ? (
        <div className="relative h-full w-full">
          <img
            src={CROP_BLOCK_WEBP[crop]}
            alt={`Approved ${crop} crop simulation reference`}
            className="h-full w-full object-cover"
          />
          <div className="absolute bottom-3 left-3 rounded-full bg-[#151D1A]/90 px-3.5 py-1.5 text-[11px] font-semibold text-[#D4A373] border border-[#D4A373]/40 backdrop-blur-md">
            Approved Visual Benchmark ({crop}-farm.webp)
          </div>
        </div>
      ) : (
        <WebGLFallbackBoundary crop={crop}>
          <Canvas
            shadows
            dpr={[1, 2]}
            camera={{ position: [4.1, 1.89, 4.35], fov: 40, far: 4800 }}
            gl={{
              antialias: true,
              localClippingEnabled: true,
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: atmosphere.exposure,
            }}
          >
            <fog
              attach="fog"
              args={[
                atmosphere.fogColor,
                effectiveRain ? 14 : 26,
                effectiveRain ? 54 : 110,
              ]}
            />
            <hemisphereLight args={[atmosphere.skyLight, '#1D291E', atmosphere.hemiIntensity]} />
            <directionalLight
              position={atmosphere.sunPos}
              intensity={atmosphere.sunIntensity}
              color={atmosphere.sunColor}
              castShadow={effectiveCloudPct < 88}
              shadow-mapSize-width={1024}
              shadow-mapSize-height={1024}
            />
            <directionalLight
              position={[-4.5, 4.5, 5.2]}
              intensity={atmosphere.isNight ? 0.25 : 0.68}
              color={atmosphere.isNight ? '#5C779E' : '#FFF0D6'}
            />

            <SurroundingEnvironment
              latitude={latitude}
              longitude={longitude}
              elevationMeters={elevationMeters}
              climateZone={climateZone}
              plotWidth={plot.width}
              plotDepth={plot.depth}
              lightingPhase={effectivePhase}
              lightingState={lightingState}
              cloudCoverPct={effectiveCloudPct}
              windSpeedKmh={windSpeedKmh}
              windDirectionDeg={windDirectionDeg}
              rainIntensityMm={effectiveRain ? Math.max(rainIntensityMm, 2) : 0}
              humidityPct={humidityPct}
              temperatureC={temperatureC}
              moistureFactor={moistureFactor}
            />

            {/* Soft Nighttime Moon Glow (Daytime sky renders physical Sun halo) */}
            {atmosphere.isNight && (
              <mesh position={atmosphere.sunOrbPos}>
                <sphereGeometry args={[1.0, 20, 20]} />
                <meshBasicMaterial color="#DCE9FF" />
              </mesh>
            )}

            {/* Synchronized Robotic Field Rig (Crops + Soil Strata + Roots + Irrigation move as one solid unit) */}
            <RoboticRigController
              phase={soilPhase}
              reducedMotion={reducedMotion}
              fieldGroupRef={fieldGroupRef}
              controlsRef={controlsRef}
              scanOpacityRef={scanOpacityRef}
              dustOpacityRef={dustOpacityRef}
              progressBarRef={progressBarRef}
              onComplete={handleRigComplete}
            />

            <BoundaryScanOverlay
              footprint={plot.footprint}
              opacityRef={scanOpacityRef}
              active={isSoilAnimating}
            />

            <EdgeDustParticles
              footprint={plot.footprint}
              dustRef={dustOpacityRef}
              enabled={isSoilAnimating && moistureFactor < 0.65 && !effectiveRain && !reducedMotion}
            />

            <group ref={fieldGroupRef} position={[0, NATURAL_GROUP_Y, 0]}>
              {/* Dynamic Extruded Stratified Cutaway Terrain (GPU-clipped below countryside ground in Natural Mode) */}
              <ClippedUndergroundGroup refreshKey={terrainGeo.uuid}>
                <mesh geometry={terrainGeo} castShadow receiveShadow>
                  <meshStandardMaterial
                    map={strataMap}
                    bumpMap={strataBump}
                    bumpScale={0.025}
                    roughness={moistureFactor > 0.7 ? 0.62 : 0.92}
                  />
                </mesh>
              </ClippedUndergroundGroup>

              {/* Topsoil cap surface matching polygon (remains flush & unclipped at surface) */}
              <mesh position={[0, 0.242, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
                <shapeGeometry
                  args={[
                    (() => {
                      const s = new THREE.Shape();
                      plot.footprint.forEach((pt, idx) => {
                        if (idx === 0) s.moveTo(pt.x, -pt.z);
                        else s.lineTo(pt.x, -pt.z);
                      });
                      s.closePath();
                      return s;
                    })(),
                  ]}
                />
                <meshStandardMaterial
                  map={topMap}
                  roughness={moistureFactor > 0.7 ? 0.35 : 0.94}
                  metalness={moistureFactor > 0.7 ? 0.14 : 0.02}
                />
              </mesh>

              {/* Maize Raised Beds & Water Furrows */}
              {crop === 'maize' && (
                <MaizeRaisedBeds
                  width={plot.width}
                  depth={plot.depth}
                  soilType={effectiveSoil}
                  showWater={showWater}
                />
              )}

              {/* Natural Grass Bund Tufts & Clipped Protruding 3D Bedrock Pebbles */}
              <PerimeterMicroDetails footprint={plot.footprint} />

              {/* Branching 3D Root Network (clipped underground until elevated) */}
              {showRoots && (
                <ClippedUndergroundGroup refreshKey={`${crop}-${Math.round(growthProgress * 10)}`}>
                  <RootSystem
                    crop={crop}
                    footprint={plot.footprint}
                    growthProgress={growthProgress}
                  />
                </ClippedUndergroundGroup>
              )}

              {/* Water Shader & Irrigation Visuals */}
              {showWater && (
                <IrrigationSystemVisual
                  method={irrigationMethod}
                  footprint={plot.footprint}
                  width={plot.width}
                  depth={plot.depth}
                  rainActive={effectiveRain}
                  rainIntensityMm={rainIntensityMm}
                  windSpeedKmh={windSpeedKmh}
                  windDirectionDeg={windDirectionDeg}
                  pondedDepthMm={pondedDepthMm}
                  irrigationActive={irrigationActive}
                  skyTintHex={atmosphere.waterTint}
                  sunDir={atmosphere.sunDir}
                />
              )}

              {/* Botanical Crop Models */}
              <CropModels
                crop={crop}
                footprint={plot.footprint}
                width={plot.width}
                depth={plot.depth}
                growthProgress={growthProgress}
                windSpeedKmh={windSpeedKmh}
                windDirectionDeg={windDirectionDeg}
                stressLevel={stressLevel}
                aerationStressLevel={aerationStressLevel}
                senescencePct={senescencePct}
                plantHeightFactor={plantHeightFactor}
                cropFailed={cropFailed}
                temperatureC={temperatureC}
              />

              {/* Interactive 3D Hotspots */}
              {showHotspots &&
                hotspots
                  .filter((spot) => spot.id !== 'soil' || showSoilHotspot)
                  .map((spot) => {
                    const isSelected = activeHotspot === spot.id;
                    return (
                      <Html key={spot.id} position={spot.position} center distanceFactor={8}>
                        <div className="relative flex flex-col items-center">
                          <button
                            type="button"
                            onClick={() => setActiveHotspot(isSelected ? null : spot.id)}
                            className={`flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-bold shadow-lg transition-transform hover:scale-110 cursor-pointer ${
                              isSelected
                                ? 'border-[#FEFAE0] bg-[#D4A373] text-[#14251B]'
                                : 'border-[#D4A373] bg-[#141B18]/90 text-[#FEFAE0]'
                            }`}
                            title={spot.title}
                          >
                            +
                          </button>
                          {isSelected && (
                            <div className="mt-1.5 w-48 rounded-xl border border-[#D4A373]/45 bg-[#131917]/95 p-2.5 text-left text-[#FEFAE0] shadow-xl backdrop-blur-md">
                              <p className="text-[11px] font-bold text-[#D4A373]">{spot.title}</p>
                              <p className="mt-0.5 text-[10px] leading-snug text-[#FEFAE0]/85">
                                {spot.subtitle}
                              </p>
                            </div>
                          )}
                        </div>
                      </Html>
                    );
                  })}
            </group>

            <ContactShadows
              key={soilPhase}
              position={[0, GROUND_WORLD_Y + 0.004, 0]}
              opacity={isSoilElevated ? 0.52 : isSoilAnimating ? 0.34 : 0.14}
              scale={9}
              blur={2.3}
              far={2.8}
              frames={1}
              resolution={256}
            />

            <OrbitControls
              ref={controlsRef}
              target={[0, -0.46, 0]}
              enablePan
              enableZoom
              minPolarAngle={Math.PI / 6}
              maxPolarAngle={Math.PI / 2.15}
              minDistance={2.8}
              maxDistance={9.2}
            />
          </Canvas>
        </WebGLFallbackBoundary>
      )}

      {/* Top-Right View Switcher (3D Interactive vs Approved WebP Reference) */}
      {enableBenchmarkToggle && (
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-full border border-[#FEFAE0]/20 bg-[#161E1B]/88 p-1 text-[11px] backdrop-blur-md">
          <button
            type="button"
            onClick={() => setViewMode('3d')}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold cursor-pointer ${
              viewMode === '3d' ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/80'
            }`}
          >
            <Eye className="h-3 w-3" />
            3D Twin
          </button>
          <button
            type="button"
            onClick={() => setViewMode('reference')}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold cursor-pointer ${
              viewMode === 'reference' ? 'bg-[#D4A373] text-[#14251B]' : 'text-[#FEFAE0]/80'
            }`}
          >
            <ImageIcon className="h-3 w-3" />
            Ref Preview
          </button>
        </div>
      )}

      {/* Non-occluding Soil Horizon Legend when Elevated */}
      {viewMode === '3d' && (
        <SoilLayerLegend soilType={effectiveSoil} visible={isSoilElevated} />
      )}

      {/* Bottom-Right Camera Presets & Fullscreen Controls */}
      {viewMode === '3d' && (
        <div className="absolute bottom-3 right-3 z-20 flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setCameraPreset('perspective')}
            className="rounded-full border border-[#FEFAE0]/20 bg-[#161E1B]/88 px-2.5 py-1 text-[10px] font-semibold text-[#FEFAE0] backdrop-blur-md hover:bg-[#23312C] cursor-pointer"
          >
            3D
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset('top')}
            className="rounded-full border border-[#FEFAE0]/20 bg-[#161E1B]/88 px-2.5 py-1 text-[10px] font-semibold text-[#FEFAE0] backdrop-blur-md hover:bg-[#23312C] cursor-pointer"
          >
            Top
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset('side')}
            className="rounded-full border border-[#FEFAE0]/20 bg-[#161E1B]/88 px-2.5 py-1 text-[10px] font-semibold text-[#FEFAE0] backdrop-blur-md hover:bg-[#23312C] cursor-pointer"
          >
            Side
          </button>
          <button
            type="button"
            disabled={isSoilAnimating}
            onClick={handleToggleSoilProfile}
            className={`relative overflow-hidden inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[11px] font-semibold tracking-wide backdrop-blur-md transition-all duration-300 ${
              isSoilAnimating
                ? 'border-[#E9C488] bg-[#133223]/95 text-[#FEFAE0] shadow-[0_0_16px_rgba(212,163,115,0.38)] cursor-wait'
                : isSoilElevated
                  ? 'border-[#D4A373] bg-[#143325]/92 text-[#FFE8C2] hover:border-[#F0C896] hover:shadow-[0_0_18px_rgba(212,163,115,0.32)] cursor-pointer'
                  : 'border-[#D4A373]/75 bg-[#0D2319]/92 text-[#FEFAE0] hover:border-[#E9C488] hover:bg-[#143325]/95 hover:shadow-[0_0_18px_rgba(212,163,115,0.28)] cursor-pointer'
            }`}
          >
            <Layers
              className={`h-3.5 w-3.5 text-[#D4A373] transition-transform duration-500 ${
                isSoilAnimating ? 'animate-pulse -translate-y-0.5' : isSoilElevated ? '-translate-y-0.5' : ''
              }`}
            />
            <span>
              {soilPhase === 'elevating'
                ? 'Elevating Soil Profile...'
                : soilPhase === 'lowering'
                  ? 'Lowering Soil Profile...'
                  : soilPhase === 'elevated'
                    ? 'Restore Natural Field'
                    : 'Reveal Soil Profile'}
            </span>
            <div
              ref={progressBarRef}
              className={`pointer-events-none absolute bottom-0 left-0 h-[2px] bg-gradient-to-r from-[#D4A373] via-[#FEFAE0] to-[#74C69D] transition-opacity ${
                isSoilAnimating ? 'opacity-100' : 'opacity-0'
              }`}
              style={{ width: '0%' }}
            />
          </button>
          <button
            type="button"
            onClick={resetCamera}
            className="inline-flex items-center gap-1 rounded-full border border-[#FEFAE0]/20 bg-[#161E1B]/88 px-2.5 py-1 text-[10px] font-semibold text-[#FEFAE0] backdrop-blur-md hover:bg-[#23312C] cursor-pointer"
          >
            <RotateCcw className="h-3 w-3 text-[#D4A373]" />
            Reset
          </button>
          <button
            type="button"
            onClick={toggleAmbientAudio}
            aria-label={audioEnabled ? 'Mute nature sounds' : 'Enable optional nature sounds'}
            title={audioEnabled ? 'Mute nature sounds' : 'Optional nature sounds'}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-full border backdrop-blur-md cursor-pointer ${
              audioEnabled
                ? 'border-[#D4A373] bg-[#D4A373] text-[#14251B]'
                : 'border-[#FEFAE0]/20 bg-[#161E1B]/88 text-[#FEFAE0] hover:bg-[#23312C]'
            }`}
          >
            {audioEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[#FEFAE0]/20 bg-[#161E1B]/88 text-[#FEFAE0] backdrop-blur-md hover:bg-[#23312C] cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden lg:block max-w-[220px] truncate rounded-full bg-[#161E1B]/85 px-3 py-1 text-[10px] text-[#FEFAE0]/75 backdrop-blur-sm">
        Model-based representation · Soil profile exaggerated
      </div>
    </div>
  );
};
