export type GyroStatus = 'off' | 'active' | 'denied' | 'unsupported' | 'no-sensor';

function getScreenAngle(): number {
  if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') {
    return screen.orientation.angle;
  }
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === 'number' ? legacy : 0;
}

function normalizeDelta(delta: number): number {
  let d = delta;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

export class GyroSteering {
  private enabled = false;
  private status: GyroStatus = 'off';
  private rawTiltDeg = 0;
  private baselineDeg: number | null = null;
  private smoothedSteer = 0;
  private lastEventTime = 0;
  private checkTimer: number | null = null;
  private listenerAttached = false;
  private onStatusChange?: (status: GyroStatus) => void;

  // Feel tuning: comfortable wrist range & steady center
  private readonly deadzoneDeg = 3.0;
  private readonly maxTiltDeg = 30.0;

  constructor(onStatusChange?: (status: GyroStatus) => void) {
    this.onStatusChange = onStatusChange;
  }

  public isEnabled(): boolean {
    return this.enabled && this.status === 'active';
  }

  public getStatus(): GyroStatus {
    return this.status;
  }

  public getSteer(): number {
    if (!this.isEnabled()) return 0;
    return this.smoothedSteer;
  }

  public getTiltDeg(): number {
    if (this.baselineDeg === null) return 0;
    return normalizeDelta(this.rawTiltDeg - this.baselineDeg);
  }

  /** Re-center neutral tilt angle to however the player is currently holding their device */
  public calibrate(): void {
    this.baselineDeg = this.rawTiltDeg;
    this.smoothedSteer = 0;
  }

  private setStatus(next: GyroStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.onStatusChange?.(next);
  }

  private handleOrientation = (e: DeviceOrientationEvent): void => {
    if (e.beta === null && e.gamma === null) return;
    const beta = e.beta ?? 0;
    const gamma = e.gamma ?? 0;
    const angle = ((getScreenAngle() % 360) + 360) % 360;

    // Map physical tilt to steering-wheel Left (-1) / Right (+1) for every orientation!
    let tilt = gamma;
    if (angle === 90) {
      // Landscape-left (top of phone on left, charging port on right)
      tilt = beta;
    } else if (angle === 270) {
      // Landscape-right (top of phone on right, charging port on left)
      tilt = -beta;
    } else if (angle === 180) {
      // Portrait upside-down
      tilt = -gamma;
    } else {
      // Portrait upright
      tilt = gamma;
    }

    this.lastEventTime = performance.now();
    this.rawTiltDeg = tilt;
    if (this.baselineDeg === null) {
      // Auto-calibrate on the first sensor reading so any holding posture starts straight!
      this.baselineDeg = tilt;
    }

    const delta = normalizeDelta(tilt - this.baselineDeg);
    const abs = Math.abs(delta);
    let target = 0;
    if (abs > this.deadzoneDeg) {
      const norm = Math.min(1, (abs - this.deadzoneDeg) / (this.maxTiltDeg - this.deadzoneDeg));
      target = Math.sign(delta) * Math.pow(norm, 1.15);
    }

    // Smooth low-pass filter eliminates micro hand tremor while keeping turns snappy
    this.smoothedSteer = this.smoothedSteer * 0.72 + target * 0.28;
    if (this.status !== 'active') {
      this.setStatus('active');
    }
  };

  /**
   * Must be called inside a user gesture (click/tap) for iOS/iPadOS 13+ permission dialog!
   */
  public async enable(): Promise<GyroStatus> {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      this.enabled = false;
      this.setStatus('unsupported');
      return 'unsupported';
    }

    // iOS 13+ / iPadOS explicit permission API
    const DOE = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof DOE.requestPermission === 'function') {
      try {
        const resp = await DOE.requestPermission();
        if (resp !== 'granted') {
          this.enabled = false;
          this.setStatus('denied');
          return 'denied';
        }
      } catch {
        this.enabled = false;
        this.setStatus('denied');
        return 'denied';
      }
    }

    this.enabled = true;
    this.baselineDeg = null;
    this.smoothedSteer = 0;
    this.lastEventTime = 0;

    if (!this.listenerAttached) {
      window.addEventListener('deviceorientation', this.handleOrientation, true);
      window.addEventListener('orientationchange', this.onOrientationChange);
      this.listenerAttached = true;
    }

    this.setStatus('active');

    // Detect desktop browsers / devices that expose API but emit zero sensor events
    if (this.checkTimer !== null) window.clearTimeout(this.checkTimer);
    this.checkTimer = window.setTimeout(() => {
      if (this.enabled && this.lastEventTime === 0) {
        this.setStatus('no-sensor');
      }
    }, 900);

    return 'active';
  }

  public disable(): void {
    this.enabled = false;
    this.smoothedSteer = 0;
    this.baselineDeg = null;
    if (this.checkTimer !== null) {
      window.clearTimeout(this.checkTimer);
      this.checkTimer = null;
    }
    if (this.listenerAttached) {
      window.removeEventListener('deviceorientation', this.handleOrientation, true);
      window.removeEventListener('orientationchange', this.onOrientationChange);
      this.listenerAttached = false;
    }
    this.setStatus('off');
  }

  private onOrientationChange = (): void => {
    // Re-center automatically when user rotates between portrait and landscape
    this.baselineDeg = null;
    this.smoothedSteer = 0;
  };

  public dispose(): void {
    this.disable();
  }
}
