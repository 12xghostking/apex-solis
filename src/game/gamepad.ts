import { InputState, TransmissionMode } from './types';

export interface ConnectedPadInfo {
  index: number;
  id: string;
  label: string;
  mapping: string;
  axisCount: number;
}

export interface GamepadActions {
  pausePressed: boolean;
  cameraPressed: boolean;
  respawnPressed: boolean;
  startPressed: boolean;
  shiftUpPressed: boolean;
  shiftDownPressed: boolean;
}

export interface GamepadDebugState {
  connected: boolean;
  label: string;
  mapping: string;
  rawAxis0: number;
  rawAxis1: number;
  rawAxis2: number;
  steer: number;
  throttle: number;
  brake: number;
  clutch: boolean;
  activeButtons: number[];
}

const DEADZONE = 0.14;

function applyDeadzone(value: number, dead = DEADZONE): number {
  if (!Number.isFinite(value)) return 0;
  const abs = Math.abs(value);
  if (abs <= dead) return 0;
  const scaled = Math.min(1, (abs - dead) / (1 - dead));
  // Smooth progressive curve: fine precision near center, full lock at edge
  return Math.sign(value) * Math.pow(scaled, 1.25);
}

function shortenPadName(id: string): string {
  const lower = id.toLowerCase();
  if (lower.includes('xbox') || lower.includes('xinput')) return 'Xbox Pad';
  if (lower.includes('dualsense') || lower.includes('ps5')) return 'DualSense';
  if (lower.includes('dualshock') || lower.includes('ps4') || lower.includes('playstation')) return 'PlayStation';
  if (lower.includes('pro controller') || lower.includes('nintendo')) return 'Switch Pro';
  const clean = id.replace(/\(.*?\)/g, '').trim();
  return clean.length > 14 ? clean.slice(0, 14) + '…' : clean || 'Gamepad';
}

export class GamepadManager {
  private prevButtons = new Map<number, boolean[]>();
  private lastSignature = '';
  private onChange?: (pads: ConnectedPadInfo[]) => void;

  // Per-frame cached polls so fixed-timestep physics substeps NEVER swallow edge presses!
  private frameResults: Array<{
    connected: boolean;
    input: InputState;
    actions: GamepadActions;
    debug: GamepadDebugState;
  }> = [];

  constructor(onChange?: (pads: ConnectedPadInfo[]) => void) {
    this.onChange = onChange;
    window.addEventListener('gamepadconnected', this.handleEvent);
    window.addEventListener('gamepaddisconnected', this.handleEvent);
  }

  private handleEvent = (): void => {
    this.notifyIfChanged(true);
  };

  public getConnectedPads(): ConnectedPadInfo[] {
    if (!navigator.getGamepads) return [];
    const list = navigator.getGamepads();
    const out: ConnectedPadInfo[] = [];
    for (let i = 0; i < list.length; i++) {
      const gp = list[i];
      if (gp && gp.connected) {
        out.push({
          index: gp.index,
          id: gp.id,
          label: shortenPadName(gp.id),
          mapping: gp.mapping || 'generic',
          axisCount: gp.axes.length,
        });
      }
    }
    return out;
  }

  private notifyIfChanged(force = false): void {
    const pads = this.getConnectedPads();
    const sig = pads.map((p) => `${p.index}:${p.id}`).join('|');
    if (force || sig !== this.lastSignature) {
      this.lastSignature = sig;
      this.onChange?.(pads);
    }
  }

  private getRawPads(): Gamepad[] {
    if (!navigator.getGamepads) return [];
    const list = navigator.getGamepads();
    const out: Gamepad[] = [];
    for (let i = 0; i < list.length; i++) {
      const gp = list[i];
      if (gp && gp.connected) out.push(gp);
    }
    return out;
  }

  private readPad(
    gp: Gamepad,
    transmission: TransmissionMode
  ): {
    input: InputState;
    actions: GamepadActions;
    debug: GamepadDebugState;
  } {
    const prev = this.prevButtons.get(gp.index) ?? [];
    const cur = gp.buttons.map((b) => Boolean(b.pressed) || b.value > 0.45);
    const justPressed = (idx: number) => Boolean(cur[idx]) && !prev[idx];
    this.prevButtons.set(gp.index, cur);

    const a0 = gp.axes[0] ?? 0;
    const a1 = gp.axes[1] ?? 0;
    const a2 = gp.axes[2] ?? 0;

    // Steering: Left Stick X (axis 0), fallback to axis 2 on non-standard USB joysticks if axis 0 is idle, plus D-pad!
    let steer = applyDeadzone(a0);
    if (Math.abs(steer) < 0.01 && gp.mapping !== 'standard' && gp.axes.length > 2) {
      steer = applyDeadzone(a2);
    }
    // Check common DirectInput hat-switch axis (axes[9] sometimes encodes D-pad angles)
    if (gp.mapping !== 'standard' && gp.axes.length >= 10 && Math.abs(steer) < 0.01) {
      const hat = gp.axes[9];
      if (hat > 0.5 && hat < 0.9) steer = 1; // right-ish
      else if (hat < -0.5 && hat > -0.95) steer = -1; // left-ish
      else if (hat > 0.05 && hat < 0.45) steer = 1;
    }
    if (cur[14]) steer = -1;
    if (cur[15]) steer = 1;

    // Throttle / Brake: analog RT (7) / LT (6), Left Stick Up/Down (axis 1), AND D-pad Up (12) / Down (13)
    const rt = gp.buttons[7]?.value ?? 0;
    const lt = gp.buttons[6]?.value ?? 0;
    const stickGas = applyDeadzone(-a1, 0.22); // push stick UP = gas
    const stickBrake = applyDeadzone(a1, 0.22); // pull stick DOWN = brake
    const throttle = Math.max(rt, stickGas, cur[12] ? 1 : 0);
    const brake = Math.max(lt, stickBrake, cur[13] ? 1 : 0);

    const isManual = transmission === 'manual';
    const clutch = isManual ? Boolean(cur[4]) : false; // LB / L1 = Clutch
    const shiftUpPressed = isManual ? justPressed(5) : false; // RB / R1 = Shift Up
    const shiftDownPressed = isManual ? justPressed(2) : false; // X / Square = Shift Down

    // Drift / Handbrake: A (0), or RB (5) in auto mode
    const handbrake = isManual ? Boolean(cur[0]) : Boolean(cur[0] || cur[5]);
    // Nitro Boost: B (1), or X (2) / LB (4) in auto mode
    const boost = isManual ? Boolean(cur[1]) : Boolean(cur[2] || cur[1] || cur[4]);

    const actions: GamepadActions = {
      cameraPressed: justPressed(3),  // Y / Triangle
      respawnPressed: justPressed(8), // Back / Select / Share
      pausePressed: justPressed(9),   // Start / Options
      startPressed: justPressed(9) || justPressed(0),
      shiftUpPressed,
      shiftDownPressed,
    };

    const activeButtons: number[] = [];
    for (let i = 0; i < cur.length; i++) {
      if (cur[i]) activeButtons.push(i);
    }

    return {
      input: {
        throttle: Math.min(1, Math.max(0, throttle)),
        brake: Math.min(1, Math.max(0, brake)),
        steer: Math.min(1, Math.max(-1, steer)),
        handbrake,
        boost,
        clutch,
      },
      actions,
      debug: {
        connected: true,
        label: shortenPadName(gp.id),
        mapping: gp.mapping || 'generic',
        rawAxis0: Number(a0.toFixed(2)),
        rawAxis1: Number(a1.toFixed(2)),
        rawAxis2: Number(a2.toFixed(2)),
        steer: Number(steer.toFixed(2)),
        throttle: Number(throttle.toFixed(2)),
        brake: Number(brake.toFixed(2)),
        clutch,
        activeButtons,
      },
    };
  }

  /**
   * Call ONCE per animation frame (NOT per physics substep!) so button presses
   * (shift up/down, pause, camera) are never swallowed between substeps.
   */
  public beginFrame(playerCount: 1 | 2 | 3, transmission: TransmissionMode): void {
    this.notifyIfChanged(false);
    const pads = this.getRawPads();
    this.frameResults = [];

    const emptyResult = {
      connected: false,
      input: { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, clutch: false },
      actions: {
        pausePressed: false,
        cameraPressed: false,
        respawnPressed: false,
        startPressed: false,
        shiftUpPressed: false,
        shiftDownPressed: false,
      },
      debug: {
        connected: false,
        label: 'No controller',
        mapping: '-',
        rawAxis0: 0,
        rawAxis1: 0,
        rawAxis2: 0,
        steer: 0,
        throttle: 0,
        brake: 0,
        clutch: false,
        activeButtons: [],
      },
    };

    if (playerCount === 1) {
      if (pads.length === 0) {
        this.frameResults[0] = emptyResult;
        return;
      }
      // In 1P mode, merge ALL connected gamepads so phantom/virtual devices at index 0 never block your real stick!
      let throttle = 0;
      let brake = 0;
      let steer = 0;
      let handbrake = false;
      let boost = false;
      let clutch = false;
      const actions: GamepadActions = {
        pausePressed: false,
        cameraPressed: false,
        respawnPressed: false,
        startPressed: false,
        shiftUpPressed: false,
        shiftDownPressed: false,
      };
      let bestDebug: GamepadDebugState = emptyResult.debug;
      let bestActivity = -1;

      for (const gp of pads) {
        const res = this.readPad(gp, transmission);
        throttle = Math.max(throttle, res.input.throttle);
        brake = Math.max(brake, res.input.brake);
        if (Math.abs(res.input.steer) > Math.abs(steer)) steer = res.input.steer;
        handbrake = handbrake || res.input.handbrake;
        boost = boost || res.input.boost;
        clutch = clutch || Boolean(res.input.clutch);
        actions.pausePressed = actions.pausePressed || res.actions.pausePressed;
        actions.cameraPressed = actions.cameraPressed || res.actions.cameraPressed;
        actions.respawnPressed = actions.respawnPressed || res.actions.respawnPressed;
        actions.startPressed = actions.startPressed || res.actions.startPressed;
        actions.shiftUpPressed = actions.shiftUpPressed || res.actions.shiftUpPressed;
        actions.shiftDownPressed = actions.shiftDownPressed || res.actions.shiftDownPressed;

        const activity =
          Math.abs(res.debug.rawAxis0) +
          Math.abs(res.debug.rawAxis1) +
          res.input.throttle +
          res.input.brake +
          res.debug.activeButtons.length;
        if (activity > bestActivity) {
          bestActivity = activity;
          bestDebug = res.debug;
        }
      }

      this.frameResults[0] = {
        connected: true,
        input: { throttle, brake, steer, handbrake, boost, clutch },
        actions,
        debug: bestDebug,
      };
      return;
    }

    // 2P / 3P split-screen: bind pad[0] -> P1, pad[1] -> P2, pad[2] -> P3
    for (let slot = 0; slot < playerCount; slot++) {
      const gp = pads[slot];
      if (!gp) {
        this.frameResults[slot] = emptyResult;
      } else {
        const res = this.readPad(gp, transmission);
        this.frameResults[slot] = { connected: true, ...res };
      }
    }
  }

  public getFrameState(playerSlot: number) {
    return (
      this.frameResults[playerSlot] ?? {
        connected: false,
        input: { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, clutch: false },
        actions: {
          pausePressed: false,
          cameraPressed: false,
          respawnPressed: false,
          startPressed: false,
          shiftUpPressed: false,
          shiftDownPressed: false,
        },
        debug: {
          connected: false,
          label: 'No controller',
          mapping: '-',
          rawAxis0: 0,
          rawAxis1: 0,
          rawAxis2: 0,
          steer: 0,
          throttle: 0,
          brake: 0,
          clutch: false,
          activeButtons: [],
        },
      }
    );
  }

  public getPadForPlayer(playerSlot: number): Gamepad | null {
    const pads = this.getRawPads();
    return pads[playerSlot] ?? null;
  }

  public rumble(
    playerSlot: number,
    strong: number,
    weak: number,
    durationMs = 120
  ): void {
    const gp = this.getPadForPlayer(playerSlot);
    if (!gp) return;
    const actuator = (gp as unknown as {
      vibrationActuator?: {
        playEffect?: (type: string, params: Record<string, number>) => Promise<string>;
      };
    }).vibrationActuator;
    if (actuator?.playEffect) {
      void actuator
        .playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          strongMagnitude: Math.max(0, Math.min(1, strong)),
          weakMagnitude: Math.max(0, Math.min(1, weak)),
        })
        .catch(() => {});
    }
  }

  public dispose(): void {
    window.removeEventListener('gamepadconnected', this.handleEvent);
    window.removeEventListener('gamepaddisconnected', this.handleEvent);
  }
}
