export type TrackId = 'solis' | 'alpine' | 'midnight';
export type CarId = 'rosso' | 'azure' | 'solaris';
export type GamePhase = 'title' | 'countdown' | 'racing' | 'paused' | 'finished';
export type CameraMode = 'chase' | 'hood' | 'orbit';
export type GraphicsQuality = 'high' | 'balanced' | 'fast';
export type TransmissionMode = 'auto' | 'manual';

export interface CarSpec {
  id: CarId;
  name: string;
  subtitle: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  caliperColor: string;
  topSpeed: number;      // m/s
  accel: number;         // m/s^2
  handling: number;      // grip multiplier
  driftFactor: number;   // drift ease & boost charge multiplier
  boostPower: number;    // extra acceleration/speed multiplier
  statSpeed: number;     // 0-100 display
  statGrip: number;      // 0-100 display
  statDrift: number;     // 0-100 display
}

export const CAR_SPECS: CarSpec[] = [
  {
    id: 'rosso',
    name: 'Rosso Corsa GT',
    subtitle: 'Balanced apex weapon',
    primaryColor: '#d92626',
    secondaryColor: '#1a1d24',
    accentColor: '#f5b82e',
    caliperColor: '#ffbe0b',
    topSpeed: 74,
    accel: 24.5,
    handling: 1.04,
    driftFactor: 1.05,
    boostPower: 1.05,
    statSpeed: 84,
    statGrip: 86,
    statDrift: 85,
  },
  {
    id: 'azure',
    name: 'Azure Stradale',
    subtitle: 'Razor cornering grip',
    primaryColor: '#0f73e6',
    secondaryColor: '#121822',
    accentColor: '#3ef0ff',
    caliperColor: '#3ef0ff',
    topSpeed: 71,
    accel: 26.2,
    handling: 1.18,
    driftFactor: 1.15,
    boostPower: 1.02,
    statSpeed: 76,
    statGrip: 96,
    statDrift: 92,
  },
  {
    id: 'solaris',
    name: 'Solaris RS-V',
    subtitle: 'Brutal straight-line turbo',
    primaryColor: '#f27f0c',
    secondaryColor: '#181414',
    accentColor: '#fff1c1',
    caliperColor: '#ff3d2e',
    topSpeed: 78.5,
    accel: 25.0,
    handling: 0.96,
    driftFactor: 0.98,
    boostPower: 1.18,
    statSpeed: 96,
    statGrip: 78,
    statDrift: 80,
  },
];

export const RIVAL_LIVERIES: Array<{
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  caliper: string;
}> = [
  { name: 'V. Rossi', primary: '#1e9e5a', secondary: '#141918', accent: '#c9f24d', caliper: '#c9f24d' },
  { name: 'K. Takahashi', primary: '#f4f5f7', secondary: '#1b1f29', accent: '#ff3b5c', caliper: '#ff3b5c' },
  { name: 'E. Lindqvist', primary: '#f2c12e', secondary: '#1a1a1d', accent: '#111111', caliper: '#ff4d2e' },
  { name: 'M. Valente', primary: '#1f4e8c', secondary: '#0d1420', accent: '#ff9233', caliper: '#ff9233' },
  { name: 'S. Mercer', primary: '#6f7d8c', secondary: '#161b22', accent: '#27e1c1', caliper: '#27e1c1' },
];

export interface InputState {
  throttle: number;  // 0..1
  brake: number;     // 0..1
  steer: number;     // -1..1 (negative = left, positive = right)
  handbrake: boolean;
  boost: boolean;
  clutch?: boolean;
  shiftUp?: boolean;
  shiftDown?: boolean;
}

export interface RaceResultEntry {
  name: string;
  isPlayer: boolean;
  playerSlot: number; // -1 for AI, 0..2 for human players
  color: string;
  finishTime: number;
  bestLap: number;
  gap: number;
  finished: boolean;
}

export interface PlayerHudSnapshot {
  slot: number;           // 0, 1, 2
  label: string;          // P1, P2, P3
  color: string;
  speedKmh: number;
  rpmNorm: number;        // 0..1
  gear: number;           // -1 = R, 0 = N, 1..6
  clutchEngaged: number;  // 0 = clutch held (open), 1 = fully engaged
  shiftPrompt: boolean;   // redline upshift light
  gearWarning: string | null;
  nitro: number;          // 0..100
  isBoosting: boolean;
  driftActive: boolean;
  driftTier: number;      // 0..3
  driftScore: number;
  driftTotal: number;
  position: number;       // 1..6
  lap: number;            // 1..totalLaps
  currentLapMs: number;
  bestLapMs: number | null;
  lastSplitDeltaMs: number | null;
  wrongWay: boolean;
  slipstreaming: boolean;
  offTrack: boolean;
  airborne: boolean;
  bannerText: string | null;
  bannerTone: 'gold' | 'cyan' | 'red' | 'green';
  cameraMode: CameraMode;
  finished: boolean;
  padConnected: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  playerCount: 1 | 2 | 3;
  transmission: TransmissionMode;
  countdownValue: number; // 3, 2, 1, 0 ("GO!")
  totalCars: number;
  totalLaps: number;
  raceTimeMs: number;
  // Player 1 shortcuts (mirrors players[0])
  speedKmh: number;
  rpmNorm: number;        // 0..1
  gear: number;           // -1 = R, 0 = N, 1..6
  clutchEngaged: number;  // 0 = clutch held (open), 1 = fully engaged
  shiftPrompt: boolean;   // redline upshift light
  gearWarning: string | null;
  nitro: number;          // 0..100
  isBoosting: boolean;
  driftActive: boolean;
  driftTier: number;      // 0..3
  driftScore: number;
  driftTotal: number;
  position: number;       // 1..6
  lap: number;            // 1..totalLaps
  currentLapMs: number;
  bestLapMs: number | null;
  lastSplitDeltaMs: number | null;
  wrongWay: boolean;
  slipstreaming: boolean;
  offTrack: boolean;
  airborne: boolean;
  bannerText: string | null;
  bannerTone: 'gold' | 'cyan' | 'red' | 'green';
  cameraMode: CameraMode;
  muted: boolean;
  trackBestMs: number | null;
  newRecord: boolean;
  players: PlayerHudSnapshot[];
  results: RaceResultEntry[];
}

export interface GhostSample {
  t: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}
