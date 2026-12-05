import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface WaterShaderLayerProps {
  footprint: Array<{ x: number; z: number }>;
  y?: number;
  opacity?: number;
  rippleCenters?: Array<{ x: number; z: number }>;
  skyTintHex?: string;
  sunDir?: [number, number, number];
}

const VERTEX_SHADER = `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uSunDir;
  uniform vec3 uSkyTint;
  uniform vec2 uRipples[12];
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    // Gentle organic surface wave + concentric ripples around paddy clumps
    float wave = sin(vWorldPos.x * 8.0 + uTime * 1.4) * cos(vWorldPos.z * 7.0 - uTime * 1.1) * 0.18;
    float rippleRing = 0.0;
    for (int i = 0; i < 12; i++) {
      float d = length(vWorldPos.xz - uRipples[i]);
      float ring = sin(d * 28.0 - uTime * 3.2) * exp(-d * 3.4);
      rippleRing += ring;
    }

    vec3 normal = normalize(vec3(
      (wave + rippleRing * 0.22) * 0.35,
      1.0,
      (cos(vWorldPos.z * 9.0 + uTime * 1.3) * 0.14 + rippleRing * 0.22) * 0.35
    ));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);

    vec3 halfVec = normalize(uSunDir + viewDir);
    float spec = pow(max(dot(normal, halfVec), 0.0), 48.0);

    vec3 deepWater = vec3(0.14, 0.22, 0.18);
    vec3 col = mix(deepWater, uSkyTint, clamp(fresnel * 0.85 + 0.18, 0.0, 1.0));
    col += uSkyTint * (spec * 0.85 + max(rippleRing, 0.0) * 0.16);

    gl_FragColor = vec4(col, uOpacity);
  }
`;

export const WaterShaderLayer: React.FC<WaterShaderLayerProps> = ({
  footprint,
  y = 0.252,
  opacity = 0.72,
  rippleCenters = [],
  skyTintHex = '#DBAD70',
  sunDir = [0.6, 0.55, -0.5],
}) => {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const waterGeo = useMemo(() => {
    const shape = new THREE.Shape();
    footprint.forEach((pt, idx) => {
      // Slightly inset inside earthen bunds
      const ix = pt.x * 0.94;
      const iz = pt.z * 0.94;
      if (idx === 0) shape.moveTo(ix, -iz);
      else shape.lineTo(ix, -iz);
    });
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, [footprint]);

  const uniforms = useMemo(() => {
    const padded: THREE.Vector2[] = [];
    for (let i = 0; i < 12; i++) {
      const c = rippleCenters[i];
      padded.push(c ? new THREE.Vector2(c.x, c.z) : new THREE.Vector2(99, 99));
    }
    const tint = new THREE.Color(skyTintHex);
    return {
      uTime: { value: 0 },
      uOpacity: { value: opacity },
      uSunDir: { value: new THREE.Vector3(sunDir[0], sunDir[1], sunDir[2]).normalize() },
      uSkyTint: { value: tint },
      uRipples: { value: padded },
    };
  }, [opacity, rippleCenters, skyTintHex, sunDir]);

  useFrame(({ clock }) => {
    if (matRef.current) {
      matRef.current.uniforms.uTime.value = clock.getElapsedTime();
    }
  });

  return (
    <mesh geometry={waterGeo} position={[0, y, 0]}>
      <shaderMaterial
        ref={matRef}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        uniforms={uniforms}
        transparent
      />
    </mesh>
  );
};
