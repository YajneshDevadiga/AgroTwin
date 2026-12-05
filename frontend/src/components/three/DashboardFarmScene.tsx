import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Html, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { Eye, Image as ImageIcon, Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import type {
  IrrigationMethod,
  LandShape,
  SoilType,
  SupportedCrop,
} from '@/types/agrotwin';
import { CROP_BLOCK_WEBP, WebGLFallbackBoundary } from './WebGLFallbackBoundary';
import { createSoilStrataMaps, seededRand, SOIL_COLOR_PROFILES } from './soilMaterials';
import {
  buildPlotFootprint,
  createExtrudedTerrainGeometry,
} from './terrainGeometry';
import { WaterShaderLayer } from './WaterShader';
import { RootSystem } from './RootSystem';
import { CropModels } from './CropModels';

export interface DashboardFarmSceneProps {
  crop: SupportedCrop;
  soilType: SoilType;
  irrigationMethod: IrrigationMethod;
  landShape: LandShape;
  hectares?: number;
  dimensions?: { lengthMeters: number; widthMeters: number };
  polygon?: Array<{ x: number; y: number }>;
  growthProgress?: number; // 0.06 (sowing) -> 1.0 (harvest)
  soilMoisturePct?: number;
  stressLevel?: number;
  showSoilSection?: boolean;
  showRoots?: boolean;
  showWater?: boolean;
  showHotspots?: boolean;
  weatherRain?: boolean;
  weatherCloudy?: boolean;
  windSpeedKmh?: number;
  timeOfDay?: 'golden' | 'day' | 'night';
  heightClass?: string;
  enableBenchmarkToggle?: boolean;
}

export interface HotspotInfo {
  id: 'canopy' | 'irrigation' | 'soil';
  title: string;
  subtitle: string;
  position: [number, number, number];
}

const IrrigationSystemVisual: React.FC<{
  method: IrrigationMethod;
  footprint: Array<{ x: number; z: number }>;
  width: number;
  depth: number;
  rainActive: boolean;
}> = ({ method, footprint, width, depth, rainActive }) => {
  const sprayRef = useRef<THREE.Group>(null);
  const rainRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const raindrops = useMemo(
    () =>
      Array.from({ length: 160 }, (_, i) => ({
        x: (seededRand(i * 3 + 1) - 0.5) * width * 0.96,
        z: (seededRand(i * 5 + 2) - 0.5) * depth * 0.96,
        speed: 2.6 + seededRand(i * 7 + 3) * 1.9,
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

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (sprayRef.current) {
      sprayRef.current.rotation.y = t * 1.45;
    }
    if (rainRef.current && (method === 'rainfed' || rainActive)) {
      raindrops.forEach((d, i) => {
        const y = 2.45 - ((t * d.speed + d.offset) % 2.2);
        dummy.position.set(d.x, y, d.z);
        dummy.rotation.set(0, 0, 0.06);
        dummy.updateMatrix();
        rainRef.current!.setMatrixAt(i, dummy.matrix);
      });
      rainRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {(method === 'flood' || method === 'alternate_wetting_drying') && (
        <WaterShaderLayer
          footprint={footprint}
          y={0.252}
          opacity={method === 'flood' ? 0.78 : 0.48}
          rippleCenters={rippleCenters}
        />
      )}

      {method === 'furrow' &&
        [-0.65, -0.22, 0.22, 0.65].map((zNorm, i) => (
          <mesh key={i} position={[0, 0.249, zNorm * (depth * 0.44)]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[width * 0.9, 0.16]} />
            <meshStandardMaterial
              color="#4D7E8A"
              transparent
              opacity={0.76}
              roughness={0.14}
              metalness={0.35}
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
                <sphereGeometry args={[0.02, 8, 8]} />
                <meshStandardMaterial color="#58B0C6" roughness={0.12} metalness={0.35} />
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
            {[-0.55, -0.32, 0.32, 0.55].map((d, idx) => (
              <mesh key={idx} position={[d, -0.09 * Math.abs(d), 0]}>
                <sphereGeometry args={[0.024, 8, 8]} />
                <meshStandardMaterial color="#9BE0F0" transparent opacity={0.78} />
              </mesh>
            ))}
          </group>
        </group>
      )}

      {(method === 'rainfed' || rainActive) && (
        <instancedMesh ref={rainRef} args={[undefined, undefined, raindrops.length]}>
          <cylinderGeometry args={[0.005, 0.005, 0.15, 4]} />
          <meshBasicMaterial color="#A8D8EA" transparent opacity={0.65} />
        </instancedMesh>
      )}
    </group>
  );
};

/**
 * Raised soil ridges & recessed irrigated furrows specifically for Maize plots
 * matching maize-farm.webp.
 */
/**
 * Futuristic holographic telemetry boundary, corner coordinate beacons,
 * and sweeping digital-twin scan plane framing the real agricultural terrain.
 */
const FuturisticTwinOverlay: React.FC<{
  footprint: Array<{ x: number; z: number }>;
  width: number;
  depth: number;
}> = ({ footprint, width, depth }) => {
  const scanRef = useRef<THREE.Mesh>(null);

  const outlineGeo = useMemo(() => {
    const pts = footprint.map((p) => new THREE.Vector3(p.x * 1.035, 0.255, p.z * 1.035));
    if (pts.length > 0) pts.push(pts[0].clone());
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, [footprint]);

  useFrame(({ clock }) => {
    if (scanRef.current) {
      const t = clock.getElapsedTime();
      scanRef.current.position.z = Math.sin(t * 0.65) * (depth * 0.48);
    }
  });

  return (
    <group>
      {/* Glowing golden perimeter boundary ring */}
      <lineLoop geometry={outlineGeo}>
        <lineBasicMaterial color="#D4A373" transparent opacity={0.78} />
      </lineLoop>

      {/* Base digital projection grid plinth */}
      <gridHelper
        args={[Math.max(width, depth) * 1.38, 18, '#D4A373', '#588157']}
        position={[0, -0.76, 0]}
      />

      {/* Corner vertical holographic beacon pillars */}
      {footprint.map((pt, idx) => (
        <group key={idx} position={[pt.x * 1.035, 0.55, pt.z * 1.035]}>
          <mesh>
            <cylinderGeometry args={[0.012, 0.012, 0.95, 6]} />
            <meshBasicMaterial color="#D4A373" transparent opacity={0.5} />
          </mesh>
          <mesh position={[0, 0.48, 0]}>
            <octahedronGeometry args={[0.045, 0]} />
            <meshBasicMaterial color="#FEFAE0" />
          </mesh>
        </group>
      ))}

      {/* Sweeping digital-twin moisture/canopy scan beam */}
      <mesh ref={scanRef} position={[0, 0.68, 0]}>
        <boxGeometry args={[width * 1.04, 0.85, 0.012]} />
        <meshBasicMaterial color="#A3B18A" transparent opacity={0.14} depthWrite={false} />
      </mesh>
    </group>
  );
};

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
  showSoilSection: boolean;
}> = ({ footprint, showSoilSection }) => {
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
        if (showSoilSection && i % 2 === 0) {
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
  }, [footprint, showSoilSection]);

  return (
    <group>
      {grassTufts.map((g, idx) => (
        <mesh key={`g-${idx}`} position={g.pos} rotation={[0.15, g.rot, 0.1]} scale={g.scale}>
          <coneGeometry args={[0.035, 0.095, 5]} />
          <meshStandardMaterial color={idx % 2 === 0 ? '#55803D' : '#6A9748'} roughness={0.82} />
        </mesh>
      ))}
      {pebbles.map((s, idx) => (
        <mesh key={`s-${idx}`} position={s.pos} rotation={[0, s.rot, 0]} scale={s.scale} castShadow>
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color={idx % 2 === 0 ? '#7E786E' : '#645F57'} roughness={0.88} />
        </mesh>
      ))}
    </group>
  );
};

/**
 * Subtle surrounding agricultural valley plane so the cutaway diorama sits
 * within a grounded golden-hour landscape.
 */
const SurroundingLandscape: React.FC = () => (
  <group position={[0, -0.78, 0]}>
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <circleGeometry args={[28, 48]} />
      <meshStandardMaterial color="#273824" roughness={0.95} />
    </mesh>
    {/* Distant soft green farm ridges */}
    {[
      { pos: [-7, 0.25, -10] as [number, number, number], r: 6.5 },
      { pos: [8, 0.35, -11] as [number, number, number], r: 7.5 },
      { pos: [0, 0.2, -13] as [number, number, number], r: 9 },
    ].map((hill, idx) => (
      <mesh key={idx} position={hill.pos} scale={[1.8, 0.22, 1]}>
        <sphereGeometry args={[hill.r, 18, 12]} />
        <meshStandardMaterial color="#344E41" roughness={0.95} />
      </mesh>
    ))}
  </group>
);

export const DashboardFarmScene: React.FC<DashboardFarmSceneProps> = ({
  crop,
  soilType,
  irrigationMethod,
  landShape,
  hectares = 1.82,
  dimensions,
  polygon,
  growthProgress = 0.85,
  soilMoisturePct,
  stressLevel = 0,
  showSoilSection = true,
  showRoots = true,
  showWater = true,
  showHotspots = true,
  weatherRain = false,
  weatherCloudy = false,
  windSpeedKmh = 11,
  timeOfDay = 'golden',
  heightClass = 'h-[440px] sm:h-[520px]',
  enableBenchmarkToggle = true,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const [activeHotspot, setActiveHotspot] = useState<HotspotInfo['id'] | null>(null);
  const [viewMode, setViewMode] = useState<'3d' | 'reference'>('3d');
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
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
    () => createExtrudedTerrainGeometry(plot.footprint, showSoilSection ? 0.96 : 0.22),
    [plot.footprint, showSoilSection],
  );

  const moistureFactor = useMemo(() => {
    if (soilMoisturePct !== undefined) {
      return THREE.MathUtils.clamp(soilMoisturePct / 50, 0.15, 1.0);
    }
    let m = 0.38;
    if (irrigationMethod === 'flood') m = 0.92;
    else if (irrigationMethod === 'alternate_wetting_drying') m = 0.76;
    else if (irrigationMethod === 'furrow' || irrigationMethod === 'drip' || irrigationMethod === 'sprinkler') m = 0.62;
    if (weatherRain) m = Math.min(1, m + 0.22);
    return m;
  }, [soilMoisturePct, irrigationMethod, weatherRain]);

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

  const setCameraPreset = (preset: 'perspective' | 'top' | 'cross_section') => {
    if (!controlsRef.current) return;
    if (preset === 'top') {
      controlsRef.current.object.position.set(0.01, 6.2, 0.01);
      controlsRef.current.target.set(0, 0.15, 0);
    } else if (preset === 'cross_section') {
      controlsRef.current.object.position.set(0, 0.5, 5.1);
      controlsRef.current.target.set(0, -0.05, 0);
    } else {
      controlsRef.current.object.position.set(4.1, 2.35, 4.35);
      controlsRef.current.target.set(0, 0.22, 0);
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
            camera={{ position: [4.1, 2.35, 4.35], fov: 40 }}
            gl={{
              antialias: true,
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: timeOfDay === 'night' ? 0.48 : weatherCloudy ? 0.88 : 1.08,
            }}
          >
            <fog
              attach="fog"
              args={[
                timeOfDay === 'night' ? '#0C1612' : weatherCloudy ? '#425248' : '#2C3A2B',
                9,
                28,
              ]}
            />
            <hemisphereLight
              args={[
                timeOfDay === 'night'
                  ? '#6883A8'
                  : timeOfDay === 'day'
                    ? '#FFF9E8'
                    : weatherCloudy
                      ? '#D6DCD8'
                      : '#FFE3B3',
                '#1D291E',
                timeOfDay === 'night' ? 0.38 : weatherCloudy ? 0.58 : 0.72,
              ]}
            />
            <directionalLight
              position={timeOfDay === 'day' ? [2, 9, 3] : [6.5, 6.2, -5.5]}
              intensity={timeOfDay === 'night' ? 0.55 : weatherCloudy ? 1.05 : 2.35}
              color={timeOfDay === 'night' ? '#9CB4D8' : timeOfDay === 'day' ? '#FFFDF5' : '#FFD38A'}
              castShadow
              shadow-mapSize-width={1024}
              shadow-mapSize-height={1024}
            />
            <directionalLight position={[-4.5, 4.5, 5.2]} intensity={0.75} color="#FFF0D6" />

            <SurroundingLandscape />

            {/* Golden-hour atmospheric sun halo in distant sky */}
            {timeOfDay !== 'night' && (
              <mesh position={[12, 5.2, -16]}>
                <sphereGeometry args={[1.4, 24, 24]} />
                <meshBasicMaterial color={timeOfDay === 'day' ? '#FFF8DC' : '#FFD28A'} />
              </mesh>
            )}

            <group position={[0, -0.06, 0]}>
              {/* Dynamic Extruded Stratified Cutaway Terrain */}
              <mesh geometry={terrainGeo} castShadow receiveShadow>
                <meshStandardMaterial
                  map={strataMap}
                  bumpMap={strataBump}
                  bumpScale={0.025}
                  roughness={moistureFactor > 0.7 ? 0.62 : 0.92}
                />
              </mesh>

              {/* Topsoil cap surface matching polygon */}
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

              {/* Natural Grass Bund Tufts & Protruding 3D Bedrock Pebbles */}
              <PerimeterMicroDetails
                footprint={plot.footprint}
                showSoilSection={showSoilSection}
              />

              {/* Branching 3D Root Network */}
              {showSoilSection && showRoots && (
                <RootSystem
                  crop={crop}
                  footprint={plot.footprint}
                  growthProgress={growthProgress}
                />
              )}

              {/* Water Shader & Irrigation Visuals */}
              {showWater && (
                <IrrigationSystemVisual
                  method={irrigationMethod}
                  footprint={plot.footprint}
                  width={plot.width}
                  depth={plot.depth}
                  rainActive={weatherRain}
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
              />

              {/* Futuristic Digital Twin Holographic Scan Frame & Telemetry Grid */}
              <FuturisticTwinOverlay
                footprint={plot.footprint}
                width={plot.width}
                depth={plot.depth}
              />

              {/* Interactive 3D Hotspots */}
              {showHotspots &&
                hotspots.map((spot) => {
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

            <ContactShadows position={[0, -0.77, 0]} opacity={0.5} scale={9} blur={2.3} far={2.8} />

            <OrbitControls
              ref={controlsRef}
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

      {/* Bottom-Right Camera Presets & Fullscreen Controls */}
      {viewMode === '3d' && (
        <div className="absolute bottom-3 right-3 z-10 flex flex-wrap items-center gap-1.5">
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
            onClick={() => setCameraPreset('cross_section')}
            className="rounded-full border border-[#FEFAE0]/20 bg-[#161E1B]/88 px-2.5 py-1 text-[10px] font-semibold text-[#FEFAE0] backdrop-blur-md hover:bg-[#23312C] cursor-pointer"
          >
            Soil Cutaway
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
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[#FEFAE0]/20 bg-[#161E1B]/88 text-[#FEFAE0] backdrop-blur-md hover:bg-[#23312C] cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden sm:block rounded-full bg-[#161E1B]/85 px-3 py-1 text-[10px] text-[#FEFAE0]/75 backdrop-blur-sm">
        Model-based representation · Vertical soil profile exaggerated for visibility
      </div>
    </div>
  );
};
