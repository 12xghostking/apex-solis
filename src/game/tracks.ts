import * as THREE from 'three';
import { TrackId } from './types';

export interface TrackPalette {
  skyZenith: string;
  skyMid: string;
  skyHorizon: string;
  sunColor: string;
  sunDir: [number, number, number];
  fogColor: string;
  fogDensity: number;
  ambientSky: string;
  ambientGround: string;
  ambientIntensity: number;
  sunIntensity: number;
  terrainColorA: string;
  terrainColorB: string;
  cliffColor: string;
  waterColor: string;
  waterDeepColor: string;
  waterSunColor: string;
  waterLevel: number;
  hasWater: boolean;
  asphaltTint: string;
  curbA: string;
  curbB: string;
  barrierColor: string;
  lampColor: string;
  isNight: boolean;
  bloomStrength: number;
  bloomThreshold: number;
  treeStyle: 'cypress' | 'pine' | 'palm';
}

export interface TrackTunnel {
  startFrac: number; // 0..1
  endFrac: number;   // 0..1
}

export interface TrackDefinition {
  id: TrackId;
  name: string;
  location: string;
  difficulty: 'Flow' | 'Technical' | 'Express' | 'NASCAR';
  laps: number;
  carCount?: number;          // defaults to 6; Speedway uses 20!
  sensitiveCrashes?: boolean; // minor pack touches can spin & trigger pileups
  hasPitLane?: boolean;       // side pit lane + 5s pit stops + crew workers!
  maxBankRad?: number;        // steeper banking on superspeedway oval
  bankScale?: number;
  roadWidth: number;
  runoffWidth: number;
  controlPoints: Array<[number, number, number]>;
  tunnels: TrackTunnel[];
  bridges: TrackTunnel[];
  palette: TrackPalette;
  accentHex: string;
}

export interface TrackSample {
  index: number;
  s: number;              // arc-length from start
  frac: number;           // 0..1 around loop
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  up: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;      // signed yaw curvature (rad/m, + turns right)
  absCurvature: number;
  bankAngle: number;      // radians
  inTunnel: boolean;
  onBridge: boolean;
  targetSpeed: number;    // suggested AI cornering speed m/s
  halfWidth: number;      // dynamic road half-width (4x at start straight on Solis 500!)
  maxLateral: number;     // dynamic barrier offset
}

export interface TrackQueryResult {
  sampleIndex: number;
  s: number;
  frac: number;
  lateral: number;        // signed meters along right vector
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  up: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
  inTunnel: boolean;
  onBridge: boolean;
  halfWidth: number;
  maxLateral: number;
}

export interface BuiltTrack {
  def: TrackDefinition;
  samples: TrackSample[];
  totalLength: number;
  halfWidth: number;
  maxLateral: number; // barrier distance from center
  pitStartFrac: number;
  pitEndFrac: number;
  pitWallStartFrac: number;
  pitWallEndFrac: number;
  pitCenterLat: number;
  pitOuterLat: number;
  pitStallFracs: number[]; // assigned stall fracs for ALL racers (20 on Solis 500!)
  isInPitZone: (frac: number) => boolean;
  isOnPitWall: (frac: number) => boolean;
  queryClosest: (pos: THREE.Vector3, hintIndex?: number) => TrackQueryResult;
  sampleAtS: (s: number) => TrackSample;
}

export const TRACK_DEFS: TrackDefinition[] = [
  {
    id: 'solis',
    name: 'Solis Coast',
    location: 'Amalfi Sunset Circuit',
    difficulty: 'Flow',
    laps: 3,
    carCount: 6,
    roadWidth: 20,
    runoffWidth: 4.8,
    accentHex: '#ff9642',
    tunnels: [{ startFrac: 0.62, endFrac: 0.695 }],
    bridges: [{ startFrac: 0.25, endFrac: 0.36 }],
    controlPoints: [
      [0, 7, 0],
      [0, 7, -140],
      [18, 10, -285],
      [98, 22, -388],
      [230, 30, -408],
      [340, 22, -335],
      [382, 13, -206],
      [330, 9, -95],
      [380, 18, 22],
      [438, 34, 152],
      [388, 40, 288],
      [252, 28, 350],
      [128, 16, 290],
      [48, 9, 200],
      [6, 7, 114],
    ],
    palette: {
      skyZenith: '#1a4c8c',
      skyMid: '#5a8dc4',
      skyHorizon: '#ffb87a',
      sunColor: '#ffdfb0',
      sunDir: [-0.55, 0.22, -0.8],
      fogColor: '#f2b885',
      fogDensity: 0.00145,
      ambientSky: '#9ec5ff',
      ambientGround: '#9c623d',
      ambientIntensity: 0.96,
      sunIntensity: 1.72,
      terrainColorA: '#658345',
      terrainColorB: '#4c6633',
      cliffColor: '#9c8369',
      waterColor: '#167d96',
      waterDeepColor: '#0c3f59',
      waterSunColor: '#ffe0a3',
      waterLevel: -4.5,
      hasWater: true,
      asphaltTint: '#3f444d',
      curbA: '#d93829',
      curbB: '#f4efe6',
      barrierColor: '#dcd5c9',
      lampColor: '#ffd48a',
      isNight: false,
      bloomStrength: 0.20,
      bloomThreshold: 1.04,
      treeStyle: 'cypress',
    },
  },
  {
    id: 'alpine',
    name: 'Alpine Ridge',
    location: 'Dolomite High Pass',
    difficulty: 'Technical',
    laps: 3,
    carCount: 6,
    roadWidth: 19,
    runoffWidth: 4.5,
    accentHex: '#48c6ef',
    tunnels: [{ startFrac: 0.44, endFrac: 0.5 }],
    bridges: [{ startFrac: 0.78, endFrac: 0.865 }],
    controlPoints: [
      [0, 16, 0],
      [0, 18, -145],
      [-40, 28, -280],
      [-168, 48, -352],
      [-288, 58, -298],
      [-322, 46, -175],
      [-226, 32, -98],
      [-175, 38, 18],
      [-288, 56, 112],
      [-342, 68, 240],
      [-252, 60, 362],
      [-112, 40, 348],
      [-24, 24, 258],
      [26, 18, 158],
      [14, 16, 76],
    ],
    palette: {
      skyZenith: '#0f3c78',
      skyMid: '#4f8fd4',
      skyHorizon: '#d8edff',
      sunColor: '#fff5e6',
      sunDir: [0.48, 0.46, -0.74],
      fogColor: '#c9e2f5',
      fogDensity: 0.00135,
      ambientSky: '#b7ddff',
      ambientGround: '#6d7a82',
      ambientIntensity: 0.95,
      sunIntensity: 2.25,
      terrainColorA: '#4e6f4a',
      terrainColorB: '#dce6ed',
      cliffColor: '#7b828a',
      waterColor: '#2877a1',
      waterDeepColor: '#133e59',
      waterSunColor: '#e6f6ff',
      waterLevel: -6,
      hasWater: true,
      asphaltTint: '#363c46',
      curbA: '#1d69c9',
      curbB: '#f2f6fa',
      barrierColor: '#dde4ea',
      lampColor: '#d9f0ff',
      isNight: false,
      bloomStrength: 0.24,
      bloomThreshold: 0.92,
      treeStyle: 'pine',
    },
  },
  {
    id: 'midnight',
    name: 'Harbour Bay',
    location: 'Cobalt Twilight GP',
    difficulty: 'Express',
    laps: 3,
    carCount: 6,
    roadWidth: 21,
    runoffWidth: 4.8,
    accentHex: '#2ef2c8',
    tunnels: [{ startFrac: 0.55, endFrac: 0.61 }],
    bridges: [{ startFrac: 0.19, endFrac: 0.30 }],
    controlPoints: [
      [0, 6, 0],
      [0, 6, -172],
      [0, 9, -342],
      [90, 15, -438],
      [242, 15, -438],
      [362, 10, -352],
      [396, 6, -200],
      [332, 6, -68],
      [252, 8, 12],
      [328, 13, 132],
      [372, 13, 274],
      [282, 10, 386],
      [138, 8, 374],
      [38, 6, 280],
      [6, 6, 148],
    ],
    palette: {
      skyZenith: '#0a1b33',
      skyMid: '#183761',
      skyHorizon: '#355c82',
      sunColor: '#a8d2ff',
      sunDir: [-0.4, 0.26, -0.88],
      fogColor: '#19314f',
      fogDensity: 0.00145,
      ambientSky: '#6a9ad1',
      ambientGround: '#4a3a2b',
      ambientIntensity: 0.94,
      sunIntensity: 1.05,
      terrainColorA: '#1e2c33',
      terrainColorB: '#2c363e',
      cliffColor: '#2c3742',
      waterColor: '#124361',
      waterDeepColor: '#071b2e',
      waterSunColor: '#ffd28e',
      waterLevel: -3.8,
      hasWater: true,
      asphaltTint: '#2b3038',
      curbA: '#ff9f1c',
      curbB: '#16191f',
      barrierColor: '#95a5b8',
      lampColor: '#ffc973',
      isNight: true,
      bloomStrength: 0.34,
      bloomThreshold: 0.85,
      treeStyle: 'palm',
    },
  },
  {
    id: 'speedway',
    name: 'Solis 500',
    location: 'High-Bank Tri-Oval · 8 Laps',
    difficulty: 'NASCAR',
    laps: 8,
    carCount: 20,
    sensitiveCrashes: true,
    hasPitLane: true,
    maxBankRad: 0.68,  // extreme Daytona/Talladega-style ~39° steep bowl banking!
    bankScale: 3.6,
    roadWidth: 15,     // narrows down to 15m in corners; flares 4x (60m!) at start straight!
    runoffWidth: 3.2,
    accentHex: '#ffcb2e',
    tunnels: [],
    bridges: [],
    controlPoints: [
      [0, 5, 18],       // Frontstretch start/finish line
      [0, 5, -145],     // Tri-oval dogleg entry
      [10, 6, -295],
      [58, 14, -440],   // Turn 1 steep bank entry
      [185, 22, -520],  // Turn 1-2 apex (~39° bank!)
      [340, 22, -510],  // Turn 2 exit
      [455, 13, -415],
      [485, 7, -230],   // Massive Backstretch
      [485, 7, 0],
      [485, 7, 230],
      [452, 14, 415],   // Turn 3 bank entry (~39° bank!)
      [335, 22, 515],   // Turn 3-4 apex
      [182, 22, 515],   // Turn 4 exit
      [58, 14, 430],
      [14, 7, 275],     // Tri-oval frontstretch kink
      [2, 5, 145],
    ],
    palette: {
      skyZenith: '#104e9e',
      skyMid: '#4893e0',
      skyHorizon: '#ffd6a3',
      sunColor: '#fff1d1',
      sunDir: [-0.42, 0.38, -0.82],
      fogColor: '#e6caa8',
      fogDensity: 0.00072,
      ambientSky: '#b7dbff',
      ambientGround: '#877965',
      ambientIntensity: 1.0,
      sunIntensity: 1.85,
      terrainColorA: '#4d7c3e',
      terrainColorB: '#3a622e',
      cliffColor: '#7e838a',
      waterColor: '#1f7fa6',
      waterDeepColor: '#10405c',
      waterSunColor: '#fff0c7',
      waterLevel: -12,
      hasWater: false,
      asphaltTint: '#363a42',
      curbA: '#ffcb2e',
      curbB: '#1c1f26',
      barrierColor: '#e3e6ea',
      lampColor: '#fff1cc',
      isNight: false,
      bloomStrength: 0.22,
      bloomThreshold: 1.02,
      treeStyle: 'palm',
    },
  },
];

export function getTrackDef(id: TrackId): TrackDefinition {
  return TRACK_DEFS.find((t) => t.id === id) ?? TRACK_DEFS[0];
}

function inRangeFrac(frac: number, ranges: TrackTunnel[]): boolean {
  for (const r of ranges) {
    if (frac >= r.startFrac && frac <= r.endFrac) return true;
  }
  return false;
}

export function buildTrack(id: TrackId, sampleCount = 840): BuiltTrack {
  const def = getTrackDef(id);
  const pts = def.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.48);
  const totalLength = curve.getLength();
  const worldUp = new THREE.Vector3(0, 1, 0);

  // First pass: positions, tangents, flat right vectors
  const positions: THREE.Vector3[] = [];
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const u = i / sampleCount;
    positions.push(curve.getPointAt(u));
    tangents.push(curve.getTangentAt(u).normalize());
  }

  // Second pass: signed yaw curvature with smoothing window
  const rawCurv: number[] = new Array(sampleCount).fill(0);
  const ds = totalLength / sampleCount;
  for (let i = 0; i < sampleCount; i++) {
    const tPrev = tangents[(i - 2 + sampleCount) % sampleCount];
    const tNext = tangents[(i + 2) % sampleCount];
    const flatPrev = new THREE.Vector2(tPrev.x, tPrev.z).normalize();
    const flatNext = new THREE.Vector2(tNext.x, tNext.z).normalize();
    // Positive = curving right (clockwise from top-down -Z forward)
    const cross = flatPrev.x * flatNext.y - flatPrev.y * flatNext.x;
    const dot = THREE.MathUtils.clamp(flatPrev.dot(flatNext), -1, 1);
    const angle = Math.atan2(cross, dot);
    rawCurv[i] = angle / (4 * ds);
  }

  const curvatures: number[] = new Array(sampleCount).fill(0);
  const win = 5;
  for (let i = 0; i < sampleCount; i++) {
    let sum = 0;
    for (let k = -win; k <= win; k++) {
      sum += rawCurv[(i + k + sampleCount) % sampleCount];
    }
    curvatures[i] = sum / (win * 2 + 1);
  }

  const baseHalfWidth = def.roadWidth * 0.5;
  const maxLateral = baseHalfWidth + def.runoffWidth;

  // Dynamic smooth road width funnel on Solis 500:
  // 4x WIDE (60m!) across start/finish launch straight -> gracefully narrows to 1x (15m!) into corners!
  const halfWidthAtFrac = (frac: number): number => {
    if (def.id !== 'speedway') return baseHalfWidth;
    let d = Math.abs(frac);
    if (d > 0.5) d = 1 - d; // distance around loop from start/finish line (0.0)
    // Flat full 4x plateau within ±0.085 of start/finish, cosine taper out to ±0.21
    if (d <= 0.085) return baseHalfWidth * 4.0;
    if (d >= 0.21) return baseHalfWidth;
    const t = (d - 0.085) / (0.21 - 0.085); // 0..1
    const smooth = 0.5 + 0.5 * Math.cos(t * Math.PI); // 1 -> 0 smoothly
    return baseHalfWidth * (1.0 + 3.0 * smooth);
  };

  // Build final banked frames
  const samples: TrackSample[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const frac = i / sampleCount;
    const pos = positions[i];
    const tangent = tangents[i];
    const baseRight = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
    const baseUp = new THREE.Vector3().crossVectors(baseRight, tangent).normalize();

    const curv = curvatures[i];
    // Smooth corner banking (gentle so visuals & physics feel great)
    const inTunnel = inRangeFrac(frac, def.tunnels);
    const onBridge = inRangeFrac(frac, def.bridges);
    const bankMult = def.bankScale ?? 1.0;
    const maxBank = def.maxBankRad ?? 0.17;
    const bankScale = (inTunnel || onBridge ? 0.45 : 1.0) * bankMult;
    const bankAngle = THREE.MathUtils.clamp(curv * 6.5 * bankScale, -maxBank, maxBank);

    const up = baseUp.clone().applyAxisAngle(tangent, -bankAngle).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();

    const absCurv = Math.abs(curv);
    // Corner speed envelope for AI
    const gripFactor = Math.sqrt(1 / Math.max(0.004, absCurv * 0.62));
    const targetSpeed = THREE.MathUtils.clamp(gripFactor * 3.9, 32, 82);
    const localHw = halfWidthAtFrac(frac);

    samples.push({
      index: i,
      s: frac * totalLength,
      frac,
      pos,
      tangent,
      up,
      right,
      curvature: curv,
      absCurvature: absCurv,
      bankAngle,
      inTunnel,
      onBridge,
      targetSpeed,
      halfWidth: localHw,
      maxLateral: localHw + def.runoffWidth,
    });
  }

  const halfWidth = baseHalfWidth;

  // Pit lane sits right alongside the wide 4x start/finish straight on Solis 500!
  const pitStartFrac = 0.902;
  const pitEndFrac = 0.142;
  const pitWallStartFrac = 0.922;
  const pitWallEndFrac = 0.122;
  const startMaxLat = halfWidthAtFrac(0) + def.runoffWidth;
  const pitCenterLat = startMaxLat + 4.8;
  const pitOuterLat = startMaxLat + 9.2;
  const stallCount = Math.max(3, def.carCount ?? 6);
  const pitStallFracs: number[] = [];
  for (let i = 0; i < stallCount; i++) {
    // Spread stalls cleanly around frontstretch from 0.934 -> wrapping past 0.0 -> 0.105
    let f = 0.934 + (i / Math.max(1, stallCount - 1)) * 0.171;
    if (f >= 1) f -= 1;
    pitStallFracs.push(f);
  }
  const isInPitZone = (frac: number): boolean =>
    Boolean(def.hasPitLane) && (frac >= pitStartFrac || frac <= pitEndFrac);
  const isOnPitWall = (frac: number): boolean =>
    Boolean(def.hasPitLane) && (frac >= pitWallStartFrac || frac <= pitWallEndFrac);

  const sampleAtS = (s: number): TrackSample => {
    let wrapped = s % totalLength;
    if (wrapped < 0) wrapped += totalLength;
    const idx = Math.floor((wrapped / totalLength) * sampleCount) % sampleCount;
    return samples[idx];
  };

  const queryClosest = (pos: THREE.Vector3, hintIndex?: number): TrackQueryResult => {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < sampleCount) {
      const searchRad = 28;
      for (let off = -searchRad; off <= searchRad; off++) {
        const idx = (hintIndex + off + sampleCount) % sampleCount;
        const p = samples[idx].pos;
        const dx = pos.x - p.x;
        const dz = pos.z - p.z;
        const dy = (pos.y - p.y) * 0.35;
        const d2 = dx * dx + dz * dz + dy * dy;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
      // Fallback full search if unusually far from hint
      if (bestDistSq > 55 * 55) {
        bestDistSq = Infinity;
        for (let i = 0; i < sampleCount; i++) {
          const p = samples[i].pos;
          const dx = pos.x - p.x;
          const dz = pos.z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < sampleCount; i++) {
        const p = samples[i].pos;
        const dx = pos.x - p.x;
        const dz = pos.z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const s0 = samples[bestIdx];
    const diff = new THREE.Vector3().subVectors(pos, s0.pos);
    const along = diff.dot(s0.tangent);
    const sNext = samples[(bestIdx + 1) % sampleCount];
    const sPrev = samples[(bestIdx - 1 + sampleCount) % sampleCount];

    const interpTarget = along >= 0 ? sNext : sPrev;
    const t = THREE.MathUtils.clamp(Math.abs(along) / ds, 0, 1);

    const point = new THREE.Vector3().lerpVectors(s0.pos, interpTarget.pos, t);
    const tangent = new THREE.Vector3().lerpVectors(s0.tangent, interpTarget.tangent, t).normalize();
    const up = new THREE.Vector3().lerpVectors(s0.up, interpTarget.up, t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const lateral = new THREE.Vector3().subVectors(pos, point).dot(right);
    const curvature = THREE.MathUtils.lerp(s0.curvature, interpTarget.curvature, t);

    let s = s0.s + along;
    if (s < 0) s += totalLength;
    if (s >= totalLength) s -= totalLength;

    return {
      sampleIndex: bestIdx,
      s,
      frac: s / totalLength,
      lateral,
      point,
      tangent,
      up,
      right,
      curvature,
      inTunnel: s0.inTunnel,
      onBridge: s0.onBridge,
      halfWidth: THREE.MathUtils.lerp(s0.halfWidth, interpTarget.halfWidth, t),
      maxLateral: THREE.MathUtils.lerp(s0.maxLateral, interpTarget.maxLateral, t),
    };
  };

  return {
    def,
    samples,
    totalLength,
    halfWidth,
    maxLateral,
    pitStartFrac,
    pitEndFrac,
    pitWallStartFrac,
    pitWallEndFrac,
    pitCenterLat,
    pitOuterLat,
    pitStallFracs,
    isInPitZone,
    isOnPitWall,
    queryClosest,
    sampleAtS,
  };
}

/** Generate a normalized SVG path string for track preview cards */
export function buildTrackSvgPath(id: TrackId, size = 120, pad = 12): string {
  const track = buildTrack(id, 140);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of track.samples) {
    if (s.pos.x < minX) minX = s.pos.x;
    if (s.pos.x > maxX) maxX = s.pos.x;
    if (s.pos.z < minZ) minZ = s.pos.z;
    if (s.pos.z > maxZ) maxZ = s.pos.z;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const scale = (size - pad * 2) / Math.max(spanX, spanZ);
  const ox = (size - spanX * scale) * 0.5;
  const oy = (size - spanZ * scale) * 0.5;

  let d = '';
  track.samples.forEach((s, idx) => {
    const x = (s.pos.x - minX) * scale + ox;
    const y = (s.pos.z - minZ) * scale + oy;
    d += `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)} `;
  });
  return d + 'Z';
}
