import './style.css';
import { RacingEngine } from './game/engine';
import { TRACK_DEFS, buildTrackSvgPath } from './game/tracks';
import { CAR_SPECS, GamePhase, GraphicsQuality, HudSnapshot, PlayerHudSnapshot, TransmissionMode } from './game/types';
import { loadTrackRecord } from './game/ghost';
import { ConnectedPadInfo } from './game/gamepad';
import { GyroStatus } from './game/gyro';

function formatTime(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((totalSec - Math.floor(totalSec)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function formatDelta(ms: number): string {
  const sign = ms >= 0 ? '+' : '-';
  return `${sign}${(Math.abs(ms) / 1000).toFixed(2)}s`;
}

// DOM refs
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
const titleOverlay = document.getElementById('title-overlay') as HTMLElement;
const raceHud = document.getElementById('race-hud') as HTMLElement;
const splitHud = document.getElementById('split-hud') as HTMLElement;
const splitPanes = document.getElementById('split-panes') as HTMLElement;
const splitCountdown = document.getElementById('split-countdown') as HTMLElement;
const splitClock = document.getElementById('split-clock') as HTMLElement;
const splitBtnMute = document.getElementById('split-btn-mute') as HTMLButtonElement;
const splitBtnPause = document.getElementById('split-btn-pause') as HTMLButtonElement;

const trackSelector = document.getElementById('track-selector') as HTMLElement;
const carSelector = document.getElementById('car-selector') as HTMLElement;
const gamepadStatus = document.getElementById('gamepad-status') as HTMLElement;
const controlsStrip = document.getElementById('controls-strip') as HTMLElement;
const modeBtns = document.querySelectorAll('.mode-btn');
const btnStart = document.getElementById('btn-start') as HTMLButtonElement;
const transBtns = document.querySelectorAll('.trans-btn');
const speedLines = document.getElementById('speed-lines') as HTMLElement;

const hudPosVal = document.getElementById('hud-pos-val') as HTMLElement;
const hudPosTotal = document.getElementById('hud-pos-total') as HTMLElement;
const hudLapVal = document.getElementById('hud-lap-val') as HTMLElement;
const hudLapTotal = document.getElementById('hud-lap-total') as HTMLElement;
const hudRaceTime = document.getElementById('hud-race-time') as HTMLElement;
const hudBestLap = document.getElementById('hud-best-lap') as HTMLElement;
const hudSplitDelta = document.getElementById('hud-split-delta') as HTMLElement;
const hudSpeed = document.getElementById('hud-speed') as HTMLElement;
const hudGear = document.getElementById('hud-gear') as HTMLElement;
const hudTransBadge = document.getElementById('hud-trans-badge') as HTMLElement;
const shiftPromptEl = document.getElementById('shift-prompt') as HTMLElement;
const clutchWrap = document.getElementById('clutch-wrap') as HTMLElement;
const hudClutchVal = document.getElementById('hud-clutch-val') as HTMLElement;
const hudClutchFill = document.getElementById('hud-clutch-fill') as HTMLElement;
const manualHint = document.getElementById('manual-hint') as HTMLElement;
const crashPill = document.getElementById('crash-pill') as HTMLElement;
const pitPill = document.getElementById('pit-pill') as HTMLElement;
const hudHpVal = document.getElementById('hud-hp-val') as HTMLElement;
const hudHpFill = document.getElementById('hud-hp-fill') as HTMLElement;
const gearWarningPill = document.getElementById('gear-warning-pill') as HTMLElement;
const hudNitroVal = document.getElementById('hud-nitro-val') as HTMLElement;
const hudNitroFill = document.getElementById('hud-nitro-fill') as HTMLElement;
const rpmArc = document.getElementById('rpm-arc') as unknown as SVGPathElement;

const padDiagName = document.getElementById('pad-diag-name') as HTMLElement;
const diagSteer = document.getElementById('diag-steer') as HTMLElement;
const diagGas = document.getElementById('diag-gas') as HTMLElement;
const diagBrk = document.getElementById('diag-brk') as HTMLElement;
const padDiagRaw = document.getElementById('pad-diag-raw') as HTMLElement;

const countdownDisplay = document.getElementById('countdown-display') as HTMLElement;
const bannerToast = document.getElementById('banner-toast') as HTMLElement;
const wrongWayPill = document.getElementById('wrong-way-pill') as HTMLElement;
const slipstreamPill = document.getElementById('slipstream-pill') as HTMLElement;
const offtrackPill = document.getElementById('offtrack-pill') as HTMLElement;
const driftPill = document.getElementById('drift-pill') as HTMLElement;
const driftScore = document.getElementById('drift-score') as HTMLElement;
const driftTierDots = document.querySelectorAll('#drift-tier-dots i');

const btnCam = document.getElementById('btn-cam') as HTMLButtonElement;
const btnGyro = document.getElementById('btn-gyro') as HTMLButtonElement;
const touchGyroCal = document.getElementById('touch-gyro-cal') as HTMLButtonElement;
const dlgGyroToggle = document.getElementById('dlg-gyro-toggle') as HTMLButtonElement;
const dlgGyroCal = document.getElementById('dlg-gyro-cal') as HTMLButtonElement;
const dlgGyroStatus = document.getElementById('dlg-gyro-status') as HTMLElement;
const camBadge = document.getElementById('cam-badge') as HTMLElement;
const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
const iconSoundOn = document.getElementById('icon-sound-on') as HTMLElement;
const iconSoundOff = document.getElementById('icon-sound-off') as HTMLElement;
const btnRespawn = document.getElementById('btn-respawn') as HTMLButtonElement;
const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;

const pauseDialog = document.getElementById('pause-dialog') as HTMLDialogElement;
const finishDialog = document.getElementById('finish-dialog') as HTMLDialogElement;
const finishBadge = document.getElementById('finish-badge') as HTMLElement;
const finishTitle = document.getElementById('finish-title') as HTMLElement;
const finishRecord = document.getElementById('finish-record') as HTMLElement;
const resTotalTime = document.getElementById('res-total-time') as HTMLElement;
const resBestLap = document.getElementById('res-best-lap') as HTMLElement;
const resDriftPts = document.getElementById('res-drift-pts') as HTMLElement;
const resultsTable = document.getElementById('results-table') as HTMLOListElement;
const qualityBtns = document.querySelectorAll('#quality-selector .pill-btn');

const RPM_ARC_LEN = 245;
let lastCountdownText = '';
let lastBannerText = '';
let splitPaneCountBuilt = 0;

function updateMuteUi(muted: boolean): void {
  iconSoundOn.classList.toggle('hidden', muted);
  iconSoundOff.classList.toggle('hidden', !muted);
  splitBtnMute.textContent = muted ? '🔇' : '🔊';
}

function renderGamepadBadges(pads: ConnectedPadInfo[]): void {
  gamepadStatus.innerHTML = '';
  if (pads.length === 0) return;
  pads.slice(0, 3).forEach((pad, idx) => {
    const pill = document.createElement('span');
    pill.className = 'pad-pill';
    pill.textContent = `🎮 P${idx + 1} ${pad.label}`;
    gamepadStatus.appendChild(pill);
  });
}

function formatGearLabel(g: number): string {
  if (g === -1) return 'R';
  if (g === 0) return 'N';
  return String(g);
}

function updateControlsHint(playerCount: 1 | 2 | 3): void {
  const isMan = engine?.getTransmission() === 'manual';
  if (playerCount === 1) {
    controlsStrip.innerHTML = isMan
      ? `
        <span><kbd>WASD</kbd>/<kbd>Arrows</kbd> Drive</span>
        <span><kbd>F</kbd>/<kbd>LB</kbd> Clutch</span>
        <span><kbd>Q</kbd>/<kbd>X</kbd> Dn · <kbd>E</kbd>/<kbd>RB</kbd> Up</span>
        <span><kbd>Space</kbd>/<kbd>A</kbd> Drift</span>
        <span><kbd>Shift</kbd>/<kbd>B</kbd> Nitro</span>
      `
      : `
        <span><kbd>WASD</kbd>/<kbd>Arrows</kbd> Drive</span>
        <span><kbd>Space</kbd> Drift</span>
        <span><kbd>Shift</kbd> Nitro</span>
        <span><kbd>C</kbd> Cam</span>
        <span><kbd>Pad</kbd> RT/LT/A/X</span>
      `;
  } else if (playerCount === 2) {
    controlsStrip.innerHTML = `
      <span><b>P1</b> <kbd>WASD</kbd> <kbd>Space</kbd> <kbd>LShift</kbd></span>
      <span><b>P2</b> <kbd>Arrows</kbd> <kbd>Enter</kbd> <kbd>RShift</kbd></span>
      <span>+ Gamepads 1–2</span>
    `;
  } else {
    controlsStrip.innerHTML = `
      <span><b>P1</b> <kbd>WASD</kbd></span>
      <span><b>P2</b> <kbd>Arrows</kbd></span>
      <span><b>P3</b> <kbd>IJKL</kbd> <kbd>U</kbd> <kbd>O</kbd></span>
      <span>+ Gamepads 1–3</span>
    `;
  }
}

function ensureSplitPanes(count: number): void {
  if (splitPaneCountBuilt === count) return;
  splitPaneCountBuilt = count;
  splitHud.classList.remove('mode-2', 'mode-3');
  splitHud.classList.add(`mode-${count}`);
  splitPanes.className = `split-panes mode-${count}`;
  splitPanes.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const pane = document.createElement('div');
    pane.className = 'split-pane';
    pane.dataset.slot = String(i);
    pane.innerHTML = `
      <div class="sp-top">
        <div class="sp-badge"><span class="sp-dot"></span><span class="sp-label">P${i + 1}</span><span class="sp-pad"></span></div>
        <div class="sp-meta"><span class="sp-pos">P1</span><span class="sp-lap">L1/3</span></div>
      </div>
      <div class="sp-center-alert hidden"></div>
      <div class="sp-drift hidden"></div>
      <div class="sp-bottom">
        <div class="sp-speed-row"><span class="sp-speed">0</span><small>KM/H</small><span class="sp-gear">G1</span></div>
        <div class="sp-nitro-bar"><div class="sp-nitro-fill" style="transform:scaleX(0.4)"></div></div>
      </div>
    `;
    splitPanes.appendChild(pane);
  }
}

function updateSplitHud(players: PlayerHudSnapshot[], totalLaps: number, countdownValue: number, phase: GamePhase, raceTimeMs: number): void {
  ensureSplitPanes(players.length);
  splitClock.textContent = formatTime(raceTimeMs);

  if (phase === 'countdown' && countdownValue > 0) {
    splitCountdown.classList.remove('hidden');
    splitCountdown.textContent = String(countdownValue);
  } else {
    splitCountdown.classList.add('hidden');
  }

  players.forEach((p, idx) => {
    const pane = splitPanes.children[idx] as HTMLElement | undefined;
    if (!pane) return;
    (pane.querySelector('.sp-dot') as HTMLElement).style.background = p.color;
    (pane.querySelector('.sp-pad') as HTMLElement).textContent = p.padConnected ? '🎮' : '';
    (pane.querySelector('.sp-pos') as HTMLElement).textContent = `P${p.position}`;
    (pane.querySelector('.sp-lap') as HTMLElement).textContent = `L${p.lap}/${totalLaps}`;
    (pane.querySelector('.sp-speed') as HTMLElement).textContent = String(p.speedKmh);
    (pane.querySelector('.sp-gear') as HTMLElement).textContent = `G${formatGearLabel(p.gear)}`;
    const nFill = pane.querySelector('.sp-nitro-fill') as HTMLElement;
    nFill.style.transform = `scaleX(${Math.max(0, Math.min(1, p.nitro / 100))})`;

    const alertEl = pane.querySelector('.sp-center-alert') as HTMLElement;
    const alertText = p.pitActive
      ? `PIT STOP ${p.pitTimer.toFixed(1)}s`
      : p.crashed
      ? `CRASH! RESET ${p.crashTimer.toFixed(1)}s`
      : p.wrongWay
      ? 'WRONG WAY'
      : p.pitHint
      ? p.pitHint
      : p.bannerText
      ? p.bannerText
      : p.offTrack
      ? 'OFF TRACK'
      : '';
    if (alertText && phase === 'racing') {
      alertEl.classList.remove('hidden');
      alertEl.textContent = alertText;
    } else {
      alertEl.classList.add('hidden');
    }

    const driftEl = pane.querySelector('.sp-drift') as HTMLElement;
    if (p.driftActive && phase === 'racing') {
      driftEl.classList.remove('hidden');
      driftEl.textContent = `DRIFT +${p.driftScore}`;
    } else {
      driftEl.classList.add('hidden');
    }
  });
}

function handlePhaseChange(phase: GamePhase): void {
  const showTitle = phase === 'title';
  const isSplit = engine.getPlayerCount() > 1;
  titleOverlay.classList.toggle('hidden', !showTitle);
  raceHud.classList.toggle('hidden', showTitle || isSplit);
  splitHud.classList.toggle('hidden', showTitle || !isSplit);

  if (phase === 'paused') {
    if (!pauseDialog.open) pauseDialog.showModal();
  } else if (pauseDialog.open) {
    pauseDialog.close();
  }

  if (phase === 'finished') {
    if (!finishDialog.open) finishDialog.showModal();
  } else if (finishDialog.open) {
    finishDialog.close();
  }

  if (showTitle) {
    refreshTrackCards();
  }
}

function handleHudUpdate(snap: HudSnapshot): void {
  updateMuteUi(snap.muted);

  if (snap.playerCount > 1 && snap.phase !== 'title') {
    speedLines.classList.remove('active');
    updateSplitHud(snap.players, snap.totalLaps, snap.countdownValue, snap.phase, snap.raceTimeMs);
  } else if (snap.phase !== 'title') {
    hudPosVal.textContent = String(snap.position);
    hudPosTotal.textContent = `/${snap.totalCars}`;
    hudLapVal.textContent = String(snap.lap);
    hudLapTotal.textContent = `/${snap.totalLaps}`;
    hudRaceTime.textContent = formatTime(snap.raceTimeMs);
    hudBestLap.textContent = snap.bestLapMs !== null ? formatTime(snap.bestLapMs) : '--:--.--';

    if (snap.lastSplitDeltaMs !== null) {
      hudSplitDelta.classList.remove('hidden', 'good', 'bad');
      hudSplitDelta.classList.add(snap.lastSplitDeltaMs <= 0 ? 'good' : 'bad');
      hudSplitDelta.textContent = formatDelta(snap.lastSplitDeltaMs);
    } else {
      hudSplitDelta.classList.add('hidden');
    }

    hudSpeed.textContent = String(snap.speedKmh);
    hudGear.textContent = formatGearLabel(snap.gear);
    const isMan = snap.transmission === 'manual';
    hudTransBadge.textContent = isMan ? 'MAN' : 'AUTO';
    hudTransBadge.classList.toggle('manual', isMan);
    shiftPromptEl.classList.toggle('hidden', !isMan || !snap.shiftPrompt || snap.phase !== 'racing');
    clutchWrap.classList.toggle('hidden', !isMan);
    manualHint.classList.toggle('hidden', !isMan);
    if (isMan) {
      const clutchHeld = Math.max(0, Math.min(1, 1 - snap.clutchEngaged));
      hudClutchFill.style.transform = `scaleX(${clutchHeld.toFixed(2)})`;
      hudClutchVal.textContent = clutchHeld > 0.5 ? 'OPEN' : 'ENG';
    }
    gearWarningPill.classList.toggle('hidden', !snap.gearWarning || snap.phase !== 'racing');
    if (snap.gearWarning) gearWarningPill.textContent = snap.gearWarning;

    hudNitroVal.textContent = `${snap.nitro}%`;
    hudNitroFill.style.transform = `scaleX(${Math.max(0, Math.min(1, snap.nitro / 100))})`;
    hudNitroFill.classList.toggle('boosting', snap.isBoosting);
    hudHpVal.textContent = `${snap.health}%`;
    hudHpFill.style.transform = `scaleX(${Math.max(0, Math.min(1, snap.health / 100))})`;
    hudHpFill.classList.toggle('warn', snap.health < 65 && snap.health >= 35);
    hudHpFill.classList.toggle('crit', snap.health < 35);
    speedLines.classList.toggle('active', snap.isBoosting && snap.phase === 'racing');

    const dashOff = RPM_ARC_LEN * (1 - Math.max(0.03, Math.min(1, snap.rpmNorm)));
    rpmArc.style.strokeDashoffset = dashOff.toFixed(1);
    rpmArc.classList.toggle('redline', snap.rpmNorm > 0.87);

    camBadge.textContent = snap.cameraMode === 'chase' ? 'CH' : snap.cameraMode === 'hood' ? 'HD' : 'OR';

    if (snap.phase === 'countdown' && snap.countdownValue > 0) {
      const txt = String(snap.countdownValue);
      countdownDisplay.classList.remove('hidden');
      if (txt !== lastCountdownText) {
        lastCountdownText = txt;
        countdownDisplay.textContent = txt;
      }
    } else {
      countdownDisplay.classList.add('hidden');
      lastCountdownText = '';
    }

    if (snap.bannerText) {
      bannerToast.classList.remove('hidden', 'gold', 'cyan', 'red', 'green');
      bannerToast.classList.add(snap.bannerTone);
      if (snap.bannerText !== lastBannerText) {
        lastBannerText = snap.bannerText;
        bannerToast.textContent = snap.bannerText;
      }
    } else {
      bannerToast.classList.add('hidden');
      lastBannerText = '';
    }

    pitPill.classList.toggle('hidden', !snap.pitHint || snap.crashed || snap.phase !== 'racing');
    if (snap.pitHint) {
      pitPill.textContent = snap.pitHint;
      pitPill.className = snap.pitHint.includes('WRONG') || snap.pitHint.includes('DAMAGE')
        ? 'alert-pill danger'
        : 'alert-pill cyan';
    }
    crashPill.classList.toggle('hidden', !snap.crashed || snap.phase !== 'racing');
    if (snap.crashed) {
      crashPill.textContent = `CRASH! • RESET IN ${snap.crashTimer.toFixed(1)}s`;
    }
    wrongWayPill.classList.toggle('hidden', !snap.wrongWay || snap.crashed || snap.phase !== 'racing');
    slipstreamPill.classList.toggle('hidden', !snap.slipstreaming || snap.phase !== 'racing');
    offtrackPill.classList.toggle('hidden', !snap.offTrack || snap.wrongWay || snap.phase !== 'racing');
    driftPill.classList.toggle('hidden', !snap.driftActive || snap.phase !== 'racing');
    if (snap.driftActive) {
      driftScore.textContent = `+${snap.driftScore}`;
      driftTierDots.forEach((dot, idx) => {
        dot.className = idx < snap.driftTier ? `on-${snap.driftTier}` : '';
      });
    }
  }

  // Populate Finish Dialog standings
  if (snap.phase === 'finished' && snap.results.length > 0) {
    if (snap.playerCount > 1) {
      const winner = snap.results[0];
      finishBadge.textContent = 'SPLIT-SCREEN STANDINGS';
      finishTitle.textContent = `${winner.name} WINS!`;
      finishRecord.classList.add('hidden');
    } else {
      const p = snap.position;
      finishBadge.textContent = p === 1 ? 'GOLD PODIUM FINISH' : p <= 3 ? 'PODIUM FINISH' : 'RACE COMPLETE';
      finishTitle.textContent = p === 1 ? 'P1 VICTORY' : `P${p} FINISH`;
      finishRecord.classList.toggle('hidden', !snap.newRecord);
    }
    resTotalTime.textContent = formatTime(snap.raceTimeMs);
    resBestLap.textContent = snap.bestLapMs !== null ? formatTime(snap.bestLapMs) : '--:--.--';
    resDriftPts.textContent = snap.driftTotal.toLocaleString();

    resultsTable.innerHTML = '';
    snap.results.forEach((r, idx) => {
      const li = document.createElement('li');
      li.className = r.isPlayer ? 'result-row me' : 'result-row';
      li.innerHTML = `
        <span class="mono">P${idx + 1}</span>
        <span class="result-swatch" style="background:${r.color}"></span>
        <span>${r.name}</span>
        <span class="mono muted">${idx === 0 ? 'LEADER' : formatDelta(r.gap)}</span>
        <span class="mono">${formatTime(r.finishTime)}</span>
      `;
      resultsTable.appendChild(li);
    });
  }
}

function updateGyroUi(status: GyroStatus): void {
  const active = status === 'active';
  btnGyro.classList.toggle('active', active);
  touchGyroCal.classList.toggle('hidden', !active);
  dlgGyroToggle.classList.toggle('active', active);
  dlgGyroToggle.textContent = active ? 'Gyro: ON' : 'Gyro: Off';
  if (status === 'active') {
    dlgGyroStatus.textContent = `Active — tilt left/right to steer (${engine.getGyroTiltDeg().toFixed(0)}°).`;
  } else if (status === 'denied') {
    dlgGyroStatus.textContent = 'Permission denied. Enable Motion & Orientation Access in Safari/browser settings.';
  } else if (status === 'unsupported') {
    dlgGyroStatus.textContent = 'DeviceOrientation API unavailable on this browser.';
  } else if (status === 'no-sensor') {
    dlgGyroStatus.textContent = 'No gyroscope sensor detected (try on iPad, iPhone, or Android).';
  } else {
    dlgGyroStatus.textContent = 'Off — tap Gyro to enable left/right tilt steering.';
  }
}

const engine = new RacingEngine(canvas, handleHudUpdate, handlePhaseChange, renderGamepadBadges, updateGyroUi);
engine.attachMinimap(minimapCanvas);
renderGamepadBadges(engine.getConnectedPads());

function refreshTrackCards(): void {
  trackSelector.innerHTML = '';
  TRACK_DEFS.forEach((t) => {
    const active = engine.getTrackId() === t.id;
    const rec = loadTrackRecord(t.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = active ? 'select-card active' : 'select-card';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(active));
    const pathD = buildTrackSvgPath(t.id, 120, 12);
    const metaLabel = t.carCount && t.carCount > 6 ? `${t.laps}L · ${t.carCount} CARS` : t.difficulty;
    const bestText = rec.bestRaceMs !== null ? `Best ${formatTime(rec.bestRaceMs)}` : metaLabel;
    btn.innerHTML = `
      <div class="track-svg-wrap">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <path d="${pathD}" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="10" stroke-linejoin="round"/>
          <path d="${pathD}" fill="none" stroke="${t.accentHex}" stroke-width="5" stroke-linejoin="round"/>
        </svg>
      </div>
      <div class="card-title">${t.name}</div>
      <div class="card-meta">${bestText}</div>
    `;
    btn.addEventListener('click', () => {
      engine.unlockAudio();
      engine.selectTrack(t.id);
      refreshTrackCards();
    });
    trackSelector.appendChild(btn);
  });
}

function refreshCarCards(): void {
  carSelector.innerHTML = '';
  CAR_SPECS.forEach((c) => {
    const active = engine.getCarId() === c.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = active ? 'select-card active' : 'select-card';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(active));
    btn.innerHTML = `
      <div class="car-swatch" style="background: linear-gradient(90deg, ${c.primaryColor}, ${c.accentColor})"></div>
      <div class="card-title">${c.name}</div>
      <div class="card-meta">${c.subtitle}</div>
      <div class="stat-bars">
        <div class="stat-row"><span>SPD</span><div class="stat-track"><div class="stat-fill" style="width:${c.statSpeed}%"></div></div></div>
        <div class="stat-row"><span>GRP</span><div class="stat-track"><div class="stat-fill" style="width:${c.statGrip}%"></div></div></div>
        <div class="stat-row"><span>DRF</span><div class="stat-track"><div class="stat-fill" style="width:${c.statDrift}%"></div></div></div>
      </div>
    `;
    btn.addEventListener('click', () => {
      engine.unlockAudio();
      engine.selectCar(c.id);
      refreshCarCards();
    });
    carSelector.appendChild(btn);
  });
}

modeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const count = Number((btn as HTMLElement).dataset.players) as 1 | 2 | 3;
    engine.unlockAudio();
    engine.setPlayerCount(count);
    modeBtns.forEach((b) => {
      const isAct = b === btn;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-checked', String(isAct));
    });
    updateControlsHint(count);
  });
});

function syncTransmissionUi(mode: TransmissionMode): void {
  transBtns.forEach((b) => {
    const isAct = (b as HTMLElement).dataset.trans === mode;
    b.classList.toggle('active', isAct);
    if (b.getAttribute('role') === 'radio') b.setAttribute('aria-checked', String(isAct));
  });
  updateControlsHint(engine.getPlayerCount());
}

transBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = (btn as HTMLElement).dataset.trans as TransmissionMode;
    engine.unlockAudio();
    engine.setTransmission(mode);
    syncTransmissionUi(mode);
  });
});

// Live controller diagnostic updater inside Pause dialog
setInterval(() => {
  if (!pauseDialog.open) return;
  const d = engine.getPadDebug(0);
  padDiagName.textContent = d.connected ? `🎮 ${d.label} (${d.mapping})` : 'Press any button on controller…';
  diagGas.style.width = `${Math.round(d.throttle * 100)}%`;
  diagBrk.style.width = `${Math.round(d.brake * 100)}%`;
  const pct = Math.min(50, Math.abs(d.steer) * 50);
  diagSteer.style.width = `${pct}%`;
  diagSteer.style.left = d.steer >= 0 ? '50%' : `${50 - pct}%`;
  const btns = d.activeButtons.length > 0 ? d.activeButtons.join(',') : '—';
  padDiagRaw.textContent = `A0: ${d.rawAxis0.toFixed(2)} · A1: ${d.rawAxis1.toFixed(2)} · A2: ${d.rawAxis2.toFixed(2)} · CLU: ${d.clutch ? 'ON' : 'OFF'} · BTN: ${btns}`;
  if (engine.getGyroStatus() === 'active') {
    dlgGyroStatus.textContent = `Active — tilt left/right to steer (${engine.getGyroTiltDeg().toFixed(0)}°).`;
  }
}, 60);

refreshTrackCards();
refreshCarCards();
syncTransmissionUi(engine.getTransmission());

// Primary buttons
btnStart.addEventListener('click', () => engine.startRace());
btnCam.addEventListener('click', () => engine.cycleCamera(0));
btnGyro.addEventListener('click', () => {
  engine.unlockAudio();
  void engine.toggleGyro().then(updateGyroUi);
});
touchGyroCal.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  engine.calibrateGyro();
});
dlgGyroToggle.addEventListener('click', () => {
  engine.unlockAudio();
  void engine.toggleGyro().then(updateGyroUi);
});
dlgGyroCal.addEventListener('click', () => {
  engine.calibrateGyro();
  updateGyroUi(engine.getGyroStatus());
});
btnMute.addEventListener('click', () => updateMuteUi(engine.toggleMute()));
btnRespawn.addEventListener('click', () => engine.respawnPlayer(0));
btnPause.addEventListener('click', () => engine.pause());
splitBtnMute.addEventListener('click', () => updateMuteUi(engine.toggleMute()));
splitBtnPause.addEventListener('click', () => engine.pause());

pauseDialog.addEventListener('close', () => {
  const action = pauseDialog.returnValue;
  pauseDialog.returnValue = '';
  if (action === 'restart') engine.startRace();
  else if (action === 'title') engine.returnToTitle();
  else engine.resume();
});

finishDialog.addEventListener('close', () => {
  const action = finishDialog.returnValue;
  finishDialog.returnValue = '';
  if (action === 'again') engine.startRace();
  else engine.returnToTitle();
});

qualityBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const q = (btn as HTMLElement).dataset.quality as GraphicsQuality;
    engine.setQuality(q);
    qualityBtns.forEach((b) => b.classList.toggle('active', b === btn));
  });
});

// Always detect touch screens (including iPadOS Desktop Mode Safari!)
if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
  document.documentElement.classList.add('is-touch');
}

// Touch controls
function bindTouchHold(id: string, onChange: (down: boolean) => void): void {
  const el = document.getElementById(id);
  if (!el) return;
  const start = (e: Event) => {
    e.preventDefault();
    engine.unlockAudio();
    onChange(true);
  };
  const end = (e: Event) => {
    e.preventDefault();
    onChange(false);
  };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', end);
}

let tLeft = false;
let tRight = false;
const syncTouchSteer = () => engine.setTouchInput({ steer: (tRight ? 1 : 0) - (tLeft ? 1 : 0) });

bindTouchHold('touch-left', (d) => { tLeft = d; syncTouchSteer(); });
bindTouchHold('touch-right', (d) => { tRight = d; syncTouchSteer(); });
bindTouchHold('touch-gas', (d) => engine.setTouchInput({ throttle: d ? 1 : 0 }));
bindTouchHold('touch-brake', (d) => engine.setTouchInput({ brake: d ? 1 : 0 }));
bindTouchHold('touch-drift', (d) => engine.setTouchInput({ handbrake: d }));
bindTouchHold('touch-boost', (d) => engine.setTouchInput({ boost: d }));

window.addEventListener('beforeunload', () => engine.dispose());
