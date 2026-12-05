import React, { useMemo } from 'react';
import * as THREE from 'three';
import type { SupportedCrop } from '@/types/agrotwin';
import { seededRand } from './soilMaterials';

interface RootSystemProps {
  crop: SupportedCrop;
  footprint: Array<{ x: number; z: number }>;
  growthProgress: number;
}

/**
 * Generates realistic multi-level branching fibrous root networks along the
 * front/side cutaway walls directly beneath crop rows.
 */
export const RootSystem: React.FC<RootSystemProps> = ({
  crop,
  footprint,
  growthProgress,
}) => {
  const rootClusters = useMemo(() => {
    const segments: Array<{
      pos: [number, number, number];
      rot: [number, number, number];
      len: number;
      rTop: number;
      rBot: number;
      tone: string;
    }> = [];

    const depthFactor = THREE.MathUtils.clamp(growthProgress, 0.2, 1.0);
    const maxDepth =
      crop === 'maize' ? 0.56 * depthFactor : crop === 'wheat' ? 0.44 * depthFactor : 0.34 * depthFactor;
    const branchesPerCluster = crop === 'maize' ? 14 : 11;

    // Sample front & right cutaway edges of the polygon footprint
    const edgeIndices = footprint.length >= 2 ? [2, 1, 0] : [0];
    edgeIndices.forEach((edgeIdx) => {
      const a = footprint[edgeIdx % footprint.length];
      const b = footprint[(edgeIdx + 1) % footprint.length];
      if (!a || !b) return;

      const edgeLen = Math.hypot(b.x - a.x, b.z - a.z);
      const clusterCount = Math.max(4, Math.min(8, Math.floor(edgeLen * 2.2)));
      // Outward normal for slight offset outside cutaway face
      const dx = (b.x - a.x) / (edgeLen || 1);
      const dz = (b.z - a.z) / (edgeLen || 1);
      const nx = dz;
      const nz = -dx;

      for (let c = 0; c < clusterCount; c++) {
        const t = (c + 0.5) / clusterCount;
        const cx = THREE.MathUtils.lerp(a.x, b.x, t) + nx * 0.015;
        const cz = THREE.MathUtils.lerp(a.z, b.z, t) + nz * 0.015;

        for (let r = 0; r < branchesPerCluster; r++) {
          const seed = edgeIdx * 500 + c * 40 + r;
          const spread = (seededRand(seed * 3) - 0.5) * 0.72;
          const len = maxDepth * (0.45 + seededRand(seed * 5) * 0.65);
          const ox = cx + dx * (seededRand(seed * 7) - 0.5) * 0.14;
          const oz = cz + dz * (seededRand(seed * 7) - 0.5) * 0.14;
          const yMid = 0.21 - len * 0.48;

          segments.push({
            pos: [ox, yMid, oz],
            rot: [nz * spread * 0.35, 0, -dx * spread * 0.75 + (seededRand(seed * 11) - 0.5) * 0.45],
            len,
            rTop: crop === 'maize' ? 0.0085 : 0.0058,
            rBot: 0.0014,
            tone: r % 3 === 0 ? '#D4A373' : '#EDE0D4',
          });

          // Secondary lateral rootlet
          if (r % 2 === 0 && growthProgress > 0.3) {
            const subLen = len * 0.45;
            segments.push({
              pos: [
                ox + dx * spread * 0.12,
                0.21 - len * 0.58,
                oz + dz * spread * 0.12,
              ],
              rot: [
                (seededRand(seed * 13) - 0.5) * 0.9,
                0,
                (seededRand(seed * 17) - 0.5) * 1.1,
              ],
              len: subLen,
              rTop: 0.0038,
              rBot: 0.0008,
              tone: '#E7D7C5',
            });
          }
        }
      }
    });

    return segments;
  }, [crop, footprint, growthProgress]);

  return (
    <group>
      {rootClusters.map((seg, idx) => (
        <mesh key={idx} position={seg.pos} rotation={seg.rot}>
          <cylinderGeometry args={[seg.rTop, seg.rBot, seg.len, 4]} />
          <meshStandardMaterial color={seg.tone} roughness={0.86} />
        </mesh>
      ))}
    </group>
  );
};
