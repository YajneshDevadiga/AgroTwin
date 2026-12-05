import * as THREE from 'three';
import type { SoilType } from '@/types/agrotwin';

export function seededRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export const SOIL_COLOR_PROFILES: Record<
  SoilType,
  {
    humus: string;
    clayBand: string;
    subsoil: string;
    gravelBed: string;
    topDry: string;
    topWet: string;
  }
> = {
  loamy: {
    humus: '#332216',
    clayBand: '#643E26',
    subsoil: '#8E6743',
    gravelBed: '#3A3B38',
    topDry: '#453020',
    topWet: '#26180E',
  },
  clay: {
    humus: '#4B2B1C',
    clayBand: '#87452B',
    subsoil: '#A86643',
    gravelBed: '#463C38',
    topDry: '#653A26',
    topWet: '#3A1F13',
  },
  sandy: {
    humus: '#6C553A',
    clayBand: '#9C7B52',
    subsoil: '#C2A376',
    gravelBed: '#5A544A',
    topDry: '#8D724E',
    topWet: '#5B462B',
  },
  unknown: {
    humus: '#332216',
    clayBand: '#643E26',
    subsoil: '#8E6743',
    gravelBed: '#3A3B38',
    topDry: '#453020',
    topWet: '#26180E',
  },
};

/**
 * Generates high-detail stratified geological cutaway textures (albedo + bump)
 * with organic horizon undulations, crumb texture, and embedded rounded pebbles
 * in the lower strata matching the approved AgroTwin crop-block references.
 */
export function createSoilStrataMaps(
  soilType: SoilType,
  moistureFactor = 0.5,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; topMap: THREE.CanvasTexture } {
  const pal = SOIL_COLOR_PROFILES[soilType];

  const albedo = document.createElement('canvas');
  albedo.width = 1024;
  albedo.height = 1024;
  const ctx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = 512;
  bump.height = 512;
  const bCtx = bump.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 512);

  const layers = [
    { y: 0, h: 240, color: pal.humus, dark: '#1B110A' },
    { y: 240, h: 270, color: pal.clayBand, dark: '#3E2213' },
    { y: 510, h: 260, color: pal.subsoil, dark: '#61462B' },
    { y: 770, h: 254, color: pal.gravelBed, dark: '#232624' },
  ];

  layers.forEach((layer, idx) => {
    ctx.fillStyle = layer.color;
    ctx.fillRect(0, layer.y, 1024, layer.h);

    // Wavy natural geological horizon boundary
    if (idx > 0) {
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.moveTo(0, layer.y + 24);
      for (let x = 0; x <= 1024; x += 24) {
        const wave = Math.sin(x * 0.018 + idx * 1.9) * 14 + Math.cos(x * 0.05) * 6;
        ctx.lineTo(x, layer.y + wave);
      }
      ctx.lineTo(1024, layer.y + 40);
      ctx.lineTo(0, layer.y + 40);
      ctx.closePath();
      ctx.fill();
    }

    // Crumb pores & mineral flecks
    for (let i = 0; i < 1600; i++) {
      const rx = seededRand(idx * 3000 + i * 3) * 1024;
      const ry = layer.y + seededRand(idx * 3000 + i * 7) * layer.h;
      const rad = 1.2 + seededRand(idx * 3000 + i * 11) * 4.5;
      ctx.fillStyle =
        i % 4 === 0 ? 'rgba(254, 250, 224, 0.08)' : layer.dark;
      ctx.globalAlpha = 0.3 + seededRand(idx * 3000 + i * 13) * 0.45;
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();

      bCtx.fillStyle = i % 2 === 0 ? '#A8A8A8' : '#555555';
      bCtx.globalAlpha = 0.35;
      bCtx.beginPath();
      bCtx.arc(rx * 0.5, ry * 0.5, rad * 0.65, 0, Math.PI * 2);
      bCtx.fill();
    }
    ctx.globalAlpha = 1;
    bCtx.globalAlpha = 1;
  });

  // Moisture gradient darkening near topsoil if wet
  if (moistureFactor > 0.55) {
    const wetGrad = ctx.createLinearGradient(0, 0, 0, 320);
    wetGrad.addColorStop(0, `rgba(12, 10, 8, ${(moistureFactor - 0.5) * 0.55})`);
    wetGrad.addColorStop(1, 'rgba(12, 10, 8, 0)');
    ctx.fillStyle = wetGrad;
    ctx.fillRect(0, 0, 1024, 320);
  }

  // Embedded rounded stones & pebbles in lower subsoil + bedrock (matching wheat-farm.webp & maize-farm.webp)
  for (let i = 0; i < 190; i++) {
    const px = seededRand(9100 + i * 5) * 1024;
    const py = 580 + seededRand(9100 + i * 9) * 425;
    const rx = 6 + seededRand(9100 + i * 13) * 18;
    const ry = rx * (0.62 + seededRand(9100 + i * 17) * 0.3);
    const angle = seededRand(9100 + i * 19) * Math.PI;
    const tone = Math.floor(85 + seededRand(9100 + i * 23) * 70);

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.fillStyle = `rgb(${tone}, ${tone - 4}, ${tone - 10})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20, 14, 9, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    bCtx.save();
    bCtx.translate(px * 0.5, py * 0.5);
    bCtx.rotate(angle);
    bCtx.fillStyle = '#D8D8D8';
    bCtx.beginPath();
    bCtx.ellipse(0, 0, rx * 0.5, ry * 0.5, 0, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.restore();
  }

  // Topsoil surface texture (wet/dry blend)
  const top = document.createElement('canvas');
  top.width = 512;
  top.height = 512;
  const tCtx = top.getContext('2d')!;
  const baseTop = new THREE.Color(pal.topDry).lerp(
    new THREE.Color(pal.topWet),
    THREE.MathUtils.clamp(moistureFactor, 0, 1),
  );
  tCtx.fillStyle = `#${baseTop.getHexString()}`;
  tCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 2400; i++) {
    const rx = seededRand(i * 7 + 1) * 512;
    const ry = seededRand(i * 11 + 3) * 512;
    tCtx.fillStyle = i % 2 === 0 ? 'rgba(18, 12, 8, 0.34)' : 'rgba(170, 138, 102, 0.14)';
    tCtx.fillRect(rx, ry, 2.4, 2.4);
  }

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = THREE.RepeatWrapping;

  const topMap = new THREE.CanvasTexture(top);
  topMap.colorSpace = THREE.SRGBColorSpace;
  topMap.wrapS = THREE.RepeatWrapping;
  topMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap, topMap };
}
