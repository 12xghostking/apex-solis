import { GhostSample, TrackId } from './types';

const STORAGE_PREFIX = 'apex_solis_v1_';

export interface TrackRecord {
  bestRaceMs: number | null;
  bestLapMs: number | null;
  ghost: GhostSample[];
}

export function loadTrackRecord(trackId: TrackId): TrackRecord {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + trackId);
    if (!raw) return { bestRaceMs: null, bestLapMs: null, ghost: [] };
    const parsed = JSON.parse(raw) as Partial<TrackRecord>;
    return {
      bestRaceMs: typeof parsed.bestRaceMs === 'number' ? parsed.bestRaceMs : null,
      bestLapMs: typeof parsed.bestLapMs === 'number' ? parsed.bestLapMs : null,
      ghost: Array.isArray(parsed.ghost) ? parsed.ghost : [],
    };
  } catch {
    return { bestRaceMs: null, bestLapMs: null, ghost: [] };
  }
}

export function saveTrackRecord(trackId: TrackId, record: TrackRecord): void {
  try {
    // Cap ghost samples to avoid bloated storage
    const trimmed = record.ghost.slice(0, 900);
    localStorage.setItem(
      STORAGE_PREFIX + trackId,
      JSON.stringify({
        bestRaceMs: record.bestRaceMs,
        bestLapMs: record.bestLapMs,
        ghost: trimmed,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function sampleGhostAtTime(
  samples: GhostSample[],
  timeSec: number,
  outPos: { x: number; y: number; z: number },
  outQuat: { x: number; y: number; z: number; w: number }
): boolean {
  if (samples.length < 2) return false;
  if (timeSec <= samples[0].t) {
    const a = samples[0];
    outPos.x = a.x; outPos.y = a.y; outPos.z = a.z;
    outQuat.x = a.qx; outQuat.y = a.qy; outQuat.z = a.qz; outQuat.w = a.qw;
    return true;
  }
  const last = samples[samples.length - 1];
  if (timeSec >= last.t) return false;

  // Binary search for segment
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= timeSec) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const alpha = (timeSec - a.t) / Math.max(0.0001, b.t - a.t);
  outPos.x = a.x + (b.x - a.x) * alpha;
  outPos.y = a.y + (b.y - a.y) * alpha;
  outPos.z = a.z + (b.z - a.z) * alpha;

  // Linear + normalize quaternion (fast & accurate for 15Hz samples)
  let dot = a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw;
  const sgn = dot < 0 ? -1 : 1;
  let qx = a.qx + (b.qx * sgn - a.qx) * alpha;
  let qy = a.qy + (b.qy * sgn - a.qy) * alpha;
  let qz = a.qz + (b.qz * sgn - a.qz) * alpha;
  let qw = a.qw + (b.qw * sgn - a.qw) * alpha;
  const len = Math.hypot(qx, qy, qz, qw) || 1;
  outQuat.x = qx / len;
  outQuat.y = qy / len;
  outQuat.z = qz / len;
  outQuat.w = qw / len;
  return true;
}
