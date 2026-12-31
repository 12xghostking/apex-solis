import * as THREE from 'three';
import { BuiltTrack } from './tracks';
import { ProceduralTextures } from './textures';

export interface BuiltWorld {
  group: THREE.Group;
  update: (time: number) => void;
  setPitCrewActive: (slot: number, active: boolean, progress: number) => void;
  dispose: () => void;
}

function seeded(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Generates a continuous 3D extruded ribbon BufferGeometry along the track
 * using cross-section offsets (latOffset, yOffset, u).
 */
function buildTrackRibbon(
  track: BuiltTrack,
  profile: Array<{ lat: number; y: number; u: number }>,
  vScale: number,
  filterFn?: (sampleIdx: number) => boolean
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const cols = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const v = (i === n ? track.totalLength : s.s) / vScale;
    const delta = s.halfWidth - track.halfWidth;
    for (let c = 0; c < cols; c++) {
      const p = profile[c];
      // Automatically expand/taper any road/curb/barrier/runoff/AO ribbon along the 4x start funnel!
      const lat = p.lat < -0.001 ? p.lat - delta : p.lat > 0.001 ? p.lat + delta : 0;
      const wx = s.pos.x + s.right.x * lat + s.up.x * p.y;
      const wy = s.pos.y + s.right.y * lat + s.up.y * p.y;
      const wz = s.pos.z + s.right.z * lat + s.up.z * p.y;
      positions.push(wx, wy, wz);
      uvs.push(p.u, v);
    }
  }

  for (let i = 0; i < n; i++) {
    if (filterFn && !filterFn(i)) continue;
    const rowA = i * cols;
    const rowB = (i + 1) * cols;
    for (let c = 0; c < cols - 1; c++) {
      const a = rowA + c;
      const b = rowA + c + 1;
      const d = rowB + c;
      const e = rowB + c + 1;
      indices.push(a, b, e);
      indices.push(a, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSkyDome(track: BuiltTrack): {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
} {
  const pal = track.def.palette;
  const sunDir = new THREE.Vector3(...pal.sunDir).normalize();
  const uniforms: Record<string, THREE.IUniform> = {
    uZenith: { value: new THREE.Color(pal.skyZenith) },
    uMid: { value: new THREE.Color(pal.skyMid) },
    uHorizon: { value: new THREE.Color(pal.skyHorizon) },
    uSunColor: { value: new THREE.Color(pal.sunColor) },
    uSunDir: { value: sunDir },
    uTime: { value: 0 },
    uIsNight: { value: pal.isNight ? 1.0 : 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uIsNight;
      varying vec3 vWorldDir;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash2(i);
        float b = hash2(i + vec2(1.0, 0.0));
        float c = hash2(i + vec2(0.0, 1.0));
        float d = hash2(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.04 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      // Multi-layer Volumetric Cumulus Cloud march with Beer-Lambert sunlight scattering
      vec4 sampleVolumetricClouds(vec3 dir, vec3 sunDir) {
        float h = dir.y;
        if (h <= 0.015) return vec4(0.0);
        float sunDot = max(dot(dir, sunDir), 0.0);
        // Forward-scattering silver-lining phase (Henyey-Greenstein approximation)
        float hg = pow(sunDot, 7.0) * 0.65 + pow(sunDot, 36.0) * 0.85;

        vec3 baseShadow = mix(uZenith * 0.65 + uMid * 0.25, uHorizon * 0.45, 0.42);
        vec3 litTop = mix(vec3(1.0, 0.96, 0.92), uSunColor * 1.15, uIsNight > 0.5 ? 0.25 : 0.42);
        if (uIsNight > 0.5) {
          baseShadow = vec3(0.07, 0.13, 0.22);
          litTop = vec3(0.32, 0.45, 0.64);
        }

        float accumAlpha = 0.0;
        vec3 accumColor = vec3(0.0);
        float horizonFade = smoothstep(0.015, 0.16, h) * (1.0 - smoothstep(0.82, 1.0, h));

        // 5 stacked volumetric slices for true billowing thickness & parallax underside shading
        for (int i = 0; i < 5; i++) {
          float fi = float(i) / 4.0;
          float layerH = 0.16 + fi * 0.065;
          vec2 uv = dir.xz / (h + layerH) * (1.18 - fi * 0.08) + vec2(uTime * (0.007 + fi * 0.0015), uTime * 0.003);
          float n = fbm(uv);
          float detail = fbm(uv * 2.4 + vec2(uTime * 0.004, -uTime * 0.002));
          float shape = n * 0.78 + detail * 0.22;
          float density = smoothstep(0.45 + fi * 0.04, 0.80, shape) * (1.0 - fi * 0.35);

          if (density > 0.01) {
            // Directional light march offset toward sun to carve deep cloud shadows!
            vec2 sunOffset = sunDir.xz * (0.08 + fi * 0.03);
            float shadowSample = fbm(uv + sunOffset);
            float selfShadow = clamp(1.0 - smoothstep(0.44, 0.82, shadowSample) * 0.78, 0.2, 1.0);
            float lightMix = clamp(selfShadow * (0.38 + fi * 0.62) + hg * (1.0 - density * 0.55) * 0.45, 0.0, 1.3);
            vec3 cCol = mix(baseShadow, litTop, clamp(lightMix, 0.0, 1.0));
            cCol += uSunColor * hg * 0.28 * selfShadow;

            float stepA = density * 0.38 * (1.0 - accumAlpha);
            accumColor += cCol * stepA;
            accumAlpha += stepA;
            if (accumAlpha > 0.94) break;
          }
        }

        // High wispy cirrus veil
        vec2 cirrusUv = dir.xz / (h + 0.28) * 2.6 + vec2(-uTime * 0.004, uTime * 0.002);
        float cirrus = smoothstep(0.58, 0.88, fbm(cirrusUv * vec2(1.8, 0.7))) * 0.20 * horizonFade;
        accumColor += mix(uHorizon, litTop, 0.6) * cirrus * (1.0 - accumAlpha);
        accumAlpha = clamp(accumAlpha * horizonFade + cirrus, 0.0, 0.95);

        return vec4(accumColor / max(accumAlpha, 0.001), accumAlpha * (uIsNight > 0.5 ? 0.52 : 0.90));
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sunDir = normalize(uSunDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
        col = mix(col, uZenith, smoothstep(0.22, 0.85, h));

        // Sun glow & crisp disc (balanced so white surfaces don't blow out)
        float sunDot = max(dot(dir, sunDir), 0.0);
        float mie = pow(sunDot, 10.0) * (uIsNight > 0.5 ? 0.14 : 0.28);
        float halo = pow(sunDot, 72.0) * (uIsNight > 0.5 ? 0.25 : 0.48);
        float disc = smoothstep(0.9986, 0.9994, sunDot) * (uIsNight > 0.5 ? 0.75 : 1.15);
        col += uSunColor * (mie + halo + disc);

        // Subtle crisp stars at night (behind clouds!)
        if (uIsNight > 0.5 && dir.y > 0.06) {
          vec2 starUv = floor(dir.xz / (dir.y + 0.25) * 160.0);
          float st = hash2(starUv);
          if (st > 0.9945) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + st * 90.0);
            col += vec3(0.85, 0.92, 1.0) * twinkle * smoothstep(0.06, 0.35, dir.y) * 0.85;
          }
        }

        // Raymarched Volumetric Cumulus Clouds
        vec4 clouds = sampleVolumetricClouds(dir, sunDir);
        col = mix(col, clouds.rgb, clouds.a);

        // Below horizon bounce
        if (dir.y < 0.0) {
          col = mix(uHorizon * 0.72, uZenith * 0.25, clamp(-dir.y * 2.5, 0.0, 1.0));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 20), mat);
  return { mesh, uniforms };
}

function createWaterPlane(track: BuiltTrack): {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
} {
  const pal = track.def.palette;
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uShallow: { value: new THREE.Color(pal.waterColor) },
    uDeep: { value: new THREE.Color(pal.waterDeepColor) },
    uSunColor: { value: new THREE.Color(pal.waterSunColor) },
    uSunDir: { value: new THREE.Vector3(...pal.sunDir).normalize() },
    uFogColor: { value: new THREE.Color(pal.fogColor) },
    uFogDensity: { value: pal.fogDensity },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWave;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w = sin(wp.x * 0.045 + uTime * 1.1) * cos(wp.z * 0.042 - uTime * 0.85) * 0.45;
        w += sin((wp.x + wp.z) * 0.08 + uTime * 1.7) * 0.2;
        wp.y += w;
        vWorldPos = wp.xyz;
        vWave = w;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying float vWave;

      void main() {
        vec3 viewVec = cameraPosition - vWorldPos;
        float dist = length(viewVec);
        vec3 V = viewVec / max(dist, 0.001);

        // Animated ripple normal approximation
        float nx = cos(vWorldPos.x * 0.14 + uTime * 1.4) * 0.09 + sin(vWorldPos.z * 0.23 - uTime * 1.9) * 0.05;
        float nz = sin(vWorldPos.z * 0.16 - uTime * 1.2) * 0.09 + cos(vWorldPos.x * 0.21 + uTime * 1.6) * 0.05;
        vec3 N = normalize(vec3(nx, 1.0, nz));

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        vec3 baseCol = mix(uDeep, uShallow, clamp(0.38 + vWave * 0.45 + fresnel * 0.55, 0.0, 1.0));

        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = pow(max(dot(N, H), 0.0), 110.0) * 1.9;
        float broadSpec = pow(max(dot(N, H), 0.0), 16.0) * 0.28;
        vec3 col = baseCol + uSunColor * (spec + broadSpec);

        // Subtle exponential fog match
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const geo = new THREE.PlaneGeometry(3600, 3600, 80, 80);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = pal.waterLevel;
  return { mesh, uniforms };
}

export function buildWorld(track: BuiltTrack, textures: ProceduralTextures): BuiltWorld {
  const group = new THREE.Group();
  const pal = track.def.palette;
  const hw = track.halfWidth;
  const rw = track.def.runoffWidth;
  const maxLat = track.maxLateral;
  const disposables: Array<{ dispose: () => void }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const pitCrewStates: Array<{
    workers: Array<{ mesh: THREE.Group; restX: number; restZ: number; workX: number; workZ: number; isChief: boolean }>;
    active: boolean;
    progress: number;
  }> = [];

  // --- 1. Sky Dome ---
  const sky = createSkyDome(track);
  group.add(sky.mesh);
  disposables.push(sky.mesh.geometry, sky.mesh.material as THREE.Material);

  // --- 2. Ocean / Water OR Massive Stadium Infield Grass (for Solis 500!) ---
  const water = pal.hasWater ? createWaterPlane(track) : null;
  if (water) {
    group.add(water.mesh);
    disposables.push(water.mesh.geometry, water.mesh.material as THREE.Material);
  } else {
    const grassGeo = trackGeo(new THREE.PlaneGeometry(3400, 3400));
    grassGeo.rotateX(-Math.PI / 2);
    const grassMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.terrainMap,
        roughness: 0.96,
        metalness: 0.0,
      })
    );
    const grass = new THREE.Mesh(grassGeo, grassMat);
    grass.position.y = 4.2;
    grass.receiveShadow = true;
    group.add(grass);
  }

  // --- 3. Sculpted Distant Mountains / Island Ring ---
  const mtnGeo = trackGeo(new THREE.ConeGeometry(1, 1, 7));
  const mtnMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cliffMap,
      bumpMap: textures.cliffBump,
      bumpScale: 0.45,
      color: '#ffffff',
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    })
  );
  const mtnCount = 46;
  const mtns = new THREE.InstancedMesh(mtnGeo, mtnMat, mtnCount);
  const dummy = new THREE.Object3D();
  const snowColor = new THREE.Color(pal.terrainColorB);
  const mtnBaseColor = new THREE.Color(pal.cliffColor);
  for (let i = 0; i < mtnCount; i++) {
    const angle = (i / mtnCount) * Math.PI * 2 + (seeded(i * 3.1) - 0.5) * 0.14;
    const rad = 760 + seeded(i * 7.7) * 520;
    const x = Math.cos(angle) * rad + 220;
    const z = Math.sin(angle) * rad;
    const h = 95 + seeded(i * 11.3) * 185;
    const w = 92 + seeded(i * 5.9) * 125;
    dummy.position.set(x, pal.waterLevel + h * 0.42 - 12, z);
    dummy.rotation.set(0, seeded(i * 2.3) * Math.PI * 2, 0);
    dummy.scale.set(w, h, w * (0.7 + seeded(i * 4.1) * 0.5));
    dummy.updateMatrix();
    mtns.setMatrixAt(i, dummy.matrix);
    const c = mtnBaseColor.clone().lerp(snowColor, track.def.id === 'alpine' ? 0.48 + seeded(i) * 0.35 : 0.12 + seeded(i) * 0.18);
    mtns.setColorAt(i, c);
  }
  mtns.instanceMatrix.needsUpdate = true;
  if (mtns.instanceColor) mtns.instanceColor.needsUpdate = true;
  group.add(mtns);

  // --- 4. Track Road Asphalt Ribbon ---
  const roadProfile = [
    { lat: -hw, y: 0.0, u: 0 },
    { lat: 0, y: 0.025, u: 0.5 }, // subtle crown
    { lat: hw, y: 0.0, u: 1 },
  ];
  const roadGeo = trackGeo(buildTrackRibbon(track, roadProfile, 16));
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.asphaltMap,
      roughnessMap: textures.asphaltRoughness,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.055,
      roughness: 0.85,
      metalness: 0.05,
    })
  );
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // --- 5. Left & Right Rumble Curbs ---
  const curbGeoL = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: -hw - 1.15, y: 0.11, u: 0 },
        { lat: -hw + 0.14, y: 0.055, u: 1 },
      ],
      3.8
    )
  );
  const curbGeoR = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: hw - 0.14, y: 0.055, u: 0 },
        { lat: hw + 1.15, y: 0.11, u: 1 },
      ],
      3.8
    )
  );
  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.curbMap,
      roughness: 0.72,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const curbL = new THREE.Mesh(curbGeoL, curbMat);
  const curbR = new THREE.Mesh(curbGeoR, curbMat);
  curbL.receiveShadow = true;
  curbR.receiveShadow = true;
  group.add(curbL, curbR);

  // --- 6. Runoff Shoulders + Road Underside Skirt ---
  const runoffGeoL = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: -maxLat - 0.6, y: -0.05, u: 0 },
        { lat: -hw - 1.0, y: 0.05, u: 1 },
      ],
      8
    )
  );
  const runoffGeoR = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: hw + 1.0, y: 0.05, u: 0 },
        { lat: maxLat + 0.6, y: -0.05, u: 1 },
      ],
      8
    )
  );
  const runoffMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.runoffMap,
      roughness: 0.95,
      metalness: 0.0,
    })
  );
  const runoffL = new THREE.Mesh(runoffGeoL, runoffMat);
  const runoffR = new THREE.Mesh(runoffGeoR, runoffMat);
  runoffL.receiveShadow = true;
  runoffR.receiveShadow = true;
  group.add(runoffL, runoffR);

  // Road embankment / cliff skirt beneath track so it sits solidly in the landscape
  const skirtProfile = [
    { lat: -maxLat - 12, y: -26, u: 0 },
    { lat: -maxLat - 0.5, y: -0.05, u: 0.35 },
    { lat: -maxLat - 0.5, y: -1.4, u: 0.45 },
    { lat: maxLat + 0.5, y: -1.4, u: 0.55 },
    { lat: maxLat + 0.5, y: -0.05, u: 0.65 },
    { lat: maxLat + 12, y: -26, u: 1 },
  ];
  const skirtGeo = trackGeo(
    buildTrackRibbon(track, skirtProfile, 24, (i) => !track.samples[i].onBridge)
  );
  const skirtMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.terrainMap,
      bumpMap: textures.cliffBump,
      bumpScale: 0.22,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: false,
    })
  );
  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
  skirtMesh.receiveShadow = true;
  group.add(skirtMesh);

  // Bridge deck under-structure + piers
  const bridgeProfile = [
    { lat: -maxLat - 0.8, y: -1.8, u: 0 },
    { lat: -maxLat - 0.8, y: 0.0, u: 0.15 },
    { lat: maxLat + 0.8, y: 0.0, u: 0.85 },
    { lat: maxLat + 0.8, y: -1.8, u: 1 },
  ];
  const bridgeGeo = trackGeo(
    buildTrackRibbon(track, bridgeProfile, 12, (i) => track.samples[i].onBridge)
  );
  const bridgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: pal.barrierColor,
      roughness: 0.65,
      metalness: 0.18,
    })
  );
  group.add(new THREE.Mesh(bridgeGeo, bridgeMat));

  // Bridge support pillars
  const pillarGeo = trackGeo(new THREE.CylinderGeometry(1.1, 1.5, 42, 8));
  const pillarPositions: THREE.Matrix4[] = [];
  for (let i = 0; i < track.samples.length; i += 14) {
    const s = track.samples[i];
    if (!s.onBridge) continue;
    for (const side of [-1, 1]) {
      dummy.position.set(
        s.pos.x + s.right.x * (s.maxLateral * 0.65 * side),
        s.pos.y - 22.5,
        s.pos.z + s.right.z * (s.maxLateral * 0.65 * side)
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pillarPositions.push(dummy.matrix.clone());
    }
  }
  if (pillarPositions.length > 0) {
    const pillars = new THREE.InstancedMesh(pillarGeo, bridgeMat, pillarPositions.length);
    pillarPositions.forEach((m, i) => pillars.setMatrixAt(i, m));
    pillars.instanceMatrix.needsUpdate = true;
    group.add(pillars);
  }

  // --- 7. Weathered Guardrail Barriers (with dirt, tire scuffs & baked bottom AO!) ---
  const barrierMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.barrierMap,
      bumpMap: textures.barrierBump,
      bumpScale: 0.09,
      roughness: 0.72,
      metalness: 0.22,
    })
  );
  // Baked Ground Contact Ambient Occlusion seam strips along guardrail bases!
  const aoSeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#000000',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
  );
  const aoSeamL = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: -maxLat, y: 0.045, u: 0 },
        { lat: -maxLat + 1.25, y: 0.045, u: 1 },
      ],
      10
    )
  );
  const aoSeamR = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: maxLat - 1.25, y: 0.045, u: 0 },
        { lat: maxLat, y: 0.045, u: 1 },
      ],
      10
    )
  );
  // Soft curb edge AO strip on asphalt
  const curbAoMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#050608',
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  const curbAoL = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: -hw + 0.14, y: 0.055, u: 0 },
        { lat: -hw + 1.15, y: 0.048, u: 1 },
      ],
      10
    )
  );
  const curbAoR = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: hw - 1.15, y: 0.048, u: 0 },
        { lat: hw - 0.14, y: 0.055, u: 1 },
      ],
      10
    )
  );
  group.add(
    new THREE.Mesh(aoSeamL, aoSeamMat),
    new THREE.Mesh(aoSeamR, aoSeamMat),
    new THREE.Mesh(curbAoL, curbAoMat),
    new THREE.Mesh(curbAoR, curbAoMat)
  );
  const barrierL = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: -maxLat - 0.55, y: 0.0, u: 0 },
        { lat: -maxLat - 0.55, y: 1.05, u: 0.5 },
        { lat: -maxLat, y: 1.05, u: 0.75 },
        { lat: -maxLat, y: 0.0, u: 1 },
      ],
      10
    )
  );
  const barrierR = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: maxLat, y: 0.0, u: 0 },
        { lat: maxLat, y: 1.05, u: 0.25 },
        { lat: maxLat + 0.55, y: 1.05, u: 0.5 },
        { lat: maxLat + 0.55, y: 0.0, u: 1 },
      ],
      10,
      track.def.hasPitLane ? (i) => !track.isInPitZone(track.samples[i].frac) : undefined
    )
  );
  group.add(new THREE.Mesh(barrierL, barrierMat), new THREE.Mesh(barrierR, barrierMat));

  // Accent top rail stripe (skip opening for pit lane on right!)
  const railAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: pal.isNight ? '#ff9f1c' : pal.curbA,
      emissive: pal.isNight ? '#ff8a00' : '#000000',
      emissiveIntensity: pal.isNight ? 0.55 : 0,
      roughness: 0.42,
      metalness: 0.4,
    })
  );
  const accentL = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: -maxLat - 0.02, y: 0.76, u: 0 },
        { lat: -maxLat - 0.02, y: 1.06, u: 1 },
      ],
      10
    )
  );
  const accentR = trackGeo(
    buildTrackRibbon(
      track,
      [
        { lat: maxLat + 0.02, y: 1.06, u: 0 },
        { lat: maxLat + 0.02, y: 0.76, u: 1 },
      ],
      10,
      track.def.hasPitLane ? (i) => !track.isInPitZone(track.samples[i].frac) : undefined
    )
  );
  group.add(new THREE.Mesh(accentL, railAccentMat), new THREE.Mesh(accentR, railAccentMat));

  // --- 8. Rock Tunnels with glowing ceiling strip lights ---
  const tunnelProfile: Array<{ lat: number; y: number; u: number }> = [];
  const archSegs = 12;
  for (let a = 0; a <= archSegs; a++) {
    const theta = (a / archSegs) * Math.PI;
    const rad = maxLat + 0.5;
    tunnelProfile.push({
      lat: -Math.cos(theta) * rad,
      y: Math.sin(theta) * (hw * 1.1) + 0.4,
      u: a / archSegs,
    });
  }
  const tunnelGeo = trackGeo(
    buildTrackRibbon(track, tunnelProfile, 14, (i) => track.samples[i].inTunnel)
  );
  const tunnelMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cliffMap,
      bumpMap: textures.cliffBump,
      bumpScale: 0.3,
      color: '#4f5560',
      roughness: 0.9,
      metalness: 0.08,
      side: THREE.DoubleSide,
    })
  );
  group.add(new THREE.Mesh(tunnelGeo, tunnelMat));

  // Tunnel ceiling LED lights + volumetric light-shaft cones
  const tLightGeo = trackGeo(new THREE.BoxGeometry(0.65, 0.25, 3.2));
  const tLightMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#ffdfaa' })
  );
  const tConeGeo = trackGeo(new THREE.ConeGeometry(4.4, hw * 1.12, 10, 1, true));
  const tConeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#ffd99c',
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const tLightMats: THREE.Matrix4[] = [];
  const tConeMats: THREE.Matrix4[] = [];
  for (let i = 0; i < track.samples.length; i += 6) {
    const s = track.samples[i];
    if (!s.inTunnel) continue;
    const q = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(s.right, s.up, s.tangent.clone().negate())
    );
    dummy.position.copy(s.pos).addScaledVector(s.up, hw * 1.05 + 0.15);
    dummy.quaternion.copy(q);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tLightMats.push(dummy.matrix.clone());

    dummy.position.copy(s.pos).addScaledVector(s.up, hw * 0.52);
    dummy.quaternion.copy(q);
    dummy.updateMatrix();
    tConeMats.push(dummy.matrix.clone());
  }
  if (tLightMats.length > 0) {
    const tLights = new THREE.InstancedMesh(tLightGeo, tLightMat, tLightMats.length);
    const tCones = new THREE.InstancedMesh(tConeGeo, tConeMat, tConeMats.length);
    tLightMats.forEach((m, i) => tLights.setMatrixAt(i, m));
    tConeMats.forEach((m, i) => tCones.setMatrixAt(i, m));
    tLights.instanceMatrix.needsUpdate = true;
    tCones.instanceMatrix.needsUpdate = true;
    group.add(tLights, tCones);
  }

  // --- 9. Start/Finish Line & Grandstand Gantry (scaled dynamically to 4x start width!) ---
  const s0 = track.samples[0];
  const s0Hw = s0.halfWidth;
  const s0MaxLat = s0.maxLateral;
  const s0Basis = new THREE.Matrix4().makeBasis(s0.right, s0.up, s0.tangent.clone().negate());
  const s0Quat = new THREE.Quaternion().setFromRotationMatrix(s0Basis);

  const lineGeo = trackGeo(new THREE.PlaneGeometry(s0Hw * 2, 4.6));
  const lineMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.startLineMap,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  const lineMesh = new THREE.Mesh(lineGeo, lineMat);
  lineMesh.position.copy(s0.pos).addScaledVector(s0.up, 0.05);
  lineMesh.quaternion.copy(s0Quat);
  lineMesh.rotateX(-Math.PI / 2);
  group.add(lineMesh);

  // Start Gantry arch spanning the full wide start straight
  const gantry = new THREE.Group();
  gantry.position.copy(s0.pos);
  gantry.quaternion.copy(s0Quat);

  const steelMat = trackMat(new THREE.MeshStandardMaterial({ color: '#1b202a', roughness: 0.42, metalness: 0.72 }));
  const colGeo = trackGeo(new THREE.BoxGeometry(1.15, 11.5, 1.15));
  const colL = new THREE.Mesh(colGeo, steelMat);
  colL.position.set(-s0MaxLat - 0.8, 5.75, 0);
  colL.castShadow = true;
  const colR = new THREE.Mesh(colGeo, steelMat);
  colR.position.set(s0MaxLat + 0.8, 5.75, 0);
  colR.castShadow = true;
  const beamGeo = trackGeo(new THREE.BoxGeometry((s0MaxLat + 1.4) * 2, 3.0, 1.35));
  const beam = new THREE.Mesh(beamGeo, steelMat);
  beam.position.set(0, 10.6, 0);
  beam.castShadow = true;

  const bannerGeo = trackGeo(new THREE.PlaneGeometry((s0MaxLat + 0.6) * 2, 2.8));
  const bannerMat = trackMat(new THREE.MeshBasicMaterial({ map: textures.bannerMap, side: THREE.DoubleSide }));
  const bannerFront = new THREE.Mesh(bannerGeo, bannerMat);
  bannerFront.position.set(0, 10.6, 0.72);
  const bannerBack = new THREE.Mesh(bannerGeo, bannerMat);
  bannerBack.position.set(0, 10.6, -0.72);
  bannerBack.rotateY(Math.PI);

  // Start lights strip (5 pods under gantry)
  const podGeo = trackGeo(new THREE.SphereGeometry(0.42, 12, 10));
  const podMat = trackMat(new THREE.MeshBasicMaterial({ color: pal.isNight ? '#2ef2c8' : '#ff4d2e' }));
  for (let p = -2; p <= 2; p++) {
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(p * 2.2, 8.75, 0.6);
    gantry.add(pod);
  }
  gantry.add(colL, colR, beam, bannerFront, bannerBack);
  group.add(gantry);

  // Grandstands flanking the start/finish straight
  const standGroup = new THREE.Group();
  standGroup.position.copy(s0.pos);
  standGroup.quaternion.copy(s0Quat);
  const standBaseMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.standMap,
      roughness: 0.78,
      metalness: 0.08,
    })
  );
  const roofMat = trackMat(new THREE.MeshStandardMaterial({ color: pal.curbA, roughness: 0.45, metalness: 0.2 }));
  const crowdGeo = trackGeo(new THREE.BoxGeometry(0.7, 0.9, 0.7));
  const crowdMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.9 }));
  const crowdMatrices: THREE.Matrix4[] = [];
  const crowdColors: THREE.Color[] = [];
  const paletteCrowd = ['#f44336', '#ffc107', '#2196f3', '#ffffff', '#4caf50', '#ff7043'];

  // On Solis 500 Speedway, keep the right/inside side open for Pit Lane!
  const standSides = track.def.hasPitLane ? [-1] : [-1, 1];
  for (const side of standSides) {
    const sx = side * (s0MaxLat + 8.5);
    // Solid foundation pier extending well below terrain/water so grandstands NEVER float
    const foundation = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.4, 34, 58.6)), standBaseMat);
    foundation.position.set(sx, -11.5, 8);
    foundation.receiveShadow = true;
    standGroup.add(foundation);

    const tierBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10, 6.5, 58)), standBaseMat);
    tierBase.position.set(sx, 2.2, 8);
    tierBase.castShadow = true;
    tierBase.receiveShadow = true;
    standGroup.add(tierBase);

    // Structural vertical roof support columns connecting roof solidly to grandstand deck
    const colPostGeo = trackGeo(new THREE.BoxGeometry(0.45, 7.6, 0.45));
    for (let z = -18; z <= 34; z += 13) {
      const post = new THREE.Mesh(colPostGeo, steelMat);
      post.position.set(sx + side * 4.2, 6.4, z);
      standGroup.add(post);
    }

    const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.5, 0.6, 60)), roofMat);
    roof.position.set(sx - side * 1.2, 9.8, 8);
    roof.rotation.z = side * 0.14;
    roof.castShadow = true;
    standGroup.add(roof);

    // Crowd specs on stepped rows
    for (let r = 0; r < 4; r++) {
      for (let z = -18; z <= 34; z += 2.6) {
        if (seeded(z * 1.7 + r * 31 + side * 7) > 0.78) continue;
        dummy.position.set(sx - side * (2.6 - r * 1.2), 5.9 + r * 0.65, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.85, 0.8 + seeded(z + r) * 0.4, 0.85);
        dummy.updateMatrix();
        crowdMatrices.push(dummy.matrix.clone());
        crowdColors.push(new THREE.Color(paletteCrowd[Math.floor(seeded(z * 4.3 + r) * paletteCrowd.length)]));
      }
    }
  }
  group.add(standGroup);

  if (crowdMatrices.length > 0) {
    const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdMatrices.length);
    crowdMatrices.forEach((m, i) => {
      crowd.setMatrixAt(i, m);
      crowd.setColorAt(i, crowdColors[i]);
    });
    crowd.instanceMatrix.needsUpdate = true;
    if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
    standGroup.add(crowd);
  }

  // --- 10. Automatic Outside Corner Chevron Signboards ---
  const chevGeo = trackGeo(new THREE.BoxGeometry(2.8, 1.35, 0.18));
  const chevMat = trackMat(
    new THREE.MeshBasicMaterial({ map: textures.chevronMap })
  );
  const chevMatrices: THREE.Matrix4[] = [];
  for (let i = 0; i < track.samples.length; i += 5) {
    const s = track.samples[i];
    if (s.inTunnel || s.absCurvature < 0.0115) continue;
    // Place on the outside of the turn (uses dynamic s.maxLateral for 4x start funnel!)
    const outsideSign = s.curvature > 0 ? -1 : 1;
    if (outsideSign === 1 && track.isInPitZone(s.frac)) continue;
    const pos = s.pos
      .clone()
      .addScaledVector(s.right, outsideSign * (s.maxLateral + 1.15))
      .addScaledVector(s.up, 2.05);
    const lookDir = s.tangent.clone().negate();
    const rotMat = new THREE.Matrix4().makeBasis(
      new THREE.Vector3().crossVectors(s.up, lookDir).normalize(),
      s.up,
      lookDir
    );
    const q = new THREE.Quaternion().setFromRotationMatrix(rotMat);
    if (s.curvature > 0) {
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    }
    dummy.position.copy(pos);
    dummy.quaternion.copy(q);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    chevMatrices.push(dummy.matrix.clone());
  }
  if (chevMatrices.length > 0) {
    const chevs = new THREE.InstancedMesh(chevGeo, chevMat, chevMatrices.length);
    chevMatrices.forEach((m, i) => chevs.setMatrixAt(i, m));
    chevs.instanceMatrix.needsUpdate = true;
    group.add(chevs);
  }

  // --- 11. Trackside Light Poles (warm sodium glow on Harbour Bay & bridge) ---
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 9.2, 6));
  const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: '#39424d', metalness: 0.65, roughness: 0.45 }));
  const lampGeo = trackGeo(new THREE.BoxGeometry(1.6, 0.24, 0.55));
  const lampMat = trackMat(new THREE.MeshBasicMaterial({ color: pal.lampColor }));
  const poleMatrices: THREE.Matrix4[] = [];
  const lampMatrices: THREE.Matrix4[] = [];

  for (let i = 0; i < track.samples.length; i += 12) {
    const s = track.samples[i];
    if (s.inTunnel) continue;
    if (!pal.isNight && !s.onBridge && i % 24 !== 0) continue;
    const sides = pal.isNight || s.onBridge ? [-1, 1] : [i % 48 === 0 ? -1 : 1];
    for (const side of sides) {
      // Keep pit lane side clear of trackside light poles inside pit zone!
      if (side === 1 && track.isInPitZone(s.frac)) continue;
      const base = s.pos.clone().addScaledVector(s.right, side * (s.maxLateral + 1.0));
      const q = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(s.right, new THREE.Vector3(0, 1, 0), new THREE.Vector3().crossVectors(s.right, new THREE.Vector3(0, 1, 0)).normalize())
      );
      dummy.position.copy(base).add(new THREE.Vector3(0, 4.6, 0));
      dummy.quaternion.copy(q);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleMatrices.push(dummy.matrix.clone());

      dummy.position.copy(base).add(new THREE.Vector3(0, 9.1, 0)).addScaledVector(s.right, -side * 0.9);
      dummy.quaternion.copy(q);
      dummy.updateMatrix();
      lampMatrices.push(dummy.matrix.clone());
    }
  }
  if (poleMatrices.length > 0) {
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, poleMatrices.length);
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, lampMatrices.length);
    poleMatrices.forEach((m, i) => poles.setMatrixAt(i, m));
    lampMatrices.forEach((m, i) => lamps.setMatrixAt(i, m));
    poles.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    group.add(poles, lamps);
  }

  // Helper: guarantee zero scenery/buildings/trees ever overlap ANY track segment (respects 4x funnel & pit lane!)
  const isClearOfTrack = (x: number, z: number, extraClearance: number): boolean => {
    for (let k = 0; k < track.samples.length; k += 2) {
      const sk = track.samples[k];
      const dx = x - sk.pos.x;
      const dz = z - sk.pos.z;
      const onPitSide = dx * sk.right.x + dz * sk.right.z > 0;
      const pitPad = onPitSide && track.def.hasPitLane && track.isInPitZone(sk.frac) ? 10.5 : 0;
      const minC = sk.maxLateral + pitPad + extraClearance;
      if (dx * dx + dz * dz < minC * minC) return false;
    }
    return true;
  };

  // --- 12. Instanced Trackside Trees (Cypress / Alpine Pine / Palm) ---
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 4.4, 6));
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5c412c', roughness: 0.95 }));
  let crownGeo: THREE.BufferGeometry;
  let crownColorA: string;
  let crownColorB: string;
  if (pal.treeStyle === 'cypress') {
    crownGeo = trackGeo(new THREE.ConeGeometry(1.6, 9.5, 7));
    crownColorA = '#2f5d32';
    crownColorB = '#487338';
  } else if (pal.treeStyle === 'pine') {
    crownGeo = trackGeo(new THREE.ConeGeometry(3.2, 10.2, 7));
    crownColorA = '#1f4e3d';
    crownColorB = '#356b54';
  } else {
    crownGeo = trackGeo(new THREE.DodecahedronGeometry(2.8, 0));
    crownColorA = '#235e46';
    crownColorB = '#377355';
  }
  const crownMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.88, flatShading: true }));

  const trunkMats: THREE.Matrix4[] = [];
  const crownMats: THREE.Matrix4[] = [];
  const crownCols: THREE.Color[] = [];
  const cA = new THREE.Color(crownColorA);
  const cB = new THREE.Color(crownColorB);

  for (let i = 0; i < track.samples.length; i += 3) {
    const s = track.samples[i];
    if (s.inTunnel || s.onBridge) continue;
    // Skip right next to grandstands
    if (i < 24 || i > track.samples.length - 20) continue;

    for (const side of [-1, 1]) {
      if (side === 1 && track.isInPitZone(s.frac)) continue;
      const rnd = seeded(i * 13.7 + side * 41);
      if (rnd < 0.34) continue;
      const offset = s.maxLateral + 4.5 + seeded(i * 5.3 + side * 17) * 26;
      const pos = s.pos.clone().addScaledVector(s.right, side * offset);
      // Drop gently down the cliff outside
      const drop = pal.hasWater ? Math.max(0, (offset - s.maxLateral - 4.5) * 0.48) : 0;
      pos.y -= drop;
      if (pal.hasWater && pos.y < pal.waterLevel + 0.8) continue;
      if (!isClearOfTrack(pos.x, pos.z, 4.0)) continue;

      const scale = 0.78 + seeded(i * 9.1 + side) * 0.85;
      dummy.position.set(pos.x, pos.y + 2.0 * scale, pos.z);
      dummy.rotation.set(0, seeded(i * 2.9 + side) * Math.PI * 2, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunkMats.push(dummy.matrix.clone());

      const crownY = pal.treeStyle === 'palm' ? 4.4 : 5.4;
      dummy.position.set(pos.x, pos.y + crownY * scale, pos.z);
      dummy.scale.set(
        scale * (pal.treeStyle === 'palm' ? 1.25 : 1.0),
        scale * (pal.treeStyle === 'palm' ? 0.52 : 1.0),
        scale * (pal.treeStyle === 'palm' ? 1.25 : 1.0)
      );
      dummy.updateMatrix();
      crownMats.push(dummy.matrix.clone());
      crownCols.push(cA.clone().lerp(cB, seeded(i * 7.3 + side)));
    }
  }
  if (trunkMats.length > 0) {
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trunkMats.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, crownMats.length);
    trunkMats.forEach((m, i) => trunks.setMatrixAt(i, m));
    crownMats.forEach((m, i) => {
      crowns.setMatrixAt(i, m);
      crowns.setColorAt(i, crownCols[i]);
    });
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    group.add(trunks, crowns);
  }

  // --- 13. Track-specific architectural landmarks ---
  if (track.def.id === 'midnight') {
    // Glowing twilight skyline towers with high-res window facade + emissive map
    const towerGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const towerMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.towerMap,
        emissiveMap: textures.towerEmissiveMap,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.95,
        roughness: 0.32,
        metalness: 0.55,
      })
    );
    const towerMatrices: THREE.Matrix4[] = [];
    for (let i = 0; i < 64 && towerMatrices.length < 38; i++) {
      const ang = (i / 64) * Math.PI * 2 + (seeded(i * 4.7) - 0.5) * 0.08;
      const isInner = i % 3 === 0;
      const rad = isInner ? 55 + seeded(i) * 85 : 310 + seeded(i * 3.2) * 190;
      const x = Math.cos(ang) * rad + 125;
      const z = Math.sin(ang) * rad - 20;
      const w = 14 + seeded(i * 5.1) * 20;
      const d = w * (0.7 + seeded(i * 1.3) * 0.5);
      const halfDiag = Math.hypot(w, d) * 0.5;
      // Strict clearance from ALL parts of the circuit!
      if (!isClearOfTrack(x, z, halfDiag + 18)) continue;

      const h = isInner ? 48 + seeded(i * 2.2) * 70 : 65 + seeded(i * 6.7) * 115;
      dummy.position.set(x, pal.waterLevel + h * 0.5 - 2, z);
      dummy.rotation.set(0, seeded(i) * 0.6, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      towerMatrices.push(dummy.matrix.clone());
    }
    if (towerMatrices.length > 0) {
      const towers = new THREE.InstancedMesh(towerGeo, towerMat, towerMatrices.length);
      towerMatrices.forEach((m, i) => towers.setMatrixAt(i, m));
      towers.instanceMatrix.needsUpdate = true;
      group.add(towers);
    }
  } else if (track.def.id === 'solis') {
    // Mediterranean whitewashed terracotta hillside villas anchored on solid stone cliff terraces
    const villaGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const villaMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.villaWallMap, roughness: 0.85 }));
    const terraceGeo = trackGeo(new THREE.BoxGeometry(1.12, 1, 1.12));
    const terraceMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.cliffMap, bumpMap: textures.cliffBump, bumpScale: 0.25, roughness: 0.92 }));
    const roofGeo = trackGeo(new THREE.ConeGeometry(0.82, 0.45, 4));
    const roofMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.villaRoofMap, roughness: 0.82 }));
    const vCount = 26;
    const villas = new THREE.InstancedMesh(villaGeo, villaMat, vCount);
    const terraces = new THREE.InstancedMesh(terraceGeo, terraceMat, vCount);
    const roofs = new THREE.InstancedMesh(roofGeo, roofMat, vCount);
    for (let i = 0; i < vCount; i++) {
      const idx = Math.floor((i / vCount) * track.samples.length);
      const s = track.samples[idx];
      if (s.inTunnel || s.onBridge) {
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.updateMatrix();
        villas.setMatrixAt(i, dummy.matrix);
        terraces.setMatrixAt(i, dummy.matrix);
        roofs.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const side = i % 2 === 0 ? 1 : -1;
      const dist = maxLat + 22 + seeded(i * 4.4) * 34;
      const pos = s.pos.clone().addScaledVector(s.right, side * dist);
      pos.y += (side > 0 ? 4 : -4) + seeded(i * 2.1) * 8;
      const w = 10 + seeded(i * 3.3) * 8;
      const h = 6 + seeded(i * 1.9) * 6;
      const d = 8 + seeded(i * 6.2) * 7;
      if (!isClearOfTrack(pos.x, pos.z, Math.hypot(w, d) * 0.5 + 8)) {
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.updateMatrix();
        villas.setMatrixAt(i, dummy.matrix);
        terraces.setMatrixAt(i, dummy.matrix);
        roofs.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const rotY = seeded(i * 8.1) * Math.PI;
      dummy.position.set(pos.x, pos.y, pos.z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      villas.setMatrixAt(i, dummy.matrix);

      // Solid stone terrace pillar running from villa base down below waterLevel
      const villaBottom = pos.y - h * 0.5;
      const groundTarget = pal.waterLevel - 6;
      const pillarH = Math.max(4, villaBottom - groundTarget);
      dummy.position.set(pos.x, villaBottom - pillarH * 0.5, pos.z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(w, pillarH, d);
      dummy.updateMatrix();
      terraces.setMatrixAt(i, dummy.matrix);

      dummy.position.set(pos.x, pos.y + h * 0.65, pos.z);
      dummy.rotation.set(0, rotY + Math.PI * 0.25, 0);
      dummy.scale.set(w * 1.05, h * 0.9, d * 1.05);
      dummy.updateMatrix();
      roofs.setMatrixAt(i, dummy.matrix);
    }
    villas.instanceMatrix.needsUpdate = true;
    terraces.instanceMatrix.needsUpdate = true;
    roofs.instanceMatrix.needsUpdate = true;
    group.add(villas, terraces, roofs);
  } else if (track.def.id === 'speedway') {
    // Daytona-style infield garages, catch-fence stanchions, and towering stadium light masts!
    const mastGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.7, 36, 8));
    const mastMat = trackMat(new THREE.MeshStandardMaterial({ color: '#cfd6de', metalness: 0.65, roughness: 0.4 }));
    const headGeo = trackGeo(new THREE.BoxGeometry(8.5, 3.2, 1.4));
    const headMat = trackMat(new THREE.MeshBasicMaterial({ color: '#fff4d6' }));
    const mastMats: THREE.Matrix4[] = [];
    const headMats: THREE.Matrix4[] = [];
    for (let i = 0; i < track.samples.length; i += 36) {
      const s = track.samples[i];
      const base = s.pos.clone().addScaledVector(s.right, -(s.maxLateral + 6.5));
      dummy.position.set(base.x, base.y + 17.5, base.z);
      dummy.rotation.set(0, Math.atan2(-s.right.x, -s.right.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mastMats.push(dummy.matrix.clone());

      dummy.position.set(base.x + s.right.x * 2.0, base.y + 35.5, base.z + s.right.z * 2.0);
      dummy.rotation.set(0.28, Math.atan2(-s.right.x, -s.right.z), 0);
      dummy.updateMatrix();
      headMats.push(dummy.matrix.clone());
    }
    const masts = new THREE.InstancedMesh(mastGeo, mastMat, mastMats.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, headMats.length);
    mastMats.forEach((m, i) => masts.setMatrixAt(i, m));
    headMats.forEach((m, i) => heads.setMatrixAt(i, m));
    masts.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    group.add(masts, heads);

    // Massive outer Daytona-style steel catch-fence ribbon above the barrier
    const fenceGeo = trackGeo(
      buildTrackRibbon(
        track,
        [
          { lat: -maxLat - 0.65, y: 1.05, u: 0 },
          { lat: -maxLat - 0.65, y: 4.8, u: 1 },
        ],
        12
      )
    );
    const fenceMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#b8c3d0',
        wireframe: true,
        transparent: true,
        opacity: 0.32,
      })
    );
    group.add(new THREE.Mesh(fenceGeo, fenceMat));

    // --- Side Pit Lane Apron + Short Pit Wall + 20 Team Pit Stalls (shifted out cleanly along 4x funnel!) ---
    const pitExtra = track.pitOuterLat - s0MaxLat;
    const pitApronGeo = trackGeo(
      buildTrackRibbon(
        track,
        [
          { lat: maxLat - 0.2, y: 0.02, u: 0 },
          { lat: maxLat + pitExtra + 1.2, y: 0.02, u: 1 },
        ],
        14,
        (i) => track.isInPitZone(track.samples[i].frac)
      )
    );
    const pitApronMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.runoffMap,
        color: '#6b727d',
        roughness: 0.88,
        metalness: 0.04,
      })
    );
    group.add(new THREE.Mesh(pitApronGeo, pitApronMat));

    // Short separating concrete pit wall with wide entry & exit openings!
    const pitWallGeo = trackGeo(
      buildTrackRibbon(
        track,
        [
          { lat: maxLat, y: 0.0, u: 0 },
          { lat: maxLat, y: 0.92, u: 0.4 },
          { lat: maxLat + 0.55, y: 0.92, u: 0.6 },
          { lat: maxLat + 0.55, y: 0.0, u: 1 },
        ],
        10,
        (i) => track.isOnPitWall(track.samples[i].frac)
      )
    );
    const pitWallTopGeo = trackGeo(
      buildTrackRibbon(
        track,
        [
          { lat: maxLat - 0.02, y: 0.72, u: 0 },
          { lat: maxLat - 0.02, y: 0.94, u: 1 },
        ],
        10,
        (i) => track.isOnPitWall(track.samples[i].frac)
      )
    );
    group.add(new THREE.Mesh(pitWallGeo, barrierMat), new THREE.Mesh(pitWallTopGeo, railAccentMat));

    // Outer infield fence along pit lane
    const pitOuterWallGeo = trackGeo(
      buildTrackRibbon(
        track,
        [
          { lat: maxLat + pitExtra, y: 0.0, u: 0 },
          { lat: maxLat + pitExtra, y: 1.05, u: 0.5 },
          { lat: maxLat + pitExtra + 0.55, y: 1.05, u: 0.75 },
          { lat: maxLat + pitExtra + 0.55, y: 0.0, u: 1 },
        ],
        10,
        (i) => track.isInPitZone(track.samples[i].frac)
      )
    );
    group.add(new THREE.Mesh(pitOuterWallGeo, barrierMat));

    // Painted Pit Entry arrow marker
    const pitEntrySample = track.samples[Math.floor(0.908 * track.samples.length)];
    const entrySignCanvas = document.createElement('canvas');
    entrySignCanvas.width = 256;
    entrySignCanvas.height = 96;
    const ectx = entrySignCanvas.getContext('2d')!;
    ectx.fillStyle = '#141821';
    ectx.fillRect(0, 0, 256, 96);
    ectx.strokeStyle = '#ffcb2e';
    ectx.lineWidth = 8;
    ectx.strokeRect(4, 4, 248, 88);
    ectx.fillStyle = '#ffcb2e';
    ectx.font = 'italic 900 40px system-ui, sans-serif';
    ectx.textAlign = 'center';
    ectx.textBaseline = 'middle';
    ectx.fillText('PIT LANE ▶', 128, 48);
    const entryTex = new THREE.CanvasTexture(entrySignCanvas);
    entryTex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(entryTex);
    const entryBoard = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(6.8, 2.5)),
      trackMat(new THREE.MeshBasicMaterial({ map: entryTex, side: THREE.DoubleSide }))
    );
    entryBoard.position.copy(pitEntrySample.pos).addScaledVector(pitEntrySample.right, pitEntrySample.maxLateral + 0.4).add(new THREE.Vector3(0, 4.6, 0));
    entryBoard.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(pitEntrySample.right, pitEntrySample.up, pitEntrySample.tangent.clone().negate())
    );
    group.add(entryBoard);

    // Build ALL 20 Team Pit Stalls (BOX 1 .. BOX 20) with shared geometries for smooth FPS!
    const stallPalette = [
      '#e03131', '#1c7ed6', '#f76707', '#1e9e5a', '#f4f5f7',
      '#f2c12e', '#1f4e8c', '#6f7d8c', '#14161a', '#22b8cf',
      '#e03131', '#2b47c9', '#f59f00', '#c2255c', '#6741d9',
      '#94d82d', '#1864ab', '#fcc419', '#364fc7', '#a61e4d',
    ];
    const boxFloorGeo = trackGeo(new THREE.PlaneGeometry(5.6, 10.5));
    boxFloorGeo.rotateX(-Math.PI / 2);
    const signPoleGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 6.2, 6));
    const signBoardGeo = trackGeo(new THREE.PlaneGeometry(4.0, 1.5));
    const workerLegsGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.78, 0.34));
    const workerTorsoGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.68, 0.36));
    const workerHeadGeo = trackGeo(new THREE.SphereGeometry(0.24, 10, 8));
    const workerArmGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.52, 0.18));
    const chiefPoleGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6));
    const chiefDiscGeo = trackGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 12));
    chiefDiscGeo.rotateX(Math.PI / 2);
    const gunGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.18, 0.44));
    const helmetMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f8f9fa', roughness: 0.22, metalness: 0.35 }));
    const toolMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ffcb2e', metalness: 0.7, roughness: 0.3 }));

    track.pitStallFracs.forEach((stallFrac, slot) => {
      const color = stallPalette[slot % stallPalette.length];
      const label = slot < 3 ? `BOX ${slot + 1} · P${slot + 1}` : `BOX ${slot + 1}`;
      const st = track.sampleAtS(stallFrac * track.totalLength);
      const stallBasis = new THREE.Matrix4().makeBasis(st.right, st.up, st.tangent.clone().negate());
      const stallQuat = new THREE.Quaternion().setFromRotationMatrix(stallBasis);
      const stallGroup = new THREE.Group();
      stallGroup.position.copy(st.pos).addScaledVector(st.right, st.maxLateral + 4.8);
      stallGroup.quaternion.copy(stallQuat);

      const boxFloor = new THREE.Mesh(
        boxFloorGeo,
        trackMat(
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: slot < 3 ? 0.36 : 0.2,
            polygonOffset: true,
            polygonOffsetFactor: -4,
          })
        )
      );
      boxFloor.position.y = 0.08;
      stallGroup.add(boxFloor);

      const signCanvas = document.createElement('canvas');
      signCanvas.width = 256;
      signCanvas.height = 96;
      const sg = signCanvas.getContext('2d')!;
      sg.fillStyle = color;
      sg.fillRect(0, 0, 256, 96);
      sg.strokeStyle = '#ffffff';
      sg.lineWidth = slot < 3 ? 9 : 5;
      sg.strokeRect(4, 4, 248, 88);
      sg.fillStyle = color === '#f4f5f7' || color === '#f2c12e' || color === '#fcc419' ? '#11141a' : '#ffffff';
      sg.font = 'italic 900 40px system-ui, sans-serif';
      sg.textAlign = 'center';
      sg.textBaseline = 'middle';
      sg.fillText(label, 128, 48);
      const signTex = new THREE.CanvasTexture(signCanvas);
      signTex.colorSpace = THREE.SRGBColorSpace;
      disposables.push(signTex);

      const signPole = new THREE.Mesh(signPoleGeo, steelMat);
      signPole.position.set(3.4, 3.1, 0);
      const signBoard = new THREE.Mesh(
        signBoardGeo,
        trackMat(new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }))
      );
      signBoard.position.set(1.8, 5.8, 0);
      stallGroup.add(signPole, signBoard);

      // 4 Animated 3D Pit Crew Workers per stall
      const suitMat = trackMat(new THREE.MeshStandardMaterial({ color, roughness: 0.65 }));
      const workers: Array<{ mesh: THREE.Group; restX: number; restZ: number; workX: number; workZ: number; isChief: boolean }> = [];
      const positions = [
        { rx: 3.1, rz: -2.2, wx: 1.55, wz: -1.45, chief: false },
        { rx: 3.1, rz:  2.2, wx: 1.55, wz:  1.45, chief: false },
        { rx: 3.3, rz: -0.2, wx: -1.55, wz: -1.45, chief: false },
        { rx: 3.0, rz: -4.2, wx: 0.0, wz: -3.15, chief: true },
      ];
      positions.forEach((p) => {
        const w = new THREE.Group();
        const legs = new THREE.Mesh(workerLegsGeo, suitMat);
        legs.position.y = 0.39;
        const torso = new THREE.Mesh(workerTorsoGeo, suitMat);
        torso.position.y = 1.08;
        const head = new THREE.Mesh(workerHeadGeo, helmetMat);
        head.position.y = 1.62;
        const armL = new THREE.Mesh(workerArmGeo, suitMat);
        armL.position.set(-0.36, 1.06, -0.18);
        armL.rotation.x = 0.65;
        const armR = new THREE.Mesh(workerArmGeo, suitMat);
        armR.position.set(0.36, 1.06, -0.18);
        armR.rotation.x = 0.65;
        w.add(legs, torso, head, armL, armR);
        if (p.chief) {
          const pole = new THREE.Mesh(chiefPoleGeo, steelMat);
          pole.position.set(0.36, 1.5, -0.35);
          const disc = new THREE.Mesh(chiefDiscGeo, toolMat);
          disc.position.set(0.36, 2.2, -0.35);
          w.add(pole, disc);
        } else {
          const gun = new THREE.Mesh(gunGeo, toolMat);
          gun.position.set(0.32, 0.92, -0.45);
          w.add(gun);
        }
        w.position.set(p.rx, 0, p.rz);
        stallGroup.add(w);
        workers.push({ mesh: w, restX: p.rx, restZ: p.rz, workX: p.wx, workZ: p.wz, isChief: p.chief });
      });

      group.add(stallGroup);
      pitCrewStates[slot] = { workers, active: false, progress: 0 };
    });

    // Infield pit-wall garages & sponsor tents centered at (240, 5, 0)
    const garGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const garMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.standMap, roughness: 0.72 }));
    const garages = new THREE.InstancedMesh(garGeo, garMat, 14);
    for (let i = 0; i < 14; i++) {
      const z = -220 + i * 34;
      dummy.position.set(175 + (i % 2) * 85, 8.5, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(22, 8.5, 24);
      dummy.updateMatrix();
      garages.setMatrixAt(i, dummy.matrix);
    }
    garages.instanceMatrix.needsUpdate = true;
    group.add(garages);
  }

  // --- 14. Floating sailboats / yachts on ocean ---
  const boats: Array<{ mesh: THREE.Group; baseY: number; phase: number }> = [];
  if (water) {
    const hullGeo = trackGeo(new THREE.BoxGeometry(3.6, 1.3, 10.5));
    const hullMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f5f6f7', roughness: 0.35 }));
    const sailGeo = trackGeo(new THREE.ConeGeometry(2.6, 9.5, 3));
    const sailMat = trackMat(new THREE.MeshStandardMaterial({ color: '#fff8ec', roughness: 0.6 }));
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.3;
      const rad = 345 + seeded(i * 3.7) * 140;
      const b = new THREE.Group();
      const hull = new THREE.Mesh(hullGeo, hullMat);
      const sail = new THREE.Mesh(sailGeo, sailMat);
      sail.position.set(0, 5.2, 0.5);
      sail.scale.set(0.2, 1, 1);
      b.add(hull, sail);
      const y = pal.waterLevel + 0.4;
      b.position.set(Math.cos(ang) * rad + 90, y, Math.sin(ang) * rad);
      b.rotation.y = ang + Math.PI * 0.45;
      group.add(b);
      boats.push({ mesh: b, baseY: y, phase: i * 1.3 });
    }
  }

  // --- 15. Decorative Overhead Sector Arches + Banner Texture ---
  const archFracs = [0.33, 0.66];
  const archMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: pal.isNight ? '#1b2638' : '#242933',
      roughness: 0.4,
      metalness: 0.7,
    })
  );
  const archStripMat = trackMat(
    new THREE.MeshBasicMaterial({ color: track.def.accentHex })
  );
  const archBannerMat = trackMat(
    new THREE.MeshBasicMaterial({ map: textures.sectorBannerMap, side: THREE.DoubleSide })
  );
  for (const frac of archFracs) {
    const s = track.samples[Math.floor(frac * track.samples.length)];
    if (s.inTunnel) continue;
    const archMaxLat = s.maxLateral;
    const archBannerGeo = trackGeo(new THREE.PlaneGeometry((archMaxLat + 0.4) * 2, 1.8));
    const arch = new THREE.Group();
    arch.position.copy(s.pos);
    arch.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(s.right, s.up, s.tangent.clone().negate())
    );
    const pGeo = trackGeo(new THREE.BoxGeometry(0.7, 9.2, 0.7));
    const pL = new THREE.Mesh(pGeo, archMat);
    pL.position.set(-archMaxLat - 0.6, 4.6, 0);
    const pR = new THREE.Mesh(pGeo, archMat);
    pR.position.set(archMaxLat + 0.6, 4.6, 0);
    const top = new THREE.Mesh(trackGeo(new THREE.BoxGeometry((archMaxLat + 1.1) * 2, 1.1, 0.85)), archMat);
    top.position.set(0, 8.9, 0);
    const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry((archMaxLat + 0.9) * 2, 0.25, 0.92)), archStripMat);
    strip.position.set(0, 8.5, 0);
    const sBanner = new THREE.Mesh(archBannerGeo, archBannerMat);
    sBanner.position.set(0, 9.0, 0.48);
    const sBannerBack = new THREE.Mesh(archBannerGeo, archBannerMat);
    sBannerBack.position.set(0, 9.0, -0.48);
    sBannerBack.rotateY(Math.PI);
    arch.add(pL, pR, top, strip, sBanner, sBannerBack);
    group.add(arch);
  }

  // --- 16. Volumetric Low-Lying Atmospheric Mist Layer ---
  const mistUniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uMistColor: { value: new THREE.Color(pal.isNight ? '#3a668c' : pal.fogColor) },
    uOpacity: { value: pal.isNight ? 0.20 : track.def.id === 'alpine' ? 0.28 : 0.20 },
  };
  const mistMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: mistUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uMistColor;
        uniform float uOpacity;
        varying vec3 vWorldPos;

        float hash2(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
            mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 3; i++) {
            v += a * noise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 uv = vWorldPos.xz * 0.0042 + vec2(uTime * 0.012, -uTime * 0.007);
          float wisp = fbm(uv);
          float edgeFade = 1.0 - smoothstep(260.0, 920.0, length(vWorldPos.xz - vec2(90.0, 0.0)));
          float camFade = smoothstep(18.0, 88.0, length(cameraPosition - vWorldPos));
          float alpha = smoothstep(0.32, 0.85, wisp) * uOpacity * edgeFade * camFade;
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(uMistColor, alpha);
        }
      `,
    })
  );
  const mistGeo = trackGeo(new THREE.PlaneGeometry(3200, 3200, 1, 1));
  mistGeo.rotateX(-Math.PI / 2);
  const mistLayerA = new THREE.Mesh(mistGeo, mistMat);
  mistLayerA.position.y = pal.waterLevel + 4.8;
  const mistLayerB = new THREE.Mesh(mistGeo, mistMat);
  mistLayerB.position.y = pal.waterLevel + 11.5;
  group.add(mistLayerA, mistLayerB);

  // --- 17. Volumetric Sunbeam / God-Ray Shafts ---
  const sunRayUniforms: Record<string, THREE.IUniform> = {
    uColor: { value: new THREE.Color(pal.sunColor) },
    uIntensity: { value: pal.isNight ? 0.05 : 0.095 },
    uTime: { value: 0 },
  };
  const sunRayMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: sunRayUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uIntensity;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float horiz = sin(vUv.x * 3.14159265);
          float vert = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y));
          float shimmer = 0.8 + 0.2 * sin(uTime * 0.45 + vUv.x * 6.2);
          float a = pow(max(0.0, horiz), 1.8) * vert * uIntensity * shimmer;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    })
  );
  const rayGeo = trackGeo(new THREE.PlaneGeometry(48, 175));
  const sunDirVec = new THREE.Vector3(...pal.sunDir).normalize();
  const rayFracs = [0.06, 0.22, 0.42, 0.58, 0.78, 0.91];
  for (let i = 0; i < rayFracs.length; i++) {
    const s = track.samples[Math.floor(rayFracs[i] * track.samples.length)];
    if (s.inTunnel) continue;
    const shaft = new THREE.Mesh(rayGeo, sunRayMat);
    shaft.position.copy(s.pos).add(new THREE.Vector3(0, 42, 0)).addScaledVector(sunDirVec, 38);
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sunDirVec);
    shaft.rotateY(i * 0.65);
    group.add(shaft);
  }

  return {
    group,
    update: (time: number) => {
      sky.uniforms.uTime.value = time;
      if (water) water.uniforms.uTime.value = time;
      mistUniforms.uTime.value = time;
      sunRayUniforms.uTime.value = time;
      for (const b of boats) {
        b.mesh.position.y = b.baseY + Math.sin(time * 1.1 + b.phase) * 0.28;
        b.mesh.rotation.z = Math.sin(time * 0.85 + b.phase) * 0.04;
      }
      // Animate 3D pit crew workers sprinting around the car & working with air wrenches!
      for (const crew of pitCrewStates) {
        if (!crew) continue;
        for (let idx = 0; idx < crew.workers.length; idx++) {
          const w = crew.workers[idx];
          const tx = crew.active ? w.workX : w.restX;
          const tz = crew.active ? w.workZ : w.restZ;
          w.mesh.position.x += (tx - w.mesh.position.x) * 0.14;
          w.mesh.position.z += (tz - w.mesh.position.z) * 0.14;
          if (crew.active) {
            // Energetic tire-change crouch/bob & turn inward toward car!
            const phase = time * 16 + idx * 1.7;
            w.mesh.position.y = Math.abs(Math.sin(phase)) * (w.isChief ? 0.08 : 0.16);
            w.mesh.rotation.y = Math.atan2(-w.workX, -w.workZ);
            w.mesh.rotation.x = w.isChief ? 0 : 0.34 + Math.sin(phase * 1.4) * 0.08;
          } else {
            w.mesh.position.y = 0;
            w.mesh.rotation.y = -Math.PI * 0.5;
            w.mesh.rotation.x = 0;
          }
        }
      }
    },
    setPitCrewActive: (slot: number, active: boolean, progress: number) => {
      if (pitCrewStates[slot]) {
        pitCrewStates[slot].active = active;
        pitCrewStates[slot].progress = progress;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
