import * as THREE from 'three';
import type { LandShape } from '@/types/agrotwin';

export interface NormalizedPlot {
  /** Plot width in world units */
  width: number;
  /** Plot depth in world units */
  depth: number;
  /** 2D footprint points in [-w/2..w/2, -d/2..d/2] */
  footprint: Array<{ x: number; z: number }>;
}

/**
 * Converts the farmer's land shape, dimensions, area (hectares), and optional
 * manual polygon into normalized 3D world coordinates while preserving real aspect ratios.
 */
export function buildPlotFootprint(
  landShape: LandShape,
  hectares: number,
  dimensions?: { lengthMeters: number; widthMeters: number },
  polygon?: Array<{ x: number; y: number }>,
): NormalizedPlot {
  const areaScale = THREE.MathUtils.clamp(Math.sqrt(Math.max(0.25, hectares)) * 0.76, 0.88, 1.42);

  if (landShape === 'irregular' && polygon && polygon.length >= 3) {
    // Normalize SVG/canvas [0..300, 0..200] vertices to centered 3D footprint
    const xs = polygon.map((p) => p.x);
    const ys = polygon.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(20, maxX - minX);
    const spanY = Math.max(20, maxY - minY);
    const maxSpan = Math.max(spanX, spanY);
    const targetSpan = 4.65 * areaScale;

    const footprint = polygon.map((p) => ({
      x: ((p.x - (minX + maxX) / 2) / maxSpan) * targetSpan,
      z: ((p.y - (minY + maxY) / 2) / maxSpan) * targetSpan,
    }));

    return {
      width: (spanX / maxSpan) * targetSpan,
      depth: (spanY / maxSpan) * targetSpan,
      footprint,
    };
  }

  let width = 4.25 * areaScale;
  let depth = 4.25 * areaScale;

  if (landShape === 'rectangular') {
    const l = dimensions?.lengthMeters ?? 150;
    const w = dimensions?.widthMeters ?? 100;
    const ratio = THREE.MathUtils.clamp(l / Math.max(10, w), 0.55, 2.0);
    width = 4.15 * areaScale * Math.sqrt(ratio);
    depth = 4.15 * areaScale / Math.sqrt(ratio);
  } else if (landShape === 'irregular') {
    // Default natural irregular field silhouette if polygon not yet drawn
    const w = 2.35 * areaScale;
    const d = 2.05 * areaScale;
    return {
      width: w * 2,
      depth: d * 2,
      footprint: [
        { x: -w, z: -d * 0.85 },
        { x: w * 0.72, z: -d },
        { x: w, z: d * 0.45 },
        { x: w * 0.2, z: d },
        { x: -w * 0.88, z: d * 0.75 },
      ],
    };
  }

  const hw = width / 2;
  const hd = depth / 2;
  return {
    width,
    depth,
    footprint: [
      { x: -hw, z: -hd },
      { x: hw, z: -hd },
      { x: hw, z: hd },
      { x: -hw, z: hd },
    ],
  };
}

/**
 * Ray-casting point-in-polygon check so crops populate irregular boundaries cleanly.
 */
export function isPointInFootprint(
  x: number,
  z: number,
  footprint: Array<{ x: number; z: number }>,
): boolean {
  let inside = false;
  for (let i = 0, j = footprint.length - 1; i < footprint.length; j = i++) {
    const xi = footprint[i].x;
    const zi = footprint[i].z;
    const xj = footprint[j].x;
    const zj = footprint[j].z;
    const intersect =
      zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Builds an extruded 3D cutaway soil geometry matching any square, rectangular,
 * or irregular polygon boundary with clean UV vertical strata mapping.
 */
export function createExtrudedTerrainGeometry(
  footprint: Array<{ x: number; z: number }>,
  height = 0.96,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  footprint.forEach((pt, idx) => {
    // Rotate 2D shape X,-Z so after rotateX(-PI/2) it lands on +X,+Z
    if (idx === 0) shape.moveTo(pt.x, -pt.z);
    else shape.lineTo(pt.x, -pt.z);
  });
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height + 0.24, 0);

  // Remap side-wall UVs cleanly so 4 soil horizons align horizontally from top (+0.24) to bottom
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const topY = 0.24;
  const botY = 0.24 - height;

  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(norm.getY(i));
    if (ny < 0.5) {
      // Side wall: map V from 1.0 (topsoil) down to 0.0 (bedrock), U along perimeter
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const vNorm = THREE.MathUtils.clamp((y - botY) / (topY - botY), 0, 1);
      uv.setXY(i, (x + z) * 0.28, vNorm);
    }
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}
