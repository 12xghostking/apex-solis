import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import {
  CAR_SPECS,
  CameraMode,
  CarId,
  GamePhase,
  GhostSample,
  GraphicsQuality,
  HudSnapshot,
  InputState,
  PlayerHudSnapshot,
  RIVAL_LIVERIES,
  RaceResultEntry,
  TrackId,
  TransmissionMode,
} from './types';
import { BuiltTrack, buildTrack } from './tracks';
import { ProceduralTextures, createProceduralTextures } from './textures';
import { BuiltWorld, buildWorld } from './worldBuilder';
import { CarMeshRig, createCarMesh } from './carMesh';
import { VfxSystem } from './vfx';
import { SoundEngine } from './audio';
import { ConnectedPadInfo, GamepadDebugState, GamepadManager } from './gamepad';
import { GyroStatus, GyroSteering } from './gyro';
import { CinematicPostShader } from './postFx';
import {
  PhysicsEvents,
  RacerState,
  computeAiInput,
  createRacer,
  resetRacerToTrack,
  resolveCarCollisions,
  stepRacerPhysics,
} from './physics';
import { TrackRecord, loadTrackRecord, sampleGhostAtTime, saveTrackRecord } from './ghost';
import { MinimapRenderer } from './minimap';

interface PlayerViewState {
  slot: number;
  camera: THREE.PerspectiveCamera;
  camPos: THREE.Vector3;
  camLook: THREE.Vector3;
  camShake: number;
  cameraMode: CameraMode;
  bannerText: string | null;
  bannerTone: 'gold' | 'cyan' | 'red' | 'green';
  bannerTimer: number;
  orbitAngle: number;
  padConnected: boolean;
}

const PLAYER_COLORS_DEFAULT: CarId[] = ['rosso', 'azure', 'solaris'];

export class RacingEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private motionBlurPass: ShaderPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private fxaaPass: FXAAPass | null = null;
  private renderScenePass: RenderPass | null = null;

  private scene: THREE.Scene;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;

  private trackId: TrackId = 'solis';
  private carId: CarId = 'rosso';
  private playerCount: 1 | 2 | 3 = 1;
  private transmission: TransmissionMode = (() => {
    try {
      return localStorage.getItem('apex_solis_trans') === 'manual' ? 'manual' : 'auto';
    } catch {
      return 'auto';
    }
  })();
  private quality: GraphicsQuality = 'fast';
  private phase: GamePhase = 'title';
  private reducedMotion = false;
  private pendingShiftUp: [boolean, boolean, boolean] = [false, false, false];
  private pendingShiftDown: [boolean, boolean, boolean] = [false, false, false];

  private track!: BuiltTrack;
  private textures: ProceduralTextures | null = null;
  private world: BuiltWorld | null = null;
  private vfx: VfxSystem | null = null;
  private audio = new SoundEngine();
  private gamepads: GamepadManager;
  private gyro: GyroSteering;
  private minimap: MinimapRenderer | null = null;

  private racers: RacerState[] = [];
  private rigs: CarMeshRig[] = [];
  private views: PlayerViewState[] = [];
  private ghostRig: CarMeshRig | null = null;
  private trackRecord: TrackRecord = { bestRaceMs: null, bestLapMs: null, ghost: [] };
  private recordingGhost: GhostSample[] = [];
  private ghostRecordAccum = 0;

  private keys = new Set<string>();
  private touchInput: Partial<InputState> = {};

  private rafId = 0;
  private lastTime = 0;
  private simAccum = 0;
  private worldTime = 0;
  private raceClock = 0;
  private countdownTimer = 0;
  private lastCountdownInt = 4;
  private newRecord = false;

  private hudAccum = 0;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private onPhaseChange?: (phase: GamePhase) => void;
  private onPadsChange?: (pads: ConnectedPadInfo[]) => void;
  private onGyroChange?: (status: GyroStatus) => void;

  private resizeObserver: ResizeObserver | null = null;
  private lastViewportW = 1280;
  private lastViewportH = 720;

  constructor(
    canvas: HTMLCanvasElement,
    onHudUpdate: (snap: HudSnapshot) => void,
    onPhaseChange?: (phase: GamePhase) => void,
    onPadsChange?: (pads: ConnectedPadInfo[]) => void,
    onGyroChange?: (status: GyroStatus) => void
  ) {
    this.canvas = canvas;
    this.onHudUpdate = onHudUpdate;
    this.onPhaseChange = onPhaseChange;
    this.onPadsChange = onPadsChange;
    this.onGyroChange = onGyroChange;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    this.gamepads = new GamepadManager((pads) => {
      this.onPadsChange?.(pads);
    });
    this.gyro = new GyroSteering((status) => {
      this.onGyroChange?.(status);
    });

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1.0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();

    this.hemiLight = new THREE.HemisphereLight('#9ec5ff', '#806040', 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff2dc', 1.72);
    this.sunLight.castShadow = false;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 210;
    const d = 38;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00018;
    this.sunLight.shadow.normalBias = 0.032;
    this.sunLight.shadow.radius = 2.6;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.setupComposer();
    this.loadScenario(this.trackId, this.carId);
    this.bindEvents();
    this.handleResize();

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  public getConnectedPads(): ConnectedPadInfo[] {
    return this.gamepads.getConnectedPads();
  }

  public attachMinimap(canvas: HTMLCanvasElement): void {
    this.minimap = new MinimapRenderer(canvas);
    if (this.track) this.minimap.setTrack(this.track);
  }

  public setTouchInput(partial: Partial<InputState>): void {
    this.touchInput = { ...this.touchInput, ...partial };
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.muted);
    return this.audio.muted;
  }

  public setQuality(q: GraphicsQuality): void {
    this.quality = q;
    const dpr = q === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : q === 'balanced' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1.0;
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = q !== 'fast';
    this.sunLight.castShadow = q !== 'fast';
    if (this.bloomPass) this.bloomPass.enabled = q === 'high';
    if (this.smaaPass) this.smaaPass.enabled = q === 'high';
    if (this.fxaaPass) this.fxaaPass.enabled = q === 'balanced';
    if (this.motionBlurPass) this.motionBlurPass.enabled = q !== 'fast';
    const smSize = q === 'high' ? 4096 : 2048;
    if (this.sunLight.shadow.mapSize.x !== smSize) {
      this.sunLight.shadow.mapSize.set(smSize, smSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.handleResize();
  }

  public setPlayerCount(count: 1 | 2 | 3): void {
    if (this.playerCount === count) return;
    this.playerCount = count;
    this.loadScenario(this.trackId, this.carId);
  }

  public getPlayerCount(): 1 | 2 | 3 {
    return this.playerCount;
  }

  public setTransmission(mode: TransmissionMode): void {
    this.transmission = mode;
    try {
      localStorage.setItem('apex_solis_trans', mode);
    } catch {
      // ignore
    }
    this.emitHud();
  }

  public getTransmission(): TransmissionMode {
    return this.transmission;
  }

  public getPadDebug(slot = 0): GamepadDebugState {
    return this.gamepads.getFrameState(slot).debug;
  }

  public async toggleGyro(): Promise<GyroStatus> {
    if (this.gyro.getStatus() === 'active') {
      this.gyro.disable();
      return 'off';
    }
    return this.gyro.enable();
  }

  public calibrateGyro(): void {
    this.gyro.calibrate();
  }

  public getGyroStatus(): GyroStatus {
    return this.gyro.getStatus();
  }

  public getGyroTiltDeg(): number {
    return this.gyro.getTiltDeg();
  }

  public cycleCamera(slot = 0): CameraMode {
    const view = this.views[slot];
    if (!view) return 'chase';
    const order: CameraMode[] = ['chase', 'hood', 'orbit'];
    const idx = order.indexOf(view.cameraMode);
    view.cameraMode = order[(idx + 1) % order.length];
    return view.cameraMode;
  }

  public selectTrack(trackId: TrackId): void {
    if (this.trackId === trackId) return;
    this.trackId = trackId;
    this.loadScenario(trackId, this.carId);
  }

  public selectCar(carId: CarId): void {
    if (this.carId === carId) return;
    this.carId = carId;
    this.loadScenario(this.trackId, carId);
  }

  public getTrackId(): TrackId {
    return this.trackId;
  }

  public getCarId(): CarId {
    return this.carId;
  }

  public getPhase(): GamePhase {
    return this.phase;
  }

  public getQuality(): GraphicsQuality {
    return this.quality;
  }

  public isMuted(): boolean {
    return this.audio.muted;
  }

  public startRace(): void {
    this.audio.unlock();
    this.loadScenario(this.trackId, this.carId);
    this.phase = 'countdown';
    this.countdownTimer = 3.25;
    this.lastCountdownInt = 4;
    this.raceClock = 0;
    this.newRecord = false;
    this.recordingGhost = [];
    this.ghostRecordAccum = 0;
    this.views.forEach((v) => {
      v.cameraMode = 'chase';
      v.bannerText = null;
      v.bannerTimer = 0;
    });
    this.onPhaseChange?.(this.phase);
    this.emitHud();
  }

  public pause(): void {
    if (this.phase === 'racing' || this.phase === 'countdown') {
      this.phase = 'paused';
      this.audio.update({
        active: false,
        speedKmh: 0,
        rpmNorm: 0,
        throttle: 0,
        driftAmount: 0,
        offTrack: false,
        boosting: false,
        inTunnel: false,
      });
      this.onPhaseChange?.(this.phase);
      this.emitHud();
    }
  }

  public resume(): void {
    if (this.phase === 'paused') {
      this.phase = this.countdownTimer > 0 ? 'countdown' : 'racing';
      this.lastTime = performance.now();
      this.onPhaseChange?.(this.phase);
      this.emitHud();
    }
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.loadScenario(this.trackId, this.carId);
    this.audio.update({
      active: false,
      speedKmh: 0,
      rpmNorm: 0,
      throttle: 0,
      driftAmount: 0,
      offTrack: false,
      boosting: false,
      inTunnel: false,
    });
    this.onPhaseChange?.(this.phase);
    this.emitHud();
  }

  public respawnPlayer(slot = 0): void {
    const racer = this.racers.find((r) => r.playerSlot === slot);
    if (!racer) return;
    resetRacerToTrack(racer, this.track);
    this.showBanner(slot, 'TRACK RESET', 'cyan', 1.1);
  }

  private showBanner(slot: number, text: string, tone: 'gold' | 'cyan' | 'red' | 'green', duration = 1.8): void {
    const view = this.views[slot];
    if (!view) return;
    view.bannerText = text;
    view.bannerTone = tone;
    view.bannerTimer = duration;
  }

  private setupComposer(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    try {
      // 4x MSAA HalfFloat render target for razor-sharp subpixel edges + HDR bloom!
      const msaaTarget = new THREE.WebGLRenderTarget(
        Math.max(1, Math.floor(w * dpr)),
        Math.max(1, Math.floor(h * dpr)),
        {
          type: THREE.HalfFloatType,
          samples: this.renderer.capabilities.isWebGL2 ? 4 : 0,
        }
      );
      const composer = new EffectComposer(this.renderer, msaaTarget);
      const dummyCam = new THREE.PerspectiveCamera(60, w / Math.max(1, h), 0.4, 2400);
      const renderPass = new RenderPass(this.scene, dummyCam);
      renderPass.clear = true;
      composer.addPass(renderPass);

      const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.22, 0.52, 1.02);
      bloom.enabled = this.quality === 'high';
      composer.addPass(bloom);

      // Unified Motion Blur + Bokeh Depth of Field + Filmic Grade + Vignette + Anti-banding Dither
      const postPass = new ShaderPass(CinematicPostShader);
      postPass.uniforms.uResolution.value.set(w * dpr, h * dpr);
      postPass.enabled = this.quality !== 'fast';
      composer.addPass(postPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);

      // Post-tonemap morphological anti-aliasing for silky smooth edges!
      const smaa = new SMAAPass();
      smaa.enabled = this.quality === 'high';
      composer.addPass(smaa);

      const fxaa = new FXAAPass();
      fxaa.enabled = this.quality === 'balanced';
      composer.addPass(fxaa);

      this.composer = composer;
      this.renderScenePass = renderPass;
      this.bloomPass = bloom;
      this.motionBlurPass = postPass;
      this.smaaPass = smaa;
      this.fxaaPass = fxaa;
    } catch {
      this.composer = null;
      this.bloomPass = null;
      this.motionBlurPass = null;
      this.smaaPass = null;
      this.fxaaPass = null;
    }
  }

  private clearScenario(): void {
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
      this.world = null;
    }
    if (this.vfx) {
      this.scene.remove(this.vfx.group);
      this.vfx.dispose();
      this.vfx = null;
    }
    this.rigs.forEach((rig) => {
      this.scene.remove(rig.root);
      rig.dispose();
    });
    this.rigs = [];
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
      this.ghostRig.dispose();
      this.ghostRig = null;
    }
    if (this.textures) {
      this.textures.dispose();
      this.textures = null;
    }
    this.racers = [];
    this.views = [];
  }

  private loadScenario(trackId: TrackId, carId: CarId): void {
    this.clearScenario();

    this.track = buildTrack(trackId);
    const pal = this.track.def.palette;
    this.textures = createProceduralTextures(pal);
    this.trackRecord = loadTrackRecord(trackId);

    this.scene.background = new THREE.Color(pal.fogColor);
    this.scene.fog = new THREE.FogExp2(pal.fogColor, pal.fogDensity);
    this.hemiLight.color.set(pal.ambientSky);
    this.hemiLight.groundColor.set(pal.ambientGround);
    this.hemiLight.intensity = pal.ambientIntensity;
    this.sunLight.color.set(pal.sunColor);
    this.sunLight.intensity = pal.sunIntensity;
    this.renderer.toneMappingExposure = pal.isNight ? 1.15 : 1.05;

    if (this.bloomPass) {
      this.bloomPass.strength = pal.bloomStrength;
      this.bloomPass.threshold = pal.bloomThreshold;
    }

    this.world = buildWorld(this.track, this.textures);
    this.scene.add(this.world.group);

    this.vfx = new VfxSystem(this.textures);
    this.scene.add(this.vfx.group);

    if (this.minimap) this.minimap.setTrack(this.track);

    // Choose unique cars for P1, P2, P3
    const pCarIds: CarId[] = [carId];
    for (const defId of PLAYER_COLORS_DEFAULT) {
      if (pCarIds.length >= this.playerCount) break;
      if (!pCarIds.includes(defId)) pCarIds.push(defId);
    }

    const totalCars = this.track.def.carCount ?? 6;
    // Place human players right inside the pack for instant Daytona pack-racing thrills!
    const humanGridSlots = totalCars >= 12 ? [9, 10, 11] : [3, 2, 4];
    const usedGrid = new Set<number>();

    for (let slot = 0; slot < this.playerCount; slot++) {
      const spec = CAR_SPECS.find((c) => c.id === pCarIds[slot]) ?? CAR_SPECS[slot % CAR_SPECS.length];
      const gridSlot = humanGridSlots[slot];
      usedGrid.add(gridSlot);
      const label = this.playerCount === 1 ? 'YOU' : `P${slot + 1}`;
      const racer = createRacer(slot, label, slot === 0, spec.primaryColor, spec, this.track, gridSlot, slot);
      this.racers.push(racer);

      const rig = createCarMesh({
        primaryColor: spec.primaryColor,
        secondaryColor: spec.secondaryColor,
        accentColor: spec.accentColor,
        caliperColor: spec.caliperColor,
        carbonMap: this.textures?.carbonMap,
        carRoughnessMap: this.textures?.carRoughnessMap,
        carBumpMap: this.textures?.carBumpMap,
        isNight: pal.isNight,
        isPlayer: true,
      });
      this.scene.add(rig.root);
      this.rigs.push(rig);

      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.4, 2400);
      const fwd = new THREE.Vector3(-Math.sin(racer.yaw), 0, -Math.cos(racer.yaw));
      this.views.push({
        slot,
        camera: cam,
        camPos: racer.pos.clone().addScaledVector(fwd, -11).add(new THREE.Vector3(0, 4.6, 0)),
        camLook: racer.pos.clone().addScaledVector(fwd, 12).add(new THREE.Vector3(0, 1.3, 0)),
        camShake: 0,
        cameraMode: 'chase',
        bannerText: null,
        bannerTone: 'gold',
        bannerTimer: 0,
        orbitAngle: 0.5 + slot * 0.4,
        padConnected: Boolean(this.gamepads.getPadForPlayer(slot)),
      });
    }

    // Fill remaining slots up to 6 with AI rivals
    let rivalIdx = 0;
    for (let gridSlot = 0; gridSlot < totalCars; gridSlot++) {
      if (usedGrid.has(gridSlot)) continue;
      const liv = RIVAL_LIVERIES[rivalIdx % RIVAL_LIVERIES.length];
      const baseSpec = CAR_SPECS[rivalIdx % CAR_SPECS.length];
      const ai = createRacer(this.racers.length, liv.name, false, liv.primary, baseSpec, this.track, gridSlot, -1);
      this.racers.push(ai);
      const rig = createCarMesh({
        primaryColor: liv.primary,
        secondaryColor: liv.secondary,
        accentColor: liv.accent,
        caliperColor: liv.caliper,
        carbonMap: this.textures?.carbonMap,
        carRoughnessMap: this.textures?.carRoughnessMap,
        carBumpMap: this.textures?.carBumpMap,
        isNight: pal.isNight,
        isPlayer: false,
      });
      this.scene.add(rig.root);
      this.rigs.push(rig);
      rivalIdx++;
    }

    // Ghost replay car only in 1P mode when best lap ghost exists
    if (this.playerCount === 1 && this.trackRecord.ghost.length > 2) {
      this.ghostRig = createCarMesh({
        primaryColor: '#4df0ff',
        secondaryColor: '#0e6d8a',
        accentColor: '#ffffff',
        caliperColor: '#4df0ff',
        isGhost: true,
      });
      this.ghostRig.root.visible = false;
      this.scene.add(this.ghostRig.root);
    }

    this.syncMeshes(0.016);
  }

  private getKeyboardInputForSlot(slot: number): InputState {
    const isMan = this.transmission === 'manual';
    if (this.playerCount === 1 && slot === 0) {
      const up = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
      const down = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
      const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
      const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
      const touchSteer =
        this.touchInput.steer !== undefined && Math.abs(this.touchInput.steer) > 0.05
          ? this.touchInput.steer
          : 0;
      const kbSteer = right - left;
      const gyroSteer = this.gyro.isEnabled() ? this.gyro.getSteer() : 0;
      const steer = touchSteer !== 0 ? touchSteer : kbSteer !== 0 ? kbSteer : gyroSteer;
      return {
        throttle: Math.max(up, this.touchInput.throttle ?? 0),
        brake: Math.max(down, this.touchInput.brake ?? 0),
        steer,
        handbrake: this.keys.has('Space') || Boolean(this.touchInput.handbrake),
        boost:
          this.keys.has('ShiftLeft') ||
          this.keys.has('ShiftRight') ||
          (!isMan && this.keys.has('KeyE')) ||
          Boolean(this.touchInput.boost),
        clutch: isMan && (this.keys.has('KeyF') || this.keys.has('KeyZ')),
      };
    }

    if (slot === 0) {
      // P1: WASD + Space + Left Shift (Manual: F/Z clutch, Q/E shift)
      return {
        throttle: this.keys.has('KeyW') ? 1 : 0,
        brake: this.keys.has('KeyS') ? 1 : 0,
        steer: (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0),
        handbrake: this.keys.has('Space'),
        boost: this.keys.has('ShiftLeft') || (!isMan && this.keys.has('KeyE')),
        clutch: isMan && (this.keys.has('KeyF') || this.keys.has('KeyZ')),
      };
    }
    if (slot === 1) {
      // P2: Arrow Keys + Slash/Enter + Right Shift (Manual: Comma clutch, [/] shift)
      return {
        throttle: this.keys.has('ArrowUp') ? 1 : 0,
        brake: this.keys.has('ArrowDown') ? 1 : 0,
        steer: (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0),
        handbrake: this.keys.has('Slash') || this.keys.has('Enter'),
        boost: this.keys.has('ShiftRight') || this.keys.has('Quote'),
        clutch: isMan && this.keys.has('Comma'),
      };
    }
    // P3: IJKL + U + O
    return {
      throttle: this.keys.has('KeyI') ? 1 : 0,
      brake: this.keys.has('KeyK') ? 1 : 0,
      steer: (this.keys.has('KeyL') ? 1 : 0) - (this.keys.has('KeyJ') ? 1 : 0),
      handbrake: this.keys.has('KeyU'),
      boost: this.keys.has('KeyO'),
      clutch: false,
    };
  }

  private getCombinedInputForPlayer(slot: number): InputState {
    const kb = this.getKeyboardInputForSlot(slot);
    const pad = this.gamepads.getFrameState(slot);
    const view = this.views[slot];
    if (view) view.padConnected = pad.connected;

    const shiftUp = this.pendingShiftUp[slot];
    const shiftDown = this.pendingShiftDown[slot];
    this.pendingShiftUp[slot] = false;
    this.pendingShiftDown[slot] = false;

    if (!pad.connected) {
      return { ...kb, shiftUp, shiftDown };
    }
    return {
      throttle: Math.max(kb.throttle, pad.input.throttle),
      brake: Math.max(kb.brake, pad.input.brake),
      steer: Math.abs(pad.input.steer) > 0.01 ? pad.input.steer : kb.steer,
      handbrake: kb.handbrake || pad.input.handbrake,
      boost: kb.boost || pad.input.boost,
      clutch: Boolean(kb.clutch || pad.input.clutch),
      shiftUp,
      shiftDown,
    };
  }

  private handlePerFrameGamepadActions(): void {
    if (this.phase === 'title') {
      for (let s = 0; s < this.playerCount; s++) {
        const p = this.gamepads.getFrameState(s);
        if (p.connected && p.actions.startPressed) {
          this.startRace();
          return;
        }
      }
      return;
    }

    for (let s = 0; s < this.playerCount; s++) {
      const p = this.gamepads.getFrameState(s);
      if (!p.connected) continue;
      if (p.actions.pausePressed) {
        if (this.phase === 'racing' || this.phase === 'countdown') {
          this.pause();
          return;
        } else if (this.phase === 'paused') {
          this.resume();
          return;
        }
      }
      if (this.phase === 'racing' || this.phase === 'countdown') {
        if (p.actions.cameraPressed) this.cycleCamera(s);
        if (p.actions.respawnPressed && this.phase === 'racing') this.respawnPlayer(s);
        if (p.actions.shiftUpPressed) this.pendingShiftUp[s] = true;
        if (p.actions.shiftDownPressed) this.pendingShiftDown[s] = true;
      }
    }
  }

  private stepSimulation(dt: number): void {
    const leadPlayer = this.racers[0];
    if (!leadPlayer) return;

    const isAttract = this.phase === 'title';
    const isFinished = this.phase === 'finished';
    const isCountdown = this.phase === 'countdown';

    if (isCountdown) {
      this.countdownTimer -= dt;
      const curInt = Math.ceil(this.countdownTimer);
      if (curInt < this.lastCountdownInt && curInt >= 0) {
        this.lastCountdownInt = curInt;
        if (curInt > 0 && curInt <= 3) {
          this.audio.playCountdownBeep(false);
        } else if (curInt === 0) {
          this.audio.playCountdownBeep(true);
          this.phase = 'racing';
          this.views.forEach((v) => this.showBanner(v.slot, 'GO!', 'green', 1.15));
          this.onPhaseChange?.(this.phase);
        }
      }
    }

    const canDrive = this.phase === 'racing' || isAttract || isFinished;
    if (this.phase === 'racing') {
      this.raceClock += dt;
    }

    const events: PhysicsEvents = {
      onWallHit: (racer, pos, intensity) => {
        this.vfx?.burstSparks(pos, Math.ceil(4 + intensity * 10), 0xffb347, 10);
        if (racer.playerSlot >= 0 && this.phase === 'racing') {
          const v = this.views[racer.playerSlot];
          if (v) v.camShake = Math.max(v.camShake, intensity * 0.65);
          this.gamepads.rumble(racer.playerSlot, intensity * 0.8, intensity * 0.45, 130);
          if (racer.playerSlot === 0) this.audio.playImpact(intensity);
        }
      },
      onCarHit: (a, b, pos, intensity) => {
        this.vfx?.burstSparks(pos, Math.ceil(4 + intensity * 10), 0xffe082, 9);
        if (this.phase === 'racing') {
          for (const r of [a, b]) {
            if (r.playerSlot >= 0) {
              const v = this.views[r.playerSlot];
              if (v) v.camShake = Math.max(v.camShake, intensity * 0.72);
              this.gamepads.rumble(r.playerSlot, intensity * 0.9, intensity * 0.5, 150);
            }
          }
          if (a.playerSlot >= 0 || b.playerSlot >= 0) this.audio.playImpact(intensity);
        }
      },
      onCrash: (racer, pos, reason) => {
        this.vfx?.triggerCrashExplosion(pos, racer.color);
        if (this.phase === 'racing') {
          if (racer.playerSlot >= 0) {
            const v = this.views[racer.playerSlot];
            if (v) v.camShake = Math.max(v.camShake, 1.0);
            const label = reason === 'corner' ? 'CORNER CRASH!' : reason === 'wall' ? 'WALL CRASH!' : 'CRASH PILEUP!';
            this.showBanner(racer.playerSlot, label, 'red', 1.9);
            this.gamepads.rumble(racer.playerSlot, 1.0, 0.85, 360);
            this.audio.playCrashExplosion();
          } else if (leadPlayer.pos.distanceTo(pos) < 85) {
            // Nearby AI pileup boom!
            this.audio.playCrashExplosion();
          }
        }
      },
      onCrashReset: (racer) => {
        if (racer.playerSlot >= 0 && this.phase === 'racing') {
          this.showBanner(racer.playerSlot, 'BACK ON TRACK!', 'cyan', 1.0);
        }
      },
      onPitStart: (racer) => {
        if (racer.playerSlot >= 0) {
          this.showBanner(racer.playerSlot, `BOX ${racer.playerSlot + 1} • CREW SERVICING`, 'cyan', 1.6);
          if (racer.playerSlot === 0) this.audio.playLapChime(false);
        }
      },
      onPitComplete: (racer) => {
        if (racer.playerSlot >= 0) {
          this.showBanner(racer.playerSlot, 'GREEN! GO GO GO!', 'green', 1.4);
          this.gamepads.rumble(racer.playerSlot, 0.25, 0.55, 180);
          if (racer.playerSlot === 0) this.audio.playBoostBurst(2);
        }
      },
      onMiniTurbo: (racer, tier) => {
        if (racer.playerSlot >= 0 && this.phase === 'racing') {
          if (racer.playerSlot === 0) this.audio.playBoostBurst(tier);
          const labels = ['', 'MINI TURBO!', 'SUPER TURBO!', 'OVERDRIVE!'];
          const tones: Array<'gold' | 'cyan' | 'red' | 'green'> = ['gold', 'gold', 'cyan', 'cyan'];
          this.showBanner(racer.playerSlot, labels[tier], tones[tier], 1.25);
          const v = this.views[racer.playerSlot];
          if (v) v.camShake = Math.max(v.camShake, 0.22 + tier * 0.1);
          this.gamepads.rumble(racer.playerSlot, 0.28, 0.55, 180);
        }
      },
      onGearShift: (racer, _gear, upshift, cleanWithClutch) => {
        if (racer.playerSlot >= 0 && this.phase === 'racing') {
          if (!cleanWithClutch) {
            this.gamepads.rumble(racer.playerSlot, 0.55, 0.35, 160);
            if (racer.playerSlot === 0) this.audio.playGearGrind();
          } else if (racer.playerSlot === 0 && upshift && Math.abs(racer.speed) > 12) {
            this.audio.playShiftPop();
          }
        }
      },
      onLand: (racer, intensity) => {
        if (racer.playerSlot >= 0 && this.phase === 'racing') {
          const v = this.views[racer.playerSlot];
          if (v) v.camShake = Math.max(v.camShake, intensity * 0.45);
          this.gamepads.rumble(racer.playerSlot, intensity * 0.65, 0.2, 110);
          if (racer.playerSlot === 0) this.audio.playImpact(intensity * 0.55);
        }
      },
      onLapComplete: (racer, completedLap, lapTime, isBest) => {
        if (racer.playerSlot < 0 || this.phase !== 'racing') return;
        const slot = racer.playerSlot;
        const finishedAll = completedLap >= this.track.def.laps;
        if (finishedAll) {
          // Check if ALL human players have finished
          const allHumansDone = this.racers
            .filter((r) => r.playerSlot >= 0)
            .every((r) => r.finished || r.id === racer.id);
          this.showBanner(slot, 'FINISH!', 'gold', 2.4);
          if (this.playerCount === 1) {
            const totalMs = this.raceClock * 1000;
            if (this.trackRecord.bestRaceMs === null || totalMs < this.trackRecord.bestRaceMs) {
              this.trackRecord.bestRaceMs = totalMs;
              this.newRecord = true;
            }
            if (this.trackRecord.bestLapMs === null || racer.bestLap * 1000 < this.trackRecord.bestLapMs) {
              this.trackRecord.bestLapMs = racer.bestLap * 1000;
            }
            if (this.recordingGhost.length > 20 && (this.trackRecord.ghost.length === 0 || isBest)) {
              this.trackRecord.ghost = this.recordingGhost;
            }
            saveTrackRecord(this.trackId, this.trackRecord);
          }
          if (allHumansDone) {
            this.phase = 'finished';
            this.audio.playVictoryFanfare();
            this.onPhaseChange?.(this.phase);
          } else {
            this.audio.playLapChime(true);
          }
        } else {
          const isFinal = completedLap + 1 === this.track.def.laps;
          this.audio.playLapChime(isFinal);
          if (
            this.playerCount === 1 &&
            isBest &&
            completedLap >= 1 &&
            (this.trackRecord.bestLapMs === null || lapTime * 1000 < this.trackRecord.bestLapMs)
          ) {
            this.trackRecord.bestLapMs = lapTime * 1000;
            this.trackRecord.ghost = [...this.recordingGhost];
            saveTrackRecord(this.trackId, this.trackRecord);
            this.showBanner(slot, 'NEW BEST LAP!', 'cyan', 2.0);
          } else if (isFinal) {
            this.showBanner(slot, 'FINAL LAP!', 'gold', 2.2);
          } else {
            this.showBanner(slot, `LAP ${completedLap + 1} / ${this.track.def.laps}`, 'green', 1.6);
          }
          if (slot === 0 && this.playerCount === 1) {
            this.recordingGhost = [];
            this.ghostRecordAccum = 0;
          }
        }
      },
    };

    const p1Input = this.getCombinedInputForPlayer(0);

    for (const r of this.racers) {
      let input: InputState;
      if (r.playerSlot >= 0) {
        if (isAttract || r.finished || isFinished) {
          input = computeAiInput(r, this.racers, this.track, dt, null, true);
        } else {
          input = r.playerSlot === 0 ? p1Input : this.getCombinedInputForPlayer(r.playerSlot);
        }
      } else {
        input = computeAiInput(r, this.racers, this.track, dt, leadPlayer, isAttract);
      }

      stepRacerPhysics(r, input, this.racers, this.track, dt, this.raceClock, canDrive, events, this.transmission);

      // Animate ALL 20 stalls' 3D Pit Crew Workers (players AND AI bots!) + air-gun sparks & puffs!
      if (this.world && this.track.def.hasPitLane) {
        const stallIdx = r.id % this.track.pitStallFracs.length;
        this.world.setPitCrewActive(stallIdx, r.pitActive, r.pitActive ? 1 - r.pitTimer / 5.0 : 0);
        if (r.pitActive && this.vfx && Math.random() < (r.playerSlot >= 0 ? 0.35 : 0.12)) {
          const sx = (Math.random() < 0.5 ? -1 : 1) * 1.35;
          const sz = (Math.random() < 0.5 ? -1 : 1) * 1.35;
          const wp = r.pos.clone().add(new THREE.Vector3(sx, 0.4, sz));
          this.vfx.spawnSpark(wp, new THREE.Vector3((Math.random() - 0.5) * 4, 2.2, (Math.random() - 0.5) * 4), 0.42, 0.22, 0xffdf7a);
          this.vfx.spawnSmoke(wp, new THREE.Vector3(0, 1.4, 0), 0.9, 0.55, 0xe8eaed);
        }
      }

      // Damaged engine hood smoke (shows wear visually before you pit!)
      if (!r.crashed && !r.pitActive && r.health < 50 && this.vfx && Math.random() < (r.health < 25 ? 0.55 : 0.25)) {
        this.vfx.spawnSmoke(
          r.pos.clone().add(new THREE.Vector3(0, 0.85, 0)),
          new THREE.Vector3((Math.random() - 0.5) * 2, 2.2 + Math.random() * 1.5, (Math.random() - 0.5) * 2),
          r.health < 25 ? 1.55 : 1.05,
          0.75,
          r.health < 25 ? 0x26292e : 0xb8bec6
        );
      }

      // Continuous sparks & thick billowing smoke trail during a Daytona-classic tumbling wreck!
      if (r.crashed && this.vfx && Math.random() < 0.65) {
        this.vfx.spawnSmoke(
          r.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.9, (Math.random() - 0.5) * 1.4)),
          new THREE.Vector3((Math.random() - 0.5) * 3, 2.5 + Math.random() * 2.5, (Math.random() - 0.5) * 3),
          2.2,
          0.9,
          Math.random() < 0.4 ? 0x2d3035 : 0xd8dce0
        );
        if (Math.random() < 0.55) {
          this.vfx.spawnSpark(
            r.pos.clone().add(new THREE.Vector3(0, 0.5, 0)),
            new THREE.Vector3((Math.random() - 0.5) * 14, 3 + Math.random() * 7, (Math.random() - 0.5) * 14),
            0.7,
            0.35,
            Math.random() < 0.5 ? 0xffae33 : 0xfff3c4
          );
        }
      }

      // Gentle continuous controller rumble on off-track gravel or nitro boost
      if (r.playerSlot >= 0 && this.phase === 'racing' && Math.random() < 0.14) {
        if (r.offTrack && Math.abs(r.speed) > 12) {
          this.gamepads.rumble(r.playerSlot, 0.25, 0.12, 70);
        } else if (r.isBoosting) {
          this.gamepads.rumble(r.playerSlot, 0.08, 0.28, 70);
        }
      }

      // Skidmarks, tire smoke & colored drift sparks
      if (r.grounded && this.vfx) {
        const rearSlip =
          Math.abs(r.lateralSpeed) > 6.5 || r.driftActive || (r.brakeAmount > 0.65 && Math.abs(r.speed) > 22);
        const rightX = Math.cos(r.yaw);
        const rightZ = -Math.sin(r.yaw);
        const fwdX = -Math.sin(r.yaw);
        const fwdZ = -Math.cos(r.yaw);

        const rearL = new THREE.Vector3(
          r.pos.x - fwdX * 1.38 - rightX * 1.04,
          r.pos.y,
          r.pos.z - fwdZ * 1.38 - rightZ * 1.04
        );
        const rearR = new THREE.Vector3(
          r.pos.x - fwdX * 1.38 + rightX * 1.04,
          r.pos.y,
          r.pos.z - fwdZ * 1.38 + rightZ * 1.04
        );
        const rightVec = new THREE.Vector3(rightX, 0, rightZ);

        if (rearSlip && !r.offTrack) {
          if (r.hasPrevSkid) {
            this.vfx.addSkidQuad(r.prevRearLeft, rearL, rightVec, r.trackUp, 0.22, 0.56);
            this.vfx.addSkidQuad(r.prevRearRight, rearR, rightVec, r.trackUp, 0.22, 0.56);
          }
          if (Math.random() < 0.42) {
            this.vfx.spawnSmoke(
              rearL.clone().add(new THREE.Vector3(0, 0.25, 0)),
              new THREE.Vector3((Math.random() - 0.5) * 2, 1.4, (Math.random() - 0.5) * 2),
              1.1,
              0.7,
              0xe8eaed
            );
            this.vfx.spawnSmoke(
              rearR.clone().add(new THREE.Vector3(0, 0.25, 0)),
              new THREE.Vector3((Math.random() - 0.5) * 2, 1.4, (Math.random() - 0.5) * 2),
              1.1,
              0.7,
              0xe8eaed
            );
          }
          if (r.driftActive && r.driftTier >= 1 && Math.random() < 0.65) {
            const tierColor = r.driftTier >= 3 ? 0xffffff : r.driftTier === 2 ? 0x3ef0ff : 0xff9f1c;
            this.vfx.spawnSpark(
              rearL.clone().add(new THREE.Vector3(0, 0.22, 0)),
              new THREE.Vector3(-fwdX * 10 + (Math.random() - 0.5) * 4, 2 + Math.random() * 3, -fwdZ * 10 + (Math.random() - 0.5) * 4),
              0.55,
              0.24,
              tierColor
            );
            this.vfx.spawnSpark(
              rearR.clone().add(new THREE.Vector3(0, 0.22, 0)),
              new THREE.Vector3(-fwdX * 10 + (Math.random() - 0.5) * 4, 2 + Math.random() * 3, -fwdZ * 10 + (Math.random() - 0.5) * 4),
              0.55,
              0.24,
              tierColor
            );
          }
        } else if (r.offTrack && Math.abs(r.speed) > 10 && Math.random() < 0.55) {
          this.vfx.spawnSmoke(
            rearL.clone().add(new THREE.Vector3(0, 0.25, 0)),
            new THREE.Vector3((Math.random() - 0.5) * 3, 1.8, (Math.random() - 0.5) * 3),
            1.4,
            0.75,
            0xb89f78
          );
          this.vfx.spawnSmoke(
            rearR.clone().add(new THREE.Vector3(0, 0.25, 0)),
            new THREE.Vector3((Math.random() - 0.5) * 3, 1.8, (Math.random() - 0.5) * 3),
            1.4,
            0.75,
            0xb89f78
          );
        }
        r.prevRearLeft.copy(rearL);
        r.prevRearRight.copy(rearR);
        r.hasPrevSkid = rearSlip;
      } else {
        r.hasPrevSkid = false;
      }
    }

    resolveCarCollisions(this.racers, events, Boolean(this.track.def.sensitiveCrashes), canDrive);

    // Record 1P ghost at 15 Hz
    if (this.phase === 'racing' && this.playerCount === 1) {
      this.ghostRecordAccum += dt;
      if (this.ghostRecordAccum >= 1 / 15) {
        this.ghostRecordAccum = 0;
        const lapElapsed = this.raceClock - leadPlayer.lapStartTime;
        this.recordingGhost.push({
          t: lapElapsed,
          x: leadPlayer.pos.x,
          y: leadPlayer.pos.y,
          z: leadPlayer.pos.z,
          qx: leadPlayer.quat.x,
          qy: leadPlayer.quat.y,
          qz: leadPlayer.quat.z,
          qw: leadPlayer.quat.w,
        });
      }
    }

    // Banner timers
    for (const v of this.views) {
      if (v.bannerTimer > 0) {
        v.bannerTimer -= dt;
        if (v.bannerTimer <= 0) v.bannerText = null;
      }
    }

    // Audio driven by P1 (loudest)
    const driftSound = Math.max(
      leadPlayer.driftActive ? 0.85 : 0,
      Math.min(1, (Math.abs(leadPlayer.lateralSpeed) - 5) / 14)
    );
    this.audio.update({
      active: this.phase === 'racing' || this.phase === 'countdown',
      speedKmh: Math.abs(leadPlayer.speed) * 3.6,
      rpmNorm: leadPlayer.rpmNorm,
      throttle: p1Input.throttle,
      driftAmount: leadPlayer.grounded ? driftSound : 0,
      offTrack: leadPlayer.grounded && leadPlayer.offTrack,
      boosting: leadPlayer.isBoosting,
      inTunnel: leadPlayer.inTunnel,
    });
  }

  private getViewportRect(slot: number, w: number, h: number): { x: number; y: number; vw: number; vh: number; cx: number; cy: number } {
    if (this.playerCount === 1 || this.phase === 'title') {
      return { x: 0, y: 0, vw: w, vh: h, cx: 0.5, cy: 0.48 };
    }
    if (this.playerCount === 2) {
      const halfW = Math.floor(w / 2);
      if (slot === 0) return { x: 0, y: 0, vw: halfW, vh: h, cx: 0.25, cy: 0.48 };
      return { x: halfW, y: 0, vw: w - halfW, vh: h, cx: 0.75, cy: 0.48 };
    }
    // 3-Player layout: P1 top-left, P2 top-right, P3 wide bottom!
    const halfW = Math.floor(w / 2);
    const halfH = Math.floor(h / 2);
    if (slot === 0) return { x: 0, y: halfH, vw: halfW, vh: h - halfH, cx: 0.25, cy: 0.74 };
    if (slot === 1) return { x: halfW, y: halfH, vw: w - halfW, vh: h - halfH, cx: 0.75, cy: 0.74 };
    return { x: 0, y: 0, vw: w, vh: halfH, cx: 0.5, cy: 0.24 };
  }

  private syncMeshes(dt: number): void {
    for (let i = 0; i < this.racers.length; i++) {
      const r = this.racers[i];
      const rig = this.rigs[i];
      rig.root.position.copy(r.pos);
      rig.root.quaternion.copy(r.quat);
      rig.bodyGroup.rotation.x = r.pitch;
      rig.bodyGroup.rotation.z = -r.roll;
      // Subtle invulnerability blink right after 2s crash reset
      rig.root.visible = r.invulnTimer > 0 ? Math.floor(r.invulnTimer * 14) % 2 === 0 : true;

      rig.wheelPivots[0].rotation.y = r.steerAngle;
      rig.wheelPivots[1].rotation.y = r.steerAngle;
      for (const spin of rig.wheelSpinners) {
        spin.rotation.x = -r.wheelSpin;
      }

      rig.setBrakeLight(r.brakeAmount > 0.1 ? 1.0 : 0.08);
      const flameStrength = r.isBoosting ? 1.0 : r.shiftPopTimer > 0 ? 0.85 : 0;
      rig.setExhaustFlame(flameStrength, r.isBoosting || r.miniTurboTimer > 0);
    }

    const p1 = this.racers[0];
    if (this.ghostRig && p1) {
      if (this.playerCount === 1 && this.phase === 'racing' && this.trackRecord.ghost.length > 2) {
        const lapElapsed = this.raceClock - p1.lapStartTime;
        const ok = sampleGhostAtTime(
          this.trackRecord.ghost,
          lapElapsed,
          this.ghostRig.root.position,
          this.ghostRig.root.quaternion
        );
        this.ghostRig.root.visible = ok;
      } else {
        this.ghostRig.root.visible = false;
      }
    }

    if (p1) {
      const sd = new THREE.Vector3(...this.track.def.palette.sunDir).normalize();
      this.sunLight.target.position.copy(p1.pos);
      this.sunLight.position.copy(p1.pos).addScaledVector(sd, 95);
    }

    // Update each player's camera independently
    for (const view of this.views) {
      const racer = this.racers[view.slot];
      if (!racer) continue;
      this.updateCameraForView(view, racer, dt);
    }
  }

  private updateCameraForView(view: PlayerViewState, player: RacerState, dt: number): void {
    const motionScale = this.reducedMotion ? 0.2 : 1.0;
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    const speedNorm = Math.min(1, Math.abs(player.speed) / 76);

    if (this.phase === 'title' || this.phase === 'finished' || view.cameraMode === 'orbit') {
      view.orbitAngle += dt * (this.phase === 'title' ? 0.18 : 0.35);
      const isTitle = this.phase === 'title';
      const dist = isTitle ? 10.6 : 12.2;
      const height = isTitle ? 3.8 : 4.6;
      const targetPos = player.pos
        .clone()
        .add(new THREE.Vector3(Math.cos(view.orbitAngle) * dist, height, Math.sin(view.orbitAngle) * dist));
      view.camPos.lerp(targetPos, Math.min(1, dt * 4.5));
      const lookYOffset = isTitle ? -0.35 : 1.2;
      view.camLook.lerp(player.pos.clone().add(new THREE.Vector3(0, lookYOffset, 0)), Math.min(1, dt * 6));
      view.camera.position.copy(view.camPos);
      view.camera.lookAt(view.camLook);
      view.camera.fov = THREE.MathUtils.lerp(view.camera.fov, isTitle ? 50 : 54, Math.min(1, dt * 4));
      view.camera.updateProjectionMatrix();
      return;
    }

    if (player.pitActive) {
      // Dramatic side 3/4 broadcast camera so you watch all 4 animated 3D pit crew workers servicing your car!
      const pitCamPos = player.pos
        .clone()
        .addScaledVector(fwd, -4.6)
        .addScaledVector(right, 6.4)
        .add(new THREE.Vector3(0, 3.1, 0));
      const pitLook = player.pos.clone().add(new THREE.Vector3(0, 0.9, 0));
      view.camPos.lerp(pitCamPos, Math.min(1, dt * 6));
      view.camLook.lerp(pitLook, Math.min(1, dt * 8));
      view.camera.position.copy(view.camPos);
      view.camera.lookAt(view.camLook);
      view.camera.fov = THREE.MathUtils.lerp(view.camera.fov, 48, Math.min(1, dt * 5));
      view.camera.updateProjectionMatrix();
      return;
    }

    if (view.cameraMode === 'hood') {
      const hoodPos = player.pos
        .clone()
        .addScaledVector(fwd, 0.55)
        .addScaledVector(player.trackUp, 1.38);
      const lookPos = hoodPos.clone().addScaledVector(fwd, 32).addScaledVector(right, -player.steerAngle * 4);
      view.camera.position.copy(hoodPos);
      view.camera.lookAt(lookPos);
      const targetFov = 68 + speedNorm * 14 * motionScale + (player.isBoosting ? 9 * motionScale : 0);
      view.camera.fov = THREE.MathUtils.lerp(view.camera.fov, targetFov, Math.min(1, dt * 8));
      view.camera.updateProjectionMatrix();
      return;
    }

    const boostBack = player.isBoosting ? 1.85 * motionScale : 0;
    const crashPull = player.crashed ? 4.4 : 0;
    const crashLift = player.crashed ? 1.9 : 0;
    const dist = 9.3 + speedNorm * 1.45 + boostBack + crashPull;
    const height = 4.1 + speedNorm * 0.35 + crashLift;
    const velDir =
      player.speed > 10
        ? new THREE.Vector3(player.vel.x, 0, player.vel.z).normalize().lerp(fwd, 0.45).normalize()
        : fwd;

    const desiredPos = player.pos.clone().addScaledVector(velDir, -dist).add(new THREE.Vector3(0, height, 0));
    if (player.inTunnel) {
      desiredPos.y = Math.min(desiredPos.y, player.pos.y + 4.0);
    }

    const desiredLook = player.pos
      .clone()
      .addScaledVector(fwd, 13.5)
      .addScaledVector(right, player.lateralSpeed * 0.08)
      .add(new THREE.Vector3(0, 1.4, 0));

    view.camPos.lerp(desiredPos, Math.min(1, dt * (player.crashed ? 5.2 : this.phase === 'countdown' ? 6 : 9.5)));
    view.camLook.lerp(desiredLook, Math.min(1, dt * 13));

    // Layered harmonic camera trauma shake (speed vibration, drift shudder, curbs, gear kicks, impacts!)
    view.camShake = Math.max(0, view.camShake - dt * 2.4);
    const t = this.worldTime;
    const speedKmh = Math.abs(player.speed) * 3.6;
    const speedBuzz = this.phase === 'racing' && speedKmh > 140 ? ((speedKmh - 140) / 180) * 0.032 : 0;
    const curbShake = player.grounded && player.onCurb && speedKmh > 35 ? 0.095 : 0;
    const offTrackShake = player.grounded && player.offTrack && speedKmh > 25 ? 0.085 : 0;
    const driftShudder = player.driftActive && player.grounded ? 0.042 : 0;
    const shiftKick = player.shiftPopTimer > 0 ? 0.08 : 0;
    const traumaSq = view.camShake * view.camShake * 0.85;
    const shakeAmt = (traumaSq + speedBuzz + curbShake + offTrackShake + driftShudder + shiftKick) * motionScale;

    view.camera.position.copy(view.camPos);
    if (shakeAmt > 0.002) {
      const sx = (Math.sin(t * 47.3 + view.slot) * 0.65 + Math.sin(t * 89.1) * 0.35) * shakeAmt;
      const sy = (Math.cos(t * 53.7 + view.slot * 2) * 0.65 + Math.sin(t * 103.3) * 0.35) * shakeAmt * 0.78;
      view.camera.position.x += sx;
      view.camera.position.y += sy;
    }
    view.camera.lookAt(view.camLook);
    // Subtle organic horizon roll kick during drift/trauma
    if (shakeAmt > 0.01) {
      view.camera.rotateZ(Math.sin(t * 37.9 + view.slot) * shakeAmt * 0.045);
    }

    const targetFov = 60 + speedNorm * 12 * motionScale + (player.isBoosting ? 10 * motionScale : 0);
    view.camera.fov = THREE.MathUtils.lerp(view.camera.fov, targetFov, Math.min(1, dt * 7));
    view.camera.updateProjectionMatrix();
  }

  private renderFrame(): void {
    const w = this.lastViewportW;
    const h = this.lastViewportH;
    const activeCount = this.phase === 'title' ? 1 : this.playerCount;

    // Update radial Motion Blur uniforms for each viewport
    if (this.motionBlurPass) {
      const strengths = [0, 0, 0];
      const centers = [
        new THREE.Vector2(0.5, 0.48),
        new THREE.Vector2(0.5, 0.48),
        new THREE.Vector2(0.5, 0.48),
      ];
      let maxBoost = 0;
      for (let slot = 0; slot < activeCount; slot++) {
        const racer = this.racers[slot];
        const rect = this.getViewportRect(slot, w, h);
        centers[slot].set(rect.cx, rect.cy);
        if (racer && this.phase === 'racing' && !this.reducedMotion) {
          const speedRatio = Math.max(0, (Math.abs(racer.speed) * 3.6 - 105) / 210);
          const boostAdd = racer.isBoosting ? 0.52 : 0;
          strengths[slot] = Math.min(1.0, speedRatio * 0.55 + boostAdd);
          if (racer.isBoosting) maxBoost = 1;
        }
      }
      this.motionBlurPass.uniforms.uPlayerCount.value = activeCount;
      this.motionBlurPass.uniforms.uBlurStrength.value = strengths;
      this.motionBlurPass.uniforms.uBlurCenter.value = centers;
      this.motionBlurPass.uniforms.uChromatic.value = maxBoost * (this.reducedMotion ? 0 : 1);
      // Deeper shallow bokeh on Title/Finish orbit; crisp subtle horizon DoF while racing!
      const isShowcase = this.phase === 'title' || this.phase === 'finished';
      this.motionBlurPass.uniforms.uDofStrength.value = this.reducedMotion ? 0 : isShowcase ? 0.58 : 0.24;
      const trackId = this.track?.def.id;
      this.motionBlurPass.uniforms.uWarmth.value = trackId === 'solis' ? 0.16 : trackId === 'alpine' ? -0.04 : -0.06;
      const dpr = this.renderer.getPixelRatio();
      this.motionBlurPass.uniforms.uResolution.value.set(w * dpr, h * dpr);
    }

    const useComposer = this.composer && this.quality !== 'fast' && this.renderScenePass;

    if (activeCount === 1) {
      const view = this.views[0];
      if (!view) return;
      view.camera.aspect = w / Math.max(1, h);
      view.camera.updateProjectionMatrix();
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
      if (useComposer && this.composer && this.renderScenePass) {
        this.renderScenePass.camera = view.camera;
        this.composer.render();
      } else {
        this.renderer.render(this.scene, view.camera);
      }
      return;
    }

    // Split-screen multi-viewport rendering (2P or 3P!)
    if (useComposer && this.composer) {
      const buf = this.composer.readBuffer;
      const sx = buf.width / Math.max(1, w);
      const sy = buf.height / Math.max(1, h);
      const prevAutoClear = this.renderer.autoClear;
      this.renderer.autoClear = false;

      // Clear full buffer once with full viewport
      buf.viewport.set(0, 0, buf.width, buf.height);
      buf.scissor.set(0, 0, buf.width, buf.height);
      buf.scissorTest = false;
      this.renderer.setRenderTarget(buf);
      this.renderer.setScissorTest(false);
      this.renderer.clear(true, true, true);

      // Render each player's camera into its exact physical pixel rectangle on readBuffer
      for (let slot = 0; slot < activeCount; slot++) {
        const view = this.views[slot];
        if (!view) continue;
        const rect = this.getViewportRect(slot, w, h);
        const rx = Math.round(rect.x * sx);
        const ry = Math.round(rect.y * sy);
        const rw = Math.round(rect.vw * sx);
        const rh = Math.round(rect.vh * sy);
        view.camera.aspect = rect.vw / Math.max(1, rect.vh);
        view.camera.updateProjectionMatrix();

        buf.viewport.set(rx, ry, rw, rh);
        buf.scissor.set(rx, ry, rw, rh);
        buf.scissorTest = true;
        this.renderer.setRenderTarget(buf);
        this.renderer.clearDepth();
        this.renderer.render(this.scene, view.camera);
      }

      // Restore full buffer viewport/scissor before post-processing (Bloom + MotionBlur + Output)!
      buf.viewport.set(0, 0, buf.width, buf.height);
      buf.scissor.set(0, 0, buf.width, buf.height);
      buf.scissorTest = false;
      this.renderer.setRenderTarget(null);
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.setScissor(0, 0, w, h);
      this.renderer.setScissorTest(false);
      this.renderer.autoClear = prevAutoClear;

      const prevRenderEnabled = this.renderScenePass!.enabled;
      this.renderScenePass!.enabled = false;
      this.composer.render();
      this.renderScenePass!.enabled = prevRenderEnabled;
    } else {
      this.renderer.setScissorTest(true);
      for (let slot = 0; slot < activeCount; slot++) {
        const view = this.views[slot];
        if (!view) continue;
        const rect = this.getViewportRect(slot, w, h);
        view.camera.aspect = rect.vw / Math.max(1, rect.vh);
        view.camera.updateProjectionMatrix();
        this.renderer.setViewport(rect.x, rect.y, rect.vw, rect.vh);
        this.renderer.setScissor(rect.x, rect.y, rect.vw, rect.vh);
        this.renderer.clear();
        this.renderer.render(this.scene, view.camera);
      }
      this.renderer.setScissorTest(false);
    }
  }

  private getSortedRacers(): RacerState[] {
    return [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
  }

  private emitHud(): void {
    const sorted = this.getSortedRacers();
    const players: PlayerHudSnapshot[] = this.views.map((view) => {
      const r = this.racers[view.slot];
      const pos = sorted.findIndex((x) => x.id === r.id) + 1;
      return {
        slot: view.slot,
        label: this.playerCount === 1 ? 'P1' : `P${view.slot + 1}`,
        color: r.color,
        speedKmh: Math.round(Math.abs(r.speed) * 3.6),
        rpmNorm: r.rpmNorm,
        gear: r.gear,
        clutchEngaged: r.clutchEngaged,
        shiftPrompt: r.shiftPrompt,
        gearWarning: r.gearWarning,
        nitro: Math.round(r.nitro),
        isBoosting: r.isBoosting,
        driftActive: r.driftActive,
        driftTier: r.driftTier,
        driftScore: Math.round(r.driftScore),
        driftTotal: r.driftTotal,
        position: pos,
        lap: Math.min(this.track.def.laps, r.lap),
        currentLapMs: (this.raceClock - r.lapStartTime) * 1000,
        bestLapMs: r.bestLap < Infinity ? r.bestLap * 1000 : null,
        lastSplitDeltaMs: r.lastSplitDelta !== null ? r.lastSplitDelta * 1000 : null,
        wrongWay: r.wrongWay,
        slipstreaming: r.slipstreaming,
        offTrack: r.offTrack,
        airborne: !r.grounded,
        crashed: r.crashed,
        crashTimer: r.crashTimer,
        health: Math.round(r.health),
        tireWear: Math.round(r.tireWear),
        inPitLane: r.inPitLane,
        pitActive: r.pitActive,
        pitTimer: r.pitTimer,
        pitHint: r.pitHint,
        bannerText: view.bannerText,
        bannerTone: view.bannerTone,
        cameraMode: view.cameraMode,
        finished: r.finished,
        padConnected: view.padConnected,
      };
    });

    const p1 = players[0];
    if (!p1) return;

    const results: RaceResultEntry[] = [];
    if (this.phase === 'finished') {
      const leadTime = sorted[0]?.finished ? sorted[0].finishTime : this.raceClock;
      sorted.forEach((r, idx) => {
        const estTime = r.finished
          ? r.finishTime
          : this.raceClock + Math.max(0.4, (this.racers[0].totalProgress - r.totalProgress) / 52) + idx * 0.12;
        results.push({
          name: r.name,
          isPlayer: r.playerSlot >= 0,
          playerSlot: r.playerSlot,
          color: r.color,
          finishTime: estTime * 1000,
          bestLap: r.bestLap < Infinity ? r.bestLap * 1000 : 0,
          gap: idx === 0 ? 0 : Math.max(0, (estTime - leadTime) * 1000),
          finished: r.finished || idx === 0,
        });
      });
    }

    this.onHudUpdate({
      phase: this.phase,
      playerCount: this.playerCount,
      transmission: this.transmission,
      countdownValue: Math.max(0, Math.ceil(this.countdownTimer)),
      totalCars: this.racers.length,
      totalLaps: this.track.def.laps,
      raceTimeMs: this.raceClock * 1000,
      speedKmh: p1.speedKmh,
      rpmNorm: p1.rpmNorm,
      gear: p1.gear,
      clutchEngaged: p1.clutchEngaged,
      shiftPrompt: p1.shiftPrompt,
      gearWarning: p1.gearWarning,
      nitro: p1.nitro,
      isBoosting: p1.isBoosting,
      driftActive: p1.driftActive,
      driftTier: p1.driftTier,
      driftScore: p1.driftScore,
      driftTotal: p1.driftTotal,
      position: p1.position,
      lap: p1.lap,
      currentLapMs: p1.currentLapMs,
      bestLapMs: p1.bestLapMs,
      lastSplitDeltaMs: p1.lastSplitDeltaMs,
      wrongWay: p1.wrongWay,
      slipstreaming: p1.slipstreaming,
      offTrack: p1.offTrack,
      airborne: p1.airborne,
      crashed: p1.crashed,
      crashTimer: p1.crashTimer,
      health: p1.health,
      tireWear: p1.tireWear,
      inPitLane: p1.inPitLane,
      pitActive: p1.pitActive,
      pitTimer: p1.pitTimer,
      pitHint: p1.pitHint,
      bannerText: p1.bannerText,
      bannerTone: p1.bannerTone,
      cameraMode: p1.cameraMode,
      muted: this.audio.muted,
      trackBestMs: this.trackRecord.bestRaceMs,
      newRecord: this.newRecord,
      players,
      results,
    });
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const frameDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    // Poll all gamepads EXACTLY ONCE per animation frame (even when paused so Start unpauses!)
    this.gamepads.beginFrame(this.playerCount, this.transmission);
    this.handlePerFrameGamepadActions();

    if (this.phase !== 'paused') {
      this.worldTime += frameDt;
      const fixedDt = 1 / 120;
      this.simAccum = Math.min(this.simAccum + frameDt, 0.08);
      while (this.simAccum >= fixedDt) {
        this.stepSimulation(fixedDt);
        this.simAccum -= fixedDt;
      }

      this.world?.update(this.worldTime);
      this.vfx?.update(frameDt);
      this.syncMeshes(frameDt);
    }

    this.renderFrame();

    this.hudAccum += frameDt;
    if (this.hudAccum >= 0.033) {
      this.hudAccum = 0;
      if (this.minimap && this.phase !== 'title' && this.playerCount === 1) {
        this.minimap.draw(this.racers, this.track.def.accentHex);
      }
      this.emitHud();
    }
  };

  private handleResize = (): void => {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : window.innerWidth;
    const h = parent ? parent.clientHeight : window.innerHeight;
    if (w === 0 || h === 0) return;
    this.lastViewportW = w;
    this.lastViewportH = h;
    this.renderer.setSize(w, h, false);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) this.bloomPass.setSize(w, h);
    if (this.smaaPass) this.smaaPass.setSize(w, h);
    if (this.fxaaPass) {
      const dpr = this.renderer.getPixelRatio();
      this.fxaaPass.material.uniforms['resolution'].value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    this.audio.unlock();

    if (e.repeat) return;
    if (this.phase === 'racing' || this.phase === 'countdown') {
      const isMan = this.transmission === 'manual';
      if (e.code === 'KeyC' || (!isMan && e.code === 'KeyQ')) this.cycleCamera(0);
      else if (isMan && e.code === 'KeyE') this.pendingShiftUp[0] = true;
      else if (isMan && e.code === 'KeyQ') this.pendingShiftDown[0] = true;
      else if (isMan && this.playerCount >= 2 && e.code === 'BracketRight') this.pendingShiftUp[1] = true;
      else if (isMan && this.playerCount >= 2 && e.code === 'BracketLeft') this.pendingShiftDown[1] = true;
      else if (e.code === 'Period' && this.playerCount >= 2) this.cycleCamera(1);
      else if (e.code === 'KeyY' && this.playerCount >= 3) this.cycleCamera(2);
      else if (e.code === 'KeyR') this.respawnPlayer(0);
      else if (e.code === 'KeyP') this.pause();
    }
    if (e.code === 'KeyM') this.toggleMute();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.canvas.parentElement);
    }
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.clearScenario();
    this.gamepads.dispose();
    this.gyro.dispose();
    this.audio.dispose();
    this.renderer.dispose();
  }
}
