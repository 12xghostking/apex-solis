import * as THREE from 'three';
import { BuiltTrack } from './tracks';
import { CarSpec, InputState, TransmissionMode } from './types';

export interface RacerState {
  id: number;
  name: string;
  isPlayer: boolean;
  playerSlot: number; // -1 for AI, 0..2 for human players
  color: string;
  spec: CarSpec;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;             // radians, 0 faces -Z, increases counter-clockwise
  angularVel: number;
  pitch: number;           // visual body pitch
  roll: number;            // visual body roll
  steerAngle: number;      // current front wheel angle
  wheelSpin: number;
  speed: number;           // signed forward speed m/s
  lateralSpeed: number;    // local right speed m/s
  slipAngle: number;       // radians
  grounded: boolean;
  airborneTime: number;

  // Track progress
  sampleIndex: number;
  s: number;
  lastS: number;
  lateral: number;
  lap: number;             // 1-indexed current lap
  checkpointIndex: number; // sequential sector gate: 0 -> 1 (25%) -> 2 (50%) -> 3 (75%)
  totalProgress: number;   // continuous meters across laps
  finished: boolean;
  finishTime: number;
  lapStartTime: number;
  bestLap: number;
  lastSplitDelta: number | null;
  wrongWay: boolean;
  onCurb: boolean;
  offTrack: boolean;
  inTunnel: boolean;

  // Drift & Nitro mechanics
  driftActive: boolean;
  driftTime: number;
  driftTier: number;       // 0..3
  driftScore: number;
  driftTotal: number;
  driftDir: number;        // -1 left, +1 right
  nitro: number;           // 0..100
  miniTurboTimer: number;
  miniTurboStrength: number;
  isBoosting: boolean;
  slipstreaming: boolean;
  brakeAmount: number;
  gear: number;            // -1 = R, 0 = N, 1..6
  clutchEngaged: number;   // 0 = clutch held (open), 1 = fully engaged
  shiftCutTimer: number;   // brief torque cut on raw mis-shift
  shiftPrompt: boolean;    // redline upshift light
  gearWarning: string | null;
  gearWarningTimer: number;
  rpmNorm: number;         // 0..1
  shiftPopTimer: number;

  // Track-aligned smoothed orientation
  trackUp: THREE.Vector3;
  quat: THREE.Quaternion;

  // Daytona-classic crash & tumble animation state
  crashed: boolean;
  crashTimer: number;      // counts down 2.0s -> auto reset onto track!
  invulnTimer: number;     // brief protection after respawn so you don't re-wreck instantly
  crashSpinVel: number;
  crashFlipVel: number;
  crashPitch: number;
  crashRoll: number;

  // Car durability, tire wear & NASCAR 5s pit-stop state
  health: number;          // 0..100
  tireWear: number;        // 0..100
  inPitLane: boolean;
  pitActive: boolean;
  pitTimer: number;        // counts down 5.0s -> repaired!
  pitCooldown: number;     // brief grace period right after exiting pit box
  pitHint: string | null;

  // Skid history
  prevRearLeft: THREE.Vector3;
  prevRearRight: THREE.Vector3;
  hasPrevSkid: boolean;

  // AI parameters
  aiPreferredLane: number;
  aiLaneTimer: number;
  aiPaceFactor: number;
  aiAggression: number;
}

export interface PhysicsEvents {
  onWallHit?: (racer: RacerState, pos: THREE.Vector3, intensity: number) => void;
  onCarHit?: (a: RacerState, b: RacerState, pos: THREE.Vector3, intensity: number) => void;
  onCrash?: (racer: RacerState, pos: THREE.Vector3, reason: 'wall' | 'car' | 'corner') => void;
  onCrashReset?: (racer: RacerState) => void;
  onPitStart?: (racer: RacerState) => void;
  onPitComplete?: (racer: RacerState) => void;
  onMiniTurbo?: (racer: RacerState, tier: number) => void;
  onGearShift?: (racer: RacerState, newGear: number, upshift: boolean, cleanWithClutch: boolean) => void;
  onLapComplete?: (racer: RacerState, completedLap: number, lapTime: number, isBest: boolean) => void;
  onLand?: (racer: RacerState, intensity: number) => void;
}

const FORWARD_TMP = new THREE.Vector3();
const RIGHT_TMP = new THREE.Vector3();
const UP_TMP = new THREE.Vector3();
const MAT_TMP = new THREE.Matrix4();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

export function createRacer(
  id: number,
  name: string,
  isPlayer: boolean,
  color: string,
  spec: CarSpec,
  track: BuiltTrack,
  gridSlot: number,
  playerSlot = -1
): RacerState {
  // Staggered grid: spacious 4-WIDE (5 rows) launch inside the 4x start funnel on Solis 500!
  const colsPerRow = (track.def.carCount ?? 6) >= 12 ? 4 : 2;
  const row = Math.floor(gridSlot / colsPerRow);
  const colIdx = gridSlot % colsPerRow;
  const startS = (track.totalLength - 12 - row * 10.2) % track.totalLength;
  const s = track.sampleAtS(startS);
  const latSpacing = colsPerRow === 4 ? 9.5 : 4.2;
  const lat = (colIdx - (colsPerRow - 1) * 0.5) * latSpacing;
  const pos = s.pos.clone().addScaledVector(s.right, lat);
  pos.y += 0.08;
  // Yaw faces forward along tangent (-Z local faces tangent)
  const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);

  const racer: RacerState = {
    id,
    name,
    isPlayer,
    playerSlot,
    color,
    spec,
    pos,
    vel: new THREE.Vector3(),
    yaw,
    angularVel: 0,
    pitch: 0,
    roll: 0,
    steerAngle: 0,
    wheelSpin: 0,
    speed: 0,
    lateralSpeed: 0,
    slipAngle: 0,
    grounded: true,
    airborneTime: 0,
    sampleIndex: s.index,
    s: startS,
    lastS: startS,
    lateral: lat,
    lap: 1,
    checkpointIndex: 0,
    totalProgress: startS - track.totalLength, // slightly negative before crossing start
    finished: false,
    finishTime: 0,
    lapStartTime: 0,
    bestLap: Infinity,
    lastSplitDelta: null,
    wrongWay: false,
    onCurb: false,
    offTrack: false,
    inTunnel: false,
    driftActive: false,
    driftTime: 0,
    driftTier: 0,
    driftScore: 0,
    driftTotal: 0,
    driftDir: 0,
    nitro: 40, // start with partial nitro so player can feel boost quickly!
    miniTurboTimer: 0,
    miniTurboStrength: 0,
    isBoosting: false,
    slipstreaming: false,
    brakeAmount: 0,
    gear: 1,
    clutchEngaged: 1,
    shiftCutTimer: 0,
    shiftPrompt: false,
    gearWarning: null,
    gearWarningTimer: 0,
    rpmNorm: 0.25,
    shiftPopTimer: 0,
    crashed: false,
    crashTimer: 0,
    invulnTimer: 0,
    crashSpinVel: 0,
    crashFlipVel: 0,
    crashPitch: 0,
    crashRoll: 0,
    health: 100,
    tireWear: 100,
    inPitLane: false,
    pitActive: false,
    pitTimer: 0,
    pitCooldown: 0,
    pitHint: null,
    trackUp: s.up.clone(),
    quat: new THREE.Quaternion(),
    prevRearLeft: new THREE.Vector3(),
    prevRearRight: new THREE.Vector3(),
    hasPrevSkid: false,
    aiPreferredLane: lat,
    aiLaneTimer: 1.5 + Math.random() * 2.5,
    // Bots are +30% faster & fiercely aggressive!
    aiPaceFactor: 1.12 + ((track.def.carCount ?? 6) - gridSlot) * 0.006 + (Math.random() - 0.5) * 0.03,
    aiAggression: 1.45 + Math.random() * 0.4,
  };

  syncRacerOrientation(racer, 1);
  return racer;
}

export function resetRacerToTrack(racer: RacerState, track: BuiltTrack): void {
  const s = track.samples[racer.sampleIndex];
  racer.pos.copy(s.pos).addScaledVector(s.up, 0.25);
  racer.vel.set(0, 0, 0);
  racer.yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
  racer.angularVel = 0;
  racer.speed = 0;
  racer.lateralSpeed = 0;
  racer.pitch = 0;
  racer.roll = 0;
  racer.driftActive = false;
  racer.driftTime = 0;
  racer.driftTier = 0;
  racer.driftScore = 0;
  racer.hasPrevSkid = false;
  racer.wrongWay = false;
  racer.grounded = true;
  racer.airborneTime = 0;
  racer.crashed = false;
  racer.crashTimer = 0;
  racer.crashSpinVel = 0;
  racer.crashFlipVel = 0;
  racer.crashPitch = 0;
  racer.crashRoll = 0;
  racer.invulnTimer = 1.6;
  racer.trackUp.copy(s.up);
  syncRacerOrientation(racer, 1);
}

/** Triggers a dramatic Daytona-style spin + barrel-roll crash that auto-resets after 2.0 seconds! */
export function triggerRacerCrash(
  racer: RacerState,
  reason: 'wall' | 'car' | 'corner',
  events: PhysicsEvents,
  launchUp = 8.5,
  spinSign = 0
): void {
  if (racer.crashed || racer.invulnTimer > 0) return;
  racer.crashed = true;
  racer.crashTimer = 2.0; // EXACTLY 2-second crash reset requested!
  racer.driftActive = false;
  racer.driftTier = 0;
  racer.driftScore = 0;
  racer.isBoosting = false;
  racer.miniTurboTimer = 0;
  const dir = spinSign !== 0 ? Math.sign(spinSign) : Math.random() < 0.5 ? -1 : 1;
  racer.crashSpinVel = dir * (6.8 + Math.random() * 4.5);
  racer.crashFlipVel = dir * (5.2 + Math.random() * 3.8);
  racer.vel.y = Math.max(racer.vel.y, launchUp);
  racer.grounded = false;
  racer.airborneTime = 0;
  // Crashes wear down chassis/engine health & tires — requiring a pit stop on Solis 500!
  const dmg = 18 + Math.random() * 10;
  racer.health = Math.max(8, racer.health - dmg);
  racer.tireWear = Math.max(20, racer.tireWear - (12 + Math.random() * 6));
  events.onCrash?.(racer, racer.pos.clone().add(new THREE.Vector3(0, 0.85, 0)), reason);
}

function syncRacerOrientation(racer: RacerState, blend: number): void {
  const fX = -Math.sin(racer.yaw);
  const fZ = -Math.cos(racer.yaw);
  FORWARD_TMP.set(fX, 0, fZ);
  // Project forward onto plane perpendicular to trackUp
  const dot = FORWARD_TMP.dot(racer.trackUp);
  FORWARD_TMP.addScaledVector(racer.trackUp, -dot).normalize();
  RIGHT_TMP.crossVectors(FORWARD_TMP, racer.trackUp).normalize();
  UP_TMP.copy(racer.trackUp).normalize();

  // Build matrix where local -Z is FORWARD_TMP, +X is RIGHT_TMP, +Y is UP_TMP
  MAT_TMP.makeBasis(RIGHT_TMP, UP_TMP, FORWARD_TMP.clone().negate());
  const targetQ = new THREE.Quaternion().setFromRotationMatrix(MAT_TMP);
  if (blend >= 0.999) {
    racer.quat.copy(targetQ);
  } else {
    racer.quat.slerp(targetQ, blend);
  }
}

function sNearOrFallbackHalfWidth(track: BuiltTrack, s: number): number {
  return track.sampleAtS(s).halfWidth;
}

export function computeAiInput(
  racer: RacerState,
  allRacers: RacerState[],
  track: BuiltTrack,
  dt: number,
  playerRef: RacerState | null,
  isAttract: boolean
): InputState {
  // Aggressive AI Pit-Stop decision: pit into YOUR OWN assigned box when damaged or tires worn!
  const qFrac = racer.s / track.totalLength;
  const wantPit =
    !isAttract &&
    Boolean(track.def.hasPitLane) &&
    racer.pitCooldown <= 0 &&
    !racer.crashed &&
    (racer.health < 56 || racer.tireWear < 46);

  const ownStallFrac = track.pitStallFracs[racer.id % track.pitStallFracs.length];
  let distToStall = ownStallFrac - qFrac;
  if (distToStall < -0.5) distToStall += 1;
  if (distToStall > 0.5) distToStall -= 1;
  const distToStallMeters = distToStall * track.totalLength;

  // Steer cleanly onto pit apron through the wide OPEN Pit Entry (before wall starts) OR keep navigating inside pit lane!
  const inEntryWindow = qFrac >= track.pitStartFrac && qFrac < track.pitWallStartFrac - 0.002;
  const commitPitEntry =
    wantPit && (racer.inPitLane || inEntryWindow);

  if (commitPitEntry) {
    const lookPt = track.sampleAtS(racer.s + (racer.inPitLane ? 14 : 18));
    const pitTarget = lookPt.pos.clone().addScaledVector(lookPt.right, lookPt.maxLateral + 4.8);
    const toPit = new THREE.Vector3().subVectors(pitTarget, racer.pos);
    const desiredYaw = Math.atan2(-toPit.x, -toPit.z);
    let yawErr = desiredYaw - racer.yaw;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;
    const steer = THREE.MathUtils.clamp(-yawErr * 2.5, -1, 1);

    // Approach speed smoothly slows to stop inside assigned box!
    let targetSpd = 26;
    if (distToStallMeters < 55 && distToStallMeters > -4) {
      targetSpd = THREE.MathUtils.clamp(distToStallMeters * 0.5, 4, 24);
    }
    if (distToStallMeters < 8.5 && distToStallMeters > -6) {
      targetSpd = 0; // stop cleanly in own stall!
    }
    return {
      throttle: racer.speed < targetSpd - 1.5 ? 0.85 : 0,
      brake: racer.speed > targetSpd + 1.5 ? 0.95 : 0,
      steer,
      handbrake: false,
      boost: false,
    };
  }

  // Exiting pit lane after a repair: stay dead-center down pit road past the end of the pit wall, THEN merge left!
  if (racer.inPitLane) {
    const noseFrac = track.sampleAtS(racer.s + 6).frac;
    const wallStillBeside = track.isOnPitWall(qFrac) || track.isOnPitWall(noseFrac);
    const pitLook = track.sampleAtS(racer.s + (wallStillBeside ? 14 : 20));
    const exitLane = wallStillBeside
      ? pitLook.maxLateral + 4.8
      : Math.max(pitLook.halfWidth * 0.72, pitLook.maxLateral - 6.0);
    const exitPt = pitLook.pos.clone().addScaledVector(pitLook.right, exitLane);
    const toExit = new THREE.Vector3().subVectors(exitPt, racer.pos);
    const desiredYaw = Math.atan2(-toExit.x, -toExit.z);
    let yawErr = desiredYaw - racer.yaw;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;
    return {
      throttle: wallStillBeside ? 0.95 : 0.75,
      brake: 0,
      steer: THREE.MathUtils.clamp(-yawErr * 2.6, -1, 1),
      handbrake: false,
      boost: false,
    };
  }

  racer.aiLaneTimer -= dt;
  if (racer.aiLaneTimer <= 0) {
    racer.aiLaneTimer = 0.65 + Math.random() * 0.95; // fierce rapid lane switches
    racer.aiPreferredLane = (Math.random() - 0.5) * (sNearOrFallbackHalfWidth(track, racer.s) * 1.45);
  }

  const speedMag = Math.max(12, Math.abs(racer.speed));
  const lookAheadDist = THREE.MathUtils.clamp(speedMag * 0.52 + 13, 18, 48);
  const farDist = lookAheadDist + 22;

  const sNear = track.sampleAtS(racer.s + lookAheadDist);
  const sFar = track.sampleAtS(racer.s + farDist);

  // Hard apex diving & tight pack drafting
  const apexBias = THREE.MathUtils.clamp(sNear.curvature * 195, -1, 1) * (sNear.halfWidth * 0.78);
  let targetLane = racer.aiPreferredLane * 0.3 + apexBias * 0.7;

  // Aggressive late overtaking + defensive blocking against player behind!
  for (const other of allRacers) {
    if (other.id === racer.id) continue;
    let ds = other.s - racer.s;
    if (ds < -track.totalLength * 0.5) ds += track.totalLength;
    if (ds > track.totalLength * 0.5) ds -= track.totalLength;
    if (other.crashed && ds > 2 && ds < 26 && Math.abs(other.lateral - targetLane) < 3.4) {
      targetLane += other.lateral > targetLane ? -4.8 : 4.8;
    } else if (ds > 2 && ds < 12 && Math.abs(other.lateral - targetLane) < 2.2) {
      // Razor-close late pass moves!
      targetLane += other.lateral > targetLane ? -2.8 : 2.8;
    } else if (!isAttract && other.playerSlot >= 0 && ds < -3 && ds > -18 && Math.abs(other.lateral - racer.lateral) < 4.2) {
      // Defensive block! Shift toward the player's lane to make them fight for the overtake!
      targetLane = THREE.MathUtils.lerp(targetLane, other.lateral, 0.32);
    }
  }
  targetLane = THREE.MathUtils.clamp(targetLane, -sNear.halfWidth + 1.4, sNear.halfWidth - 1.4);

  const targetPt = sNear.pos.clone().addScaledVector(sNear.right, targetLane);
  const toTarget = new THREE.Vector3().subVectors(targetPt, racer.pos);
  const desiredYaw = Math.atan2(-toTarget.x, -toTarget.z);
  let yawErr = desiredYaw - racer.yaw;
  while (yawErr > Math.PI) yawErr -= Math.PI * 2;
  while (yawErr < -Math.PI) yawErr += Math.PI * 2;

  const steer = THREE.MathUtils.clamp(-yawErr * 3.1, -1, 1);

  // Bots are genuinely +30% faster and push relentlessly!
  let rubber = 1.0;
  if (!isAttract && playerRef && !racer.isPlayer) {
    const gap = racer.totalProgress - playerRef.totalProgress;
    if (gap > 220) rubber = 0.98;
    else if (gap < -40) rubber = 1.15;
  }

  const maxCurv = Math.max(sNear.absCurvature, sFar.absCurvature);
  const cornerSpeed = Math.min(sNear.targetSpeed, sFar.targetSpeed) * racer.aiPaceFactor * rubber * 1.30;
  const wantBoost =
    racer.nitro > 12 &&
    maxCurv < 0.015 &&
    Math.abs(yawErr) < 0.2 &&
    !isAttract;

  let throttle = 1;
  let brake = 0;
  if (racer.speed > cornerSpeed + 15) {
    throttle = 0.35;
    brake = THREE.MathUtils.clamp((racer.speed - cornerSpeed) / 26, 0.18, 0.65);
  } else if (racer.speed > cornerSpeed + 6) {
    throttle = 0.85;
  }

  const handbrake = Math.abs(yawErr) > 0.7 && racer.speed > 40;

  return {
    throttle,
    brake,
    steer,
    handbrake,
    boost: wantBoost,
  };
}

export function stepRacerPhysics(
  racer: RacerState,
  input: InputState,
  allRacers: RacerState[],
  track: BuiltTrack,
  dt: number,
  raceClock: number,
  canDrive: boolean,
  events: PhysicsEvents,
  transmission: TransmissionMode = 'auto'
): void {
  const isManual = transmission === 'manual' && racer.playerSlot >= 0;
  const effectiveInput: InputState = canDrive
    ? input
    : { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, clutch: false };

  // Keep cars solidly pinned on the starting grid during countdown while allowing revving
  if (!canDrive) {
    racer.vel.set(0, 0, 0);
    racer.speed = 0;
    racer.lateralSpeed = 0;
    racer.angularVel = 0;
    racer.brakeAmount = 0.35;
    racer.gear = 1;
    racer.clutchEngaged = isManual && input.clutch ? 0 : 1;
    const revTarget = input.throttle > 0.05 ? 0.86 + Math.sin(raceClock * 38) * 0.04 : 0.22;
    racer.rpmNorm = THREE.MathUtils.lerp(racer.rpmNorm, revTarget, Math.min(1, dt * 10));
    racer.driftActive = false;
    racer.isBoosting = false;
    return;
  }

  if (racer.invulnTimer > 0) {
    racer.invulnTimer = Math.max(0, racer.invulnTimer - dt);
  }
  if (racer.pitCooldown > 0) {
    racer.pitCooldown = Math.max(0, racer.pitCooldown - dt);
  }

  // --- 5-Second Live NASCAR Pit Stop (only inside YOUR OWN assigned team stall!) ---
  if (racer.pitActive) {
    racer.pitTimer -= dt;
    racer.vel.set(0, 0, 0);
    racer.speed = 0;
    racer.lateralSpeed = 0;
    racer.brakeAmount = 0.5;
    racer.rpmNorm = THREE.MathUtils.lerp(racer.rpmNorm, 0.18, Math.min(1, dt * 8));
    racer.health = Math.min(100, racer.health + dt * 20);
    racer.tireWear = Math.min(100, racer.tireWear + dt * 20);
    racer.nitro = Math.min(100, racer.nitro + dt * 20);
    racer.pitHint = `PIT STOP • ${Math.max(0, racer.pitTimer).toFixed(1)}s`;
    if (racer.pitTimer <= 0) {
      racer.pitActive = false;
      racer.pitTimer = 0;
      racer.pitCooldown = 4.0;
      racer.health = 100;
      racer.tireWear = 100;
      racer.nitro = 100;
      racer.pitHint = null;
      // Launch crisply straight down pit lane out of box!
      const st = track.samples[racer.sampleIndex];
      racer.yaw = Math.atan2(-st.tangent.x, -st.tangent.z);
      racer.angularVel = 0;
      racer.vel.copy(st.tangent).multiplyScalar(18);
      racer.speed = 18;
      syncRacerOrientation(racer, 1);
      events.onPitComplete?.(racer);
    }
    return;
  }

  // --- Daytona-classic tumbling crash physics (auto-resets after 2.0s!) ---
  if (racer.crashed) {
    racer.crashTimer -= dt;
    racer.yaw += racer.crashSpinVel * dt;
    racer.crashRoll += racer.crashFlipVel * dt;
    racer.crashPitch += racer.crashFlipVel * 0.48 * dt;
    racer.crashSpinVel *= Math.exp(-0.9 * dt);
    racer.crashFlipVel *= Math.exp(-0.85 * dt);

    // Tumble & bounce across the asphalt so trailing cars can pile up!
    racer.vel.x *= Math.exp(-1.15 * dt);
    racer.vel.z *= Math.exp(-1.15 * dt);
    racer.vel.y -= 26.5 * dt;
    racer.pos.x += racer.vel.x * dt;
    racer.pos.y += racer.vel.y * dt;
    racer.pos.z += racer.vel.z * dt;

    const qc = track.queryClosest(racer.pos, racer.sampleIndex);
    racer.sampleIndex = qc.sampleIndex;
    const roadYc = qc.point.y + qc.lateral * qc.right.y;
    if (racer.pos.y <= roadYc) {
      racer.pos.y = roadYc;
      if (Math.abs(racer.vel.y) > 2.5) {
        racer.vel.y = -racer.vel.y * 0.42;
      } else {
        racer.vel.y = 0;
      }
      racer.vel.x *= 0.96;
      racer.vel.z *= 0.96;
    }

    // Keep tumbling wreck inside the track catch-fence / barrier (matches 4x start funnel!)
    const railLimit = qc.maxLateral - 1.3;
    if (Math.abs(qc.lateral) > railLimit) {
      const sign = Math.sign(qc.lateral);
      racer.pos.addScaledVector(qc.right, -sign * (Math.abs(qc.lateral) - railLimit));
      const vn = racer.vel.x * qc.right.x + racer.vel.z * qc.right.z;
      if (vn * sign > 0) {
        racer.vel.x -= qc.right.x * vn * 1.45;
        racer.vel.z -= qc.right.z * vn * 1.45;
      }
    }

    racer.pitch = racer.crashPitch;
    racer.roll = racer.crashRoll;
    racer.speed = Math.hypot(racer.vel.x, racer.vel.z);
    syncRacerOrientation(racer, 1);

    if (racer.crashTimer <= 0) {
      // Smooth rolling respawn onto track centerline after 2.0 seconds!
      const sr = track.samples[racer.sampleIndex];
      resetRacerToTrack(racer, track);
      const launchSpd = track.def.sensitiveCrashes ? 28 : 16;
      racer.vel.copy(sr.tangent).multiplyScalar(launchSpd);
      racer.speed = launchSpd;
      events.onCrashReset?.(racer);
    }
    return;
  }

  // Handle Manual Clutch engagement & edge-triggered gear shifting
  const GEAR_MAX_KMH = [0, 68, 114, 162, 214, 268, 345];
  const GEAR_TORQUE = [0, 1.38, 1.22, 1.08, 0.98, 0.90, 0.84];

  if (racer.shiftCutTimer > 0) racer.shiftCutTimer = Math.max(0, racer.shiftCutTimer - dt);
  if (racer.gearWarningTimer > 0) {
    racer.gearWarningTimer = Math.max(0, racer.gearWarningTimer - dt);
    if (racer.gearWarningTimer <= 0) racer.gearWarning = null;
  }

  const prevClutch = racer.clutchEngaged;
  if (isManual) {
    const targetClutch = effectiveInput.clutch ? 0.0 : 1.0;
    racer.clutchEngaged = THREE.MathUtils.lerp(racer.clutchEngaged, targetClutch, Math.min(1, dt * 16));

    // Process requested gear shift
    if (effectiveInput.shiftUp || effectiveInput.shiftDown) {
      const prevG = racer.gear;
      const nextG = effectiveInput.shiftUp ? Math.min(6, prevG + 1) : Math.max(-1, prevG - 1);
      if (nextG !== prevG) {
        const usedClutch = Boolean(effectiveInput.clutch || racer.clutchEngaged < 0.45 || Math.abs(racer.speed) < 3);
        racer.gear = nextG;
        if (usedClutch) {
          if (nextG > prevG && nextG >= 1) {
            racer.shiftPopTimer = 0.16;
            racer.gearWarning = nextG >= 2 && racer.rpmNorm > 0.78 ? 'PERFECT SHIFT' : null;
            racer.gearWarningTimer = racer.gearWarning ? 0.8 : 0;
          }
        } else {
          // Grinding raw shift without clutch!
          racer.shiftCutTimer = 0.28;
          racer.gearWarning = 'HOLD CLUTCH!';
          racer.gearWarningTimer = 1.1;
        }
        events.onGearShift?.(racer, nextG, nextG > prevG, usedClutch);
      }
    }

    // Clutch-kick drift burst! Releasing clutch from high free-rev kicks rear tires loose!
    if (prevClutch < 0.35 && racer.clutchEngaged >= 0.35 && racer.rpmNorm > 0.75 && Math.abs(effectiveInput.steer) > 0.2 && racer.speed > 16) {
      racer.driftActive = true;
      racer.driftDir = Math.sign(effectiveInput.steer);
      racer.driftTime = Math.max(racer.driftTime, 0.35);
      racer.gearWarning = 'CLUTCH KICK!';
      racer.gearWarningTimer = 0.9;
    }
  } else {
    racer.clutchEngaged = 1.0;
    racer.gearWarning = null;
  }

  // Query closest point on track
  const q = track.queryClosest(racer.pos, racer.sampleIndex);
  racer.sampleIndex = q.sampleIndex;
  racer.lastS = racer.s;
  racer.s = q.s;
  racer.lateral = q.lateral;
  racer.inTunnel = q.inTunnel;

  // Surface detection & Pit Lane state (uses dynamic halfWidth/maxLateral along 4x funnel!)
  const qFrac = q.s / track.totalLength;
  const inPitZone = track.isInPitZone(qFrac);
  const absLat = Math.abs(q.lateral);
  const localPitCenter = q.maxLateral + 4.8;
  racer.inPitLane = Boolean(track.def.hasPitLane && inPitZone && q.lateral > q.maxLateral - 0.5);
  racer.onCurb = !racer.inPitLane && absLat > q.halfWidth - 0.3 && absLat <= q.halfWidth + 1.35;
  racer.offTrack = !racer.inPitLane && absLat > q.halfWidth + 1.25;

  // Assigned Pit Stall detection for ALL 20 racers (players AND AI bots must pit in THEIR OWN box!)
  racer.pitHint = null;
  if (track.def.hasPitLane && canDrive && racer.pitCooldown <= 0) {
    const ownSlot = racer.id % track.pitStallFracs.length;
    const ownFrac = track.pitStallFracs[ownSlot];
    if (racer.inPitLane) {
      let dOwn = Math.abs(qFrac - ownFrac);
      if (dOwn > 0.5) dOwn = 1 - dOwn;
      const distOwnMeters = dOwn * track.totalLength;

      let inWrongBox = false;
      if (racer.playerSlot >= 0) {
        for (let b = 0; b < track.pitStallFracs.length; b++) {
          if (b === ownSlot) continue;
          let dOther = Math.abs(qFrac - track.pitStallFracs[b]);
          if (dOther > 0.5) dOther = 1 - dOther;
          if (dOther * track.totalLength < 7.5 && Math.abs(q.lateral - localPitCenter) < 4.5) {
            inWrongBox = true;
            break;
          }
        }
      }

      if (inWrongBox) {
        racer.pitHint = `WRONG STALL! GO TO BOX ${ownSlot + 1}`;
      } else if (distOwnMeters < (racer.playerSlot >= 0 ? 8.5 : 10.5) && Math.abs(q.lateral - localPitCenter) < 4.8) {
        if (Math.abs(racer.speed) < 22) {
          // Lock car into its team stall for 5.0 seconds!
          racer.pitActive = true;
          racer.pitTimer = 5.0;
          const stallSample = track.sampleAtS(ownFrac * track.totalLength);
          racer.pos.copy(stallSample.pos).addScaledVector(stallSample.right, stallSample.maxLateral + 4.8);
          racer.yaw = Math.atan2(-stallSample.tangent.x, -stallSample.tangent.z);
          racer.vel.set(0, 0, 0);
          racer.speed = 0;
          racer.lateralSpeed = 0;
          syncRacerOrientation(racer, 1);
          events.onPitStart?.(racer);
          return;
        } else if (racer.playerSlot >= 0) {
          racer.pitHint = `BOX ${ownSlot + 1} • BRAKE TO PIT!`;
        }
      } else if (racer.playerSlot >= 0) {
        racer.pitHint = `PIT LANE • BOX ${ownSlot + 1}`;
      }
    } else if (racer.playerSlot >= 0 && (racer.health < 50 || racer.tireWear < 42)) {
      racer.pitHint = `DAMAGE! PIT RIGHT (BOX ${ownSlot + 1})`;
    }
  }

  // Gradual tire wear during high-speed cornering & drifting
  if (canDrive && racer.grounded && Math.abs(racer.speed) > 25) {
    const cornerLoad = Math.abs(q.curvature) * 14 + (racer.driftActive ? 1.8 : 0);
    const wearRate = (track.def.hasPitLane ? 0.42 : 0.14) * (0.35 + cornerLoad);
    racer.tireWear = Math.max(25, racer.tireWear - wearRate * dt);
  }

  // Check wrong way
  const forwardX = -Math.sin(racer.yaw);
  const forwardZ = -Math.cos(racer.yaw);
  const forwardDot = forwardX * q.tangent.x + forwardZ * q.tangent.z;
  racer.wrongWay = canDrive && racer.speed > 6 && forwardDot < -0.35;

  // Local axes in world XZ plane
  const rightX = Math.cos(racer.yaw);
  const rightZ = -Math.sin(racer.yaw);

  let vFwd = racer.vel.x * forwardX + racer.vel.z * forwardZ;
  let vLat = racer.vel.x * rightX + racer.vel.z * rightZ;

  // Smooth steering
  const targetSteer = -effectiveInput.steer; // positive steerAngle turns left (+yaw)
  racer.steerAngle = THREE.MathUtils.lerp(racer.steerAngle, targetSteer * 0.56, Math.min(1, dt * 11));

  // Drift engagement / exit logic
  const isTurningHard = Math.abs(effectiveInput.steer) > 0.28;
  const speedAbs = Math.abs(vFwd);

  if (
    canDrive &&
    racer.grounded &&
    speedAbs > 21 &&
    (effectiveInput.handbrake || (effectiveInput.brake > 0.35 && isTurningHard && vFwd > 28))
  ) {
    if (!racer.driftActive && Math.abs(effectiveInput.steer) > 0.15) {
      racer.driftActive = true;
      racer.driftDir = Math.sign(effectiveInput.steer);
    }
  } else if (racer.driftActive && (!effectiveInput.handbrake && (Math.abs(effectiveInput.steer) < 0.12 || speedAbs < 18))) {
    // Release drift -> trigger Mini-Turbo if charged!
    if (racer.driftTier >= 1) {
      const durations = [0, 0.85, 1.45, 2.15];
      const strengths = [0, 1.24, 1.38, 1.54];
      racer.miniTurboTimer = Math.max(racer.miniTurboTimer, durations[racer.driftTier]);
      racer.miniTurboStrength = Math.max(racer.miniTurboStrength, strengths[racer.driftTier]);
      events.onMiniTurbo?.(racer, racer.driftTier);
    }
    racer.driftTotal += Math.round(racer.driftScore);
    racer.driftActive = false;
    racer.driftTime = 0;
    racer.driftTier = 0;
    racer.driftScore = 0;
    racer.driftDir = 0;
  }

  // Update active drift charge & tiers
  if (racer.driftActive && racer.grounded && speedAbs > 18) {
    racer.driftTime += dt * racer.spec.driftFactor;
    const scoreRate = speedAbs * (0.9 + Math.min(0.8, Math.abs(vLat) * 0.05));
    racer.driftScore += scoreRate * dt * 14;
    racer.nitro = Math.min(100, racer.nitro + dt * 14.5 * racer.spec.driftFactor);
    if (racer.driftTime >= 2.5) racer.driftTier = 3;
    else if (racer.driftTime >= 1.5) racer.driftTier = 2;
    else if (racer.driftTime >= 0.65) racer.driftTier = 1;
    else racer.driftTier = 0;
  } else if (racer.driftActive && speedAbs <= 18) {
    racer.driftActive = false;
    racer.driftTime = 0;
    racer.driftTier = 0;
    racer.driftScore = 0;
  }

  // Slipstream detection (behind another car in close cone)
  racer.slipstreaming = false;
  if (canDrive && vFwd > 28) {
    for (const other of allRacers) {
      if (other.id === racer.id) continue;
      let ds = other.s - racer.s;
      if (ds < -track.totalLength * 0.5) ds += track.totalLength;
      if (ds > track.totalLength * 0.5) ds -= track.totalLength;
      if (ds > 5 && ds < 28 && Math.abs(other.lateral - racer.lateral) < 3.4) {
        racer.slipstreaming = true;
        racer.nitro = Math.min(100, racer.nitro + dt * 5.0);
        break;
      }
    }
  }

  // Manual Nitro Boost + Mini-Turbo handling
  if (racer.miniTurboTimer > 0) {
    racer.miniTurboTimer = Math.max(0, racer.miniTurboTimer - dt);
  }
  const manualBoost = canDrive && effectiveInput.boost && racer.nitro > (racer.isBoosting ? 1 : 8);
  if (manualBoost) {
    racer.nitro = Math.max(0, racer.nitro - dt * 28);
  } else if (canDrive && !racer.driftActive) {
    // Tiny passive trickle so nitro always feels active
    racer.nitro = Math.min(100, racer.nitro + dt * 1.4);
  }
  racer.isBoosting = manualBoost || racer.miniTurboTimer > 0;

  // Compute longitudinal acceleration:
  // - Strong speed penalty on low HP forces smart pit stops!
  // - AI bots run +30% faster to make packs aggressive & relentless!
  const surfaceDrag = racer.offTrack ? 1.85 : 1.0;
  const surfaceTopMult = racer.offTrack ? 0.72 : 1.0;
  const healthNorm = THREE.MathUtils.clamp(racer.health / 100, 0, 1);
  const healthMult = 0.34 + 0.66 * Math.pow(healthNorm, 0.85);
  const aiBoostMult = racer.playerSlot < 0 ? 1.30 : 1.0;
  const pitSpeedCap = racer.inPitLane ? 0.44 : 1.0;
  let topSpeed = racer.spec.topSpeed * aiBoostMult * surfaceTopMult * healthMult * pitSpeedCap;
  let accelMult = aiBoostMult * healthMult;

  if (manualBoost) {
    topSpeed *= 1.24 * (0.94 + racer.spec.boostPower * 0.08);
    accelMult *= 1.65 * racer.spec.boostPower;
  }
  if (racer.miniTurboTimer > 0) {
    topSpeed = Math.max(topSpeed, racer.spec.topSpeed * Math.min(1.36, racer.miniTurboStrength));
    accelMult = Math.max(accelMult, 1.85);
  }
  if (racer.slipstreaming) {
    // Stronger authentic NASCAR draft slingshot on Solis 500!
    topSpeed += track.def.hasPitLane ? 9.5 : 5.5;
    accelMult *= track.def.hasPitLane ? 1.28 : 1.18;
  }

  let longAccel = 0;
  racer.brakeAmount = 0;
  if (effectiveInput.throttle > 0) {
    if (isManual) {
      const clutchMult = racer.shiftCutTimer > 0 ? 0.12 : racer.clutchEngaged;
      if (racer.gear === 0) {
        // Neutral: free-rev engine only, no drive force
        longAccel += 0;
      } else if (racer.gear === -1) {
        // Reverse gear driven by throttle
        if (vFwd > -20) {
          longAccel -= 18.5 * effectiveInput.throttle * clutchMult;
        }
      } else {
        const gIdx = THREE.MathUtils.clamp(racer.gear, 1, 6);
        const gearMaxMs = (GEAR_MAX_KMH[gIdx] / 3.6) * (manualBoost || racer.miniTurboTimer > 0 ? 1.18 : 1.0);
        const speedKmh = Math.max(0, vFwd * 3.6);
        const gearLoKmh = gIdx === 1 ? 0 : GEAR_MAX_KMH[gIdx - 1] * 0.56;
        // Lugging penalty if in too high gear at low speed
        const lugMult = speedKmh < gearLoKmh * 0.65 && gIdx >= 3 ? 0.58 : 1.0;
        // Rev limiter cuts power right past redline!
        const redlineMult = vFwd >= gearMaxMs ? 0.08 : vFwd >= gearMaxMs * 0.94 ? 0.58 : 1.0;
        const speedRatio = Math.max(0, vFwd / topSpeed);
        const powerCurve = Math.max(0.22, 1.0 - Math.pow(speedRatio, 1.85) * 0.78);
        longAccel += racer.spec.accel * GEAR_TORQUE[gIdx] * lugMult * redlineMult * clutchMult * effectiveInput.throttle * powerCurve * accelMult;
      }
    } else {
      const speedRatio = Math.max(0, vFwd / topSpeed);
      const powerCurve = Math.max(0.18, 1.0 - Math.pow(speedRatio, 1.85) * 0.88);
      longAccel += racer.spec.accel * effectiveInput.throttle * powerCurve * accelMult;
    }
  }
  if (effectiveInput.brake > 0) {
    if (vFwd > 1.5) {
      longAccel -= 44 * effectiveInput.brake;
      racer.brakeAmount = effectiveInput.brake;
    } else if (!isManual) {
      longAccel -= 16 * effectiveInput.brake; // auto reverse
      racer.brakeAmount = 0.85;
    } else if (vFwd < -0.5) {
      longAccel += 36 * effectiveInput.brake; // brake while reversing in manual
      racer.brakeAmount = effectiveInput.brake;
    } else {
      racer.brakeAmount = effectiveInput.brake;
    }
  }
  if (effectiveInput.handbrake && vFwd > 2) {
    longAccel -= 8.5;
    racer.brakeAmount = Math.max(racer.brakeAmount, 0.7);
  }

  // Rolling resistance + aero drag
  const drag = (0.35 + vFwd * vFwd * 0.00052) * surfaceDrag;
  longAccel -= Math.sign(vFwd) * drag * (vFwd === 0 ? 0 : 1);

  if (racer.grounded) {
    vFwd += longAccel * dt;
    vFwd = THREE.MathUtils.clamp(vFwd, -20, topSpeed + 6);
  } else {
    // Gentle air drag
    vFwd *= Math.exp(-0.08 * dt);
  }

  // Steering angular rate (arcade-sim balance with generous drift control!)
  const steerSpeedFactor = THREE.MathUtils.clamp(Math.abs(vFwd) / 14, 0, 1);
  const highSpeedStability = 1.0 / (1.0 + Math.max(0, Math.abs(vFwd) - 24) * 0.0115);
  const reverseSign = vFwd >= -0.5 ? 1 : -1;

  let desiredAngVel = -effectiveInput.steer * 2.15 * racer.spec.handling * steerSpeedFactor * highSpeedStability * reverseSign;
  if (racer.driftActive) {
    // Allow player to widen or tighten drift smoothly with counter-steer!
    const sameDir = Math.sign(effectiveInput.steer) === racer.driftDir;
    const driftTurn = -racer.driftDir * (sameDir ? 1.55 : 0.42) - effectiveInput.steer * 0.95;
    desiredAngVel = driftTurn * (1.05 + racer.spec.driftFactor * 0.1) * highSpeedStability;
  }

  racer.angularVel = THREE.MathUtils.lerp(racer.angularVel, desiredAngVel, Math.min(1, dt * (racer.grounded ? 11.5 : 2.5)));
  racer.yaw += racer.angularVel * dt;

  // Lateral grip damping (affected by real tire wear!)
  const tireGripMult = 0.65 + 0.35 * (racer.tireWear / 100);
  const lateralGrip = racer.grounded
    ? (racer.driftActive ? 2.15 : racer.offTrack ? 3.8 : 8.2 * racer.spec.handling * tireGripMult)
    : 0.25;
  vLat *= Math.exp(-lateralGrip * dt);

  // Re-compose world XZ velocity with updated yaw
  const nfx = -Math.sin(racer.yaw);
  const nfz = -Math.cos(racer.yaw);
  const nrx = Math.cos(racer.yaw);
  const nrz = -Math.sin(racer.yaw);
  racer.vel.x = nfx * vFwd + nrx * vLat;
  racer.vel.z = nfz * vFwd + nrz * vLat;

  // Vertical terrain / jump crest physics
  const roadY = q.point.y + q.lateral * Math.sin(Math.atan2(q.right.y, Math.hypot(q.right.x, q.right.z)));
  if (racer.grounded) {
    // Check if cresting a hill fast enough to catch slight air
    const prevY = racer.pos.y;
    racer.pos.x += racer.vel.x * dt;
    racer.pos.z += racer.vel.z * dt;
    const nextQ = track.queryClosest(racer.pos, racer.sampleIndex);
    const nextRoadY = nextQ.point.y + nextQ.lateral * (nextQ.right.y);
    const slopeVy = (nextRoadY - prevY) / Math.max(0.0001, dt);

    if (racer.vel.y - slopeVy > 4.2 && vFwd > 42) {
      // Launch cleanly off crest!
      racer.grounded = false;
      racer.airborneTime = 0;
    } else {
      racer.vel.y = THREE.MathUtils.clamp(slopeVy, -18, 22);
      racer.pos.y = nextRoadY;
    }
    racer.trackUp.lerp(nextQ.up, Math.min(1, dt * 12)).normalize();
  } else {
    racer.airborneTime += dt;
    racer.vel.y -= 26.5 * dt; // punchy arcade gravity
    racer.pos.x += racer.vel.x * dt;
    racer.pos.y += racer.vel.y * dt;
    racer.pos.z += racer.vel.z * dt;
    racer.trackUp.lerp(WORLD_UP, Math.min(1, dt * 3.5)).normalize();

    if (racer.pos.y <= roadY) {
      const impact = Math.abs(racer.vel.y);
      racer.pos.y = roadY;
      racer.vel.y = 0;
      racer.grounded = true;
      if (impact > 4.5) {
        events.onLand?.(racer, Math.min(1, impact / 16));
      }
      racer.airborneTime = 0;
    }
  }

  // Guardrail deflection + Pit Lane opening & short pit wall separation (using dynamic 4x funnel width!)
  const qAfter = track.queryClosest(racer.pos, racer.sampleIndex);
  const qAfterFrac = qAfter.s / track.totalLength;
  const leftLimit = -(qAfter.maxLateral - 1.25);
  const rightLimit = track.isInPitZone(qAfterFrac)
    ? qAfter.maxLateral + 9.2 - 1.3
    : qAfter.maxLateral - 1.25;

  // Enforce short separating pit wall (keeps track & pit lane separated except at entry/exit!)
  if (track.isOnPitWall(qAfterFrac)) {
    const wallCenter = qAfter.maxLateral + 0.28;
    const prevLat = q.lateral;
    if (prevLat < wallCenter && qAfter.lateral > wallCenter - 1.15) {
      racer.pos.addScaledVector(qAfter.right, -(qAfter.lateral - (wallCenter - 1.15)));
      const vn = racer.vel.x * qAfter.right.x + racer.vel.z * qAfter.right.z;
      if (vn > 0) {
        racer.vel.x -= qAfter.right.x * vn * 1.25;
        racer.vel.z -= qAfter.right.z * vn * 1.25;
      }
    } else if (prevLat >= wallCenter && qAfter.lateral < wallCenter + 1.15) {
      racer.pos.addScaledVector(qAfter.right, (wallCenter + 1.15) - qAfter.lateral);
      const vn = racer.vel.x * qAfter.right.x + racer.vel.z * qAfter.right.z;
      if (vn < 0) {
        racer.vel.x -= qAfter.right.x * vn * 1.25;
        racer.vel.z -= qAfter.right.z * vn * 1.25;
      }
    }
  }

  if (qAfter.lateral < leftLimit || qAfter.lateral > rightLimit) {
    const sign = qAfter.lateral > rightLimit ? 1 : -1;
    const excess = sign > 0 ? qAfter.lateral - rightLimit : leftLimit - qAfter.lateral;
    racer.pos.addScaledVector(qAfter.right, -sign * excess);
    const vn = racer.vel.x * qAfter.right.x + racer.vel.z * qAfter.right.z;
    if (vn * sign > 0) {
      const impact = Math.abs(vn);
      racer.vel.x -= qAfter.right.x * vn * 1.38;
      racer.vel.z -= qAfter.right.z * vn * 1.38;
      // Preserve forward speed nicely on glancing rubs!
      racer.vel.multiplyScalar(impact > 12 ? 0.86 : 0.96);
      if (impact > 3.2) {
        const hitPos = racer.pos.clone().addScaledVector(qAfter.right, sign * 1.1).addScaledVector(qAfter.up, 0.55);
        // Minor/hard wall rubs gradually wear down the car!
        if (canDrive) {
          racer.health = Math.max(10, racer.health - Math.min(10, impact * 0.45));
        }
        events.onWallHit?.(racer, hitPos, Math.min(1, impact / 22));
      }
      // Daytona-classic hard wall / high-speed corner crash trigger!
      const wallCrashThreshold = track.def.sensitiveCrashes ? 7.2 : 14.5;
      if (canDrive && impact >= wallCrashThreshold && Math.abs(vFwd) > 22) {
        const isCorner = Math.abs(qAfter.curvature) > 0.008;
        triggerRacerCrash(racer, isCorner ? 'corner' : 'wall', events, 8.5 + Math.min(5, impact * 0.28), sign);
      }
    }
  }

  // Store derived stats
  racer.speed = vFwd;
  racer.lateralSpeed = vLat;
  racer.slipAngle = Math.atan2(vLat, Math.max(4, Math.abs(vFwd)));
  racer.wheelSpin += (vFwd / 0.37) * dt;

  // Suspension body pitch & roll (makes the car look ALIVE!)
  const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.0022 + (racer.grounded ? 0 : racer.vel.y * 0.012), -0.09, 0.09);
  const targetRoll = THREE.MathUtils.clamp(vLat * 0.0085 + effectiveInput.steer * steerSpeedFactor * 0.045, -0.14, 0.14);
  racer.pitch = THREE.MathUtils.lerp(racer.pitch, targetPitch, Math.min(1, dt * 10));
  racer.roll = THREE.MathUtils.lerp(racer.roll, targetRoll, Math.min(1, dt * 10));

  syncRacerOrientation(racer, Math.min(1, dt * 16));

  // Simulated 6-speed gearbox & RPM curve (supports both AUTO and MANUAL + CLUTCH)
  if (isManual) {
    const speedKmh = Math.abs(vFwd) * 3.6;
    if (racer.clutchEngaged < 0.35 || racer.gear === 0) {
      // Clutch open / Neutral: responsive free-rev to redline!
      const freeTarget = effectiveInput.throttle > 0.05 ? 0.96 - Math.random() * 0.03 : 0.16;
      racer.rpmNorm = THREE.MathUtils.lerp(racer.rpmNorm, freeTarget, Math.min(1, dt * (effectiveInput.throttle > 0.05 ? 6.5 : 4.2)));
    } else if (racer.gear === -1) {
      racer.rpmNorm = THREE.MathUtils.clamp(0.18 + (speedKmh / 78) * 0.82, 0.18, 1.0);
    } else {
      const gIdx = THREE.MathUtils.clamp(racer.gear, 1, 6);
      const hi = GEAR_MAX_KMH[gIdx];
      const lo = gIdx === 1 ? 0 : GEAR_MAX_KMH[gIdx - 1] * 0.56;
      const wheelRpm = THREE.MathUtils.clamp(0.16 + ((speedKmh - lo) / Math.max(15, hi - lo)) * 0.86, 0.16, 1.0);
      racer.rpmNorm = THREE.MathUtils.lerp(racer.rpmNorm, wheelRpm, Math.min(1, dt * 12));
    }
    racer.shiftPrompt = racer.gear >= 1 && racer.gear < 6 && racer.rpmNorm > 0.89;
  } else {
    const prevGear = racer.gear;
    if (vFwd < -1) {
      racer.gear = -1;
      racer.rpmNorm = THREE.MathUtils.clamp(Math.abs(vFwd) / 22, 0.2, 0.95);
    } else {
      const speedKmh = vFwd * 3.6;
      const gearThresholds = [0, 58, 102, 148, 198, 248, 360];
      let g = 1;
      while (g < 6 && speedKmh > gearThresholds[g]) g++;
      racer.gear = g;
      const lo = gearThresholds[g - 1] * 0.72;
      const hi = gearThresholds[g];
      racer.rpmNorm = THREE.MathUtils.clamp((speedKmh - lo) / Math.max(15, hi - lo), 0.18, 1.0);
    }
    racer.shiftPrompt = false;
    if (racer.gear !== prevGear && racer.gear >= 1 && prevGear >= 1) {
      const upshift = racer.gear > prevGear;
      if (upshift) racer.shiftPopTimer = 0.14;
      events.onGearShift?.(racer, racer.gear, upshift, true);
    }
  }
  if (racer.shiftPopTimer > 0) racer.shiftPopTimer -= dt;

  // Lap & progress tracking with mandatory sequential checkpoints (prevents reverse-crossing exploit!)
  const frac = racer.s / track.totalLength;
  if (canDrive) {
    if (racer.checkpointIndex === 0 && frac >= 0.22 && frac < 0.48) {
      racer.checkpointIndex = 1;
    } else if (racer.checkpointIndex === 1 && frac >= 0.48 && frac < 0.74) {
      racer.checkpointIndex = 2;
    } else if (racer.checkpointIndex === 2 && frac >= 0.74 && frac < 0.96) {
      racer.checkpointIndex = 3;
    }
  }

  const deltaS = racer.s - racer.lastS;
  if (deltaS < -track.totalLength * 0.5) {
    // Crossed finish line forward: ONLY count lap if all 3 sequential checkpoints were cleared!
    if (racer.checkpointIndex === 3 && canDrive) {
      const completedLap = racer.lap;
      const lapTime = raceClock - racer.lapStartTime;
      const isBest = lapTime < racer.bestLap && lapTime > 8;
      if (isBest) racer.bestLap = lapTime;
      if (racer.bestLap < Infinity && completedLap > 1) {
        racer.lastSplitDelta = lapTime - racer.bestLap;
      }
      racer.lapStartTime = raceClock;
      racer.lap += 1;
      racer.checkpointIndex = 0;
      events.onLapComplete?.(racer, completedLap, lapTime, isBest);
      if (racer.lap > track.def.laps && !racer.finished) {
        racer.finished = true;
        racer.finishTime = raceClock;
      }
    }
  }

  // Compute continuous totalProgress cleanly:
  // If car reversed behind the start line (checkpointIndex === 0 and s > 80%), keep it negative relative to current lap!
  const behindStartLine = racer.checkpointIndex === 0 && frac > 0.75;
  const lapMeters = behindStartLine ? racer.s - track.totalLength : racer.s;
  racer.totalProgress = (racer.lap - 1) * track.totalLength + lapMeters;
}

export function resolveCarCollisions(
  racers: RacerState[],
  events: PhysicsEvents,
  sensitiveCrashes = false,
  canDrive = true
): void {
  const minDist = 2.68;
  const minDistSq = minDist * minDist;
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i];
      const b = racers[j];
      // Brief post-reset invulnerability lets players rejoin pack cleanly;
      // ghost parked cars inside pit stalls so departing cars pass cleanly down pit road
      if (a.invulnTimer > 0 || b.invulnTimer > 0 || a.pitActive || b.pitActive) continue;
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const dy = Math.abs(b.pos.y - a.pos.y);
      if (dy > 2.4) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 >= minDistSq || d2 < 0.0001) continue;

      const d = Math.sqrt(d2);
      const nx = dx / d;
      const nz = dz / d;
      const overlap = (minDist - d) * 0.54;
      a.pos.x -= nx * overlap;
      a.pos.z -= nz * overlap;
      b.pos.x += nx * overlap;
      b.pos.z += nz * overlap;

      const rvx = b.vel.x - a.vel.x;
      const rvz = b.vel.z - a.vel.z;
      const relAlong = rvx * nx + rvz * nz;
      if (relAlong < 0) {
        const impact = Math.abs(relAlong);
        const impulse = impact * 0.72;
        a.vel.x -= nx * impulse;
        a.vel.z -= nz * impulse;
        b.vel.x += nx * impulse;
        b.vel.z += nz * impulse;
        const hitPos = new THREE.Vector3(
          (a.pos.x + b.pos.x) * 0.5,
          Math.max(a.pos.y, b.pos.y) + 0.65,
          (a.pos.z + b.pos.z) * 0.5
        );
        events.onCarHit?.(a, b, hitPos, Math.min(1, impact / 18));

        if (canDrive && !a.inPitLane && !b.inPitLane) {
          const hitWreck = a.crashed || b.crashed;
          const speedMax = Math.max(Math.abs(a.speed), Math.abs(b.speed));
          // On Solis 500 Speedway: minor pack touches trigger chain-reaction "Big One" pileups!
          const crashThresh = hitWreck ? (sensitiveCrashes ? 2.8 : 7.5) : sensitiveCrashes ? 4.2 : 11.5;
          if (impact >= crashThresh && speedMax > 18) {
            if (!a.crashed && (sensitiveCrashes || hitWreck || impact >= 12.5)) {
              triggerRacerCrash(a, 'car', events, sensitiveCrashes ? 7.5 : 9.0, -nx);
            }
            if (!b.crashed && (sensitiveCrashes || hitWreck || impact >= 12.5)) {
              triggerRacerCrash(b, 'car', events, sensitiveCrashes ? 7.5 : 9.0, nx);
            }
          }
        }
      }
    }
  }
}
