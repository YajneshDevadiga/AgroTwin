import React, { useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { ContactShadows, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { SupportedCrop } from '@/types/agrotwin';
import { WebGLFallbackBoundary } from './WebGLFallbackBoundary';
import { createSoilStrataMaps } from './soilMaterials';
import { buildPlotFootprint, createExtrudedTerrainGeometry } from './terrainGeometry';
import { WaterShaderLayer } from './WaterShader';
import { RootSystem } from './RootSystem';
import { CropModels } from './CropModels';

interface MiniFarmTerrainProps {
  crop?: SupportedCrop;
  heightClass?: string;
  interactive?: boolean;
  showRoots?: boolean;
  allowZoom?: boolean;
}

export const MiniFarmTerrain: React.FC<MiniFarmTerrainProps> = ({
  crop = 'wheat',
  heightClass = 'h-56',
  interactive = true,
  showRoots = true,
  allowZoom = false,
}) => {
  const plot = useMemo(() => buildPlotFootprint('square', 1.6), []);
  const terrainGeo = useMemo(() => createExtrudedTerrainGeometry(plot.footprint, 0.92), [plot]);
  const { map, bumpMap, topMap } = useMemo(
    () => createSoilStrataMaps('loamy', crop === 'rice' ? 0.9 : 0.48),
    [crop],
  );

  const rippleCenters = useMemo(
    () => [
      { x: -0.6, z: -0.6 },
      { x: 0.2, z: -0.4 },
      { x: -0.2, z: 0.5 },
      { x: 0.65, z: 0.45 },
    ],
    [],
  );

  return (
    <div className={`relative w-full overflow-hidden rounded-2xl ${heightClass}`}>
      <WebGLFallbackBoundary crop={crop}>
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: [4.15, 2.45, 4.25], fov: 40 }}
          gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 }}
        >
          <hemisphereLight args={['#FEFAE0', '#243528', 0.68]} />
          <directionalLight
            position={[5.5, 7.5, 4.2]}
            intensity={2.15}
            color="#FFE4B5"
            castShadow
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
          />
          <directionalLight position={[-4.5, 3, -3.5]} intensity={0.6} color="#A3B18A" />

          <group position={[0, -0.05, 0]}>
            <mesh geometry={terrainGeo} castShadow receiveShadow>
              <meshStandardMaterial map={strataMapCompat(map)} bumpMap={bumpMap} bumpScale={0.025} roughness={0.9} />
            </mesh>

            <mesh position={[0, 0.242, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[plot.width, plot.depth]} />
              <meshStandardMaterial map={topMap} roughness={0.92} />
            </mesh>

            {crop === 'rice' && (
              <WaterShaderLayer footprint={plot.footprint} y={0.252} opacity={0.78} rippleCenters={rippleCenters} />
            )}

            {showRoots && (
              <RootSystem crop={crop} footprint={plot.footprint} growthProgress={0.9} />
            )}

            <CropModels
              crop={crop}
              footprint={plot.footprint}
              width={plot.width}
              depth={plot.depth}
              growthProgress={0.9}
              windSpeedKmh={12}
            />
          </group>

          <ContactShadows position={[0, -0.74, 0]} opacity={0.44} scale={7.2} blur={2.2} far={2.6} />

          {interactive && (
            <OrbitControls
              enablePan={false}
              enableZoom={allowZoom}
              autoRotate
              autoRotateSpeed={0.55}
              minPolarAngle={Math.PI / 5.5}
              maxPolarAngle={Math.PI / 2.22}
              minDistance={3.0}
              maxDistance={6.8}
            />
          )}
        </Canvas>
      </WebGLFallbackBoundary>
    </div>
  );
};

function strataMapCompat(tex: THREE.CanvasTexture): THREE.CanvasTexture {
  return tex;
}
