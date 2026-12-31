import * as THREE from 'three';
import { TrackPalette } from './tracks';

export interface ProceduralTextures {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  runoffMap: THREE.CanvasTexture;
  cliffMap: THREE.CanvasTexture;
  cliffBump: THREE.CanvasTexture;
  terrainMap: THREE.CanvasTexture;
  barrierMap: THREE.CanvasTexture;
  barrierBump: THREE.CanvasTexture;
  carRoughnessMap: THREE.CanvasTexture;
  carBumpMap: THREE.CanvasTexture;
  standMap: THREE.CanvasTexture;
  villaWallMap: THREE.CanvasTexture;
  villaRoofMap: THREE.CanvasTexture;
  towerMap: THREE.CanvasTexture;
  towerEmissiveMap: THREE.CanvasTexture;
  startLineMap: THREE.CanvasTexture;
  chevronMap: THREE.CanvasTexture;
  bannerMap: THREE.CanvasTexture;
  sectorBannerMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  particleGlow: THREE.CanvasTexture;
  smokePuff: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, isColor = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function createProceduralTextures(palette: TrackPalette): ProceduralTextures {
  // 1. High-Res 512x1024 Asphalt Diffuse + Roughness + Bump
  const [ac, actx] = makeCanvas(512, 1024);
  const [rc, rctx] = makeCanvas(512, 1024);
  const [bc, bctx] = makeCanvas(512, 1024);

  actx.fillStyle = palette.asphaltTint;
  actx.fillRect(0, 0, 512, 1024);
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, 512, 1024);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 1024);

  // Subtle racing line darkening (rubber marks)
  const lineGrad = actx.createLinearGradient(0, 0, 512, 0);
  lineGrad.addColorStop(0.0, 'rgba(0,0,0,0.12)');
  lineGrad.addColorStop(0.16, 'rgba(0,0,0,0.02)');
  lineGrad.addColorStop(0.32, 'rgba(0,0,0,0.20)');
  lineGrad.addColorStop(0.5, 'rgba(255,255,255,0.04)');
  lineGrad.addColorStop(0.68, 'rgba(0,0,0,0.20)');
  lineGrad.addColorStop(0.84, 'rgba(0,0,0,0.02)');
  lineGrad.addColorStop(1.0, 'rgba(0,0,0,0.12)');
  actx.fillStyle = lineGrad;
  actx.fillRect(0, 0, 512, 1024);

  // Smoother rubber groove on roughness map for realistic specular glint
  const roughGrad = rctx.createLinearGradient(0, 0, 512, 0);
  roughGrad.addColorStop(0, 'rgba(235,235,235,0.65)');
  roughGrad.addColorStop(0.32, 'rgba(110,110,110,0.65)');
  roughGrad.addColorStop(0.5, 'rgba(220,220,220,0.5)');
  roughGrad.addColorStop(0.68, 'rgba(110,110,110,0.65)');
  roughGrad.addColorStop(1, 'rgba(235,235,235,0.65)');
  rctx.fillStyle = roughGrad;
  rctx.fillRect(0, 0, 512, 1024);

  // High-detail asphalt aggregate mineral grain
  const imgData = actx.getImageData(0, 0, 512, 1024);
  const bumpData = bctx.getImageData(0, 0, 512, 1024);
  const d = imgData.data;
  const bd = bumpData.data;
  for (let i = 0; i < 512 * 1024; i++) {
    const n = (hash(i * 1.31) - 0.5) * 30;
    const fine = (hash(i * 7.19 + 42) - 0.5) * 16;
    const delta = n * 0.72 + fine * 0.48;
    const idx = i * 4;
    d[idx] = Math.min(255, Math.max(0, d[idx] + delta));
    d[idx + 1] = Math.min(255, Math.max(0, d[idx + 1] + delta));
    d[idx + 2] = Math.min(255, Math.max(0, d[idx + 2] + delta));

    const bv = Math.min(255, Math.max(0, 128 + delta * 2.5));
    bd[idx] = bv;
    bd[idx + 1] = bv;
    bd[idx + 2] = bv;
  }
  actx.putImageData(imgData, 0, 0);
  bctx.putImageData(bumpData, 0, 0);

  // Subtle asphalt tar micro-seams
  actx.strokeStyle = 'rgba(0,0,0,0.18)';
  actx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const startX = hash(i * 11.7) * 440 + 36;
    const startY = hash(i * 5.3) * 1024;
    actx.beginPath();
    actx.moveTo(startX, startY);
    for (let s = 1; s <= 5; s++) {
      actx.lineTo(startX + (hash(i * 3.1 + s) - 0.5) * 42, startY + s * 32);
    }
    actx.stroke();
  }

  // Longitudinal tire streak variation
  actx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let i = 0; i < 22; i++) {
    const x = hash(i * 9.3) * 512;
    actx.fillRect(x, 0, 2 + hash(i * 3.1) * 7, 1024);
  }

  // Crisp shoulder lines
  actx.fillStyle = palette.isNight ? 'rgba(255,220,165,0.9)' : 'rgba(248,246,240,0.9)';
  actx.fillRect(14, 0, 12, 1024);
  actx.fillRect(512 - 26, 0, 12, 1024);

  // Dashed center line
  actx.fillStyle = palette.isNight ? 'rgba(255,190,105,0.62)' : 'rgba(255,252,242,0.58)';
  for (let y = 32; y < 1024; y += 256) {
    actx.fillRect(253, y, 7, 140);
  }

  const asphaltMap = configureTexture(ac, 1, 1, true);
  const asphaltRoughness = configureTexture(rc, 1, 1, false);
  const asphaltBump = configureTexture(bc, 1, 1, false);

  // 2. Curb texture (bold weathered stripes)
  const [cc, cctx] = makeCanvas(128, 256);
  cctx.fillStyle = palette.curbA;
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillStyle = palette.curbB;
  cctx.fillRect(0, 128, 128, 128);
  for (let i = 0; i < 1600; i++) {
    const x = hash(i * 5.7) * 128;
    const y = hash(i * 2.9) * 256;
    cctx.fillStyle = `rgba(18,16,14,${(hash(i * 8.1) * 0.16).toFixed(3)})`;
    cctx.fillRect(x, y, 2, 2);
  }
  cctx.fillStyle = 'rgba(0,0,0,0.28)';
  cctx.fillRect(0, 0, 10, 256);
  cctx.fillRect(118, 0, 10, 256);
  const curbMap = configureTexture(cc, 1, 1, true);

  // 3. Runoff gravel/sand texture
  const [gc, gctx] = makeCanvas(256, 256);
  gctx.fillStyle = palette.isNight ? '#303940' : '#b7aa92';
  gctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 12000; i++) {
    const x = hash(i * 1.9) * 256;
    const y = hash(i * 4.3) * 256;
    const light = hash(i * 7.7) > 0.5;
    gctx.fillStyle = light ? 'rgba(255,255,255,0.11)' : 'rgba(0,0,0,0.14)';
    gctx.fillRect(x, y, 2, 2);
  }
  const runoffMap = configureTexture(gc, 1, 1, true);

  // 4. Stratified Cliff Rock Texture + Bump
  const [cfc, cfctx] = makeCanvas(256, 256);
  const [cfbc, cfbctx] = makeCanvas(256, 256);
  cfctx.fillStyle = palette.cliffColor;
  cfctx.fillRect(0, 0, 256, 256);
  cfbctx.fillStyle = '#808080';
  cfbctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 6) {
    const shade = (hash(y * 3.7) - 0.5) * 42;
    cfctx.fillStyle = shade > 0 ? `rgba(255,245,230,${(shade / 255).toFixed(3)})` : `rgba(20,16,12,${(-shade / 255).toFixed(3)})`;
    cfctx.fillRect(0, y, 256, 4 + hash(y) * 5);
    const bv = Math.min(255, Math.max(0, 128 + shade * 2.2));
    cfbctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    cfbctx.fillRect(0, y, 256, 5);
  }
  for (let i = 0; i < 6500; i++) {
    const x = hash(i * 2.1) * 256;
    const y = hash(i * 5.9) * 256;
    cfctx.fillStyle = hash(i * 3.3) > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
    cfctx.fillRect(x, y, 3, 2);
  }
  const cliffMap = configureTexture(cfc, 3, 2, true);
  const cliffBump = configureTexture(cfbc, 3, 2, false);

  // 5. Lush Terrain Embankment Texture
  const [tc, tctx] = makeCanvas(256, 256);
  tctx.fillStyle = palette.terrainColorA;
  tctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const x = hash(i * 6.1) * 256;
    const y = hash(i * 3.7) * 256;
    tctx.fillStyle = hash(i * 9.3) > 0.5 ? 'rgba(255,255,220,0.08)' : 'rgba(0,18,0,0.11)';
    tctx.fillRect(x, y, 2 + hash(i) * 3, 2 + hash(i * 2) * 3);
  }
  const terrainMap = configureTexture(tc, 2, 2, true);

  // 6. Grandstand Concrete & Tiered Seat Texture
  const [stc, stctx] = makeCanvas(256, 256);
  stctx.fillStyle = '#c8c2b8';
  stctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    stctx.fillStyle = y % 64 === 0 ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.06)';
    stctx.fillRect(0, y, 256, 30);
    stctx.fillStyle = 'rgba(0,0,0,0.28)';
    stctx.fillRect(0, y + 29, 256, 3);
  }
  for (let i = 0; i < 4000; i++) {
    stctx.fillStyle = hash(i * 4.7) > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
    stctx.fillRect(hash(i * 2.3) * 256, hash(i * 7.1) * 256, 2, 2);
  }
  const standMap = configureTexture(stc, 2, 1, true);

  // 7. Amalfi Villa Plaster Wall Texture (windows & stucco)
  const [vwc, vwctx] = makeCanvas(256, 256);
  vwctx.fillStyle = '#f2e4cf';
  vwctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3500; i++) {
    vwctx.fillStyle = hash(i * 5.2) > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(120,85,50,0.06)';
    vwctx.fillRect(hash(i * 1.4) * 256, hash(i * 3.8) * 256, 2, 2);
  }
  for (let ry = 44; ry < 220; ry += 92) {
    for (let rx = 34; rx < 220; rx += 74) {
      vwctx.fillStyle = '#2d4a5e';
      vwctx.fillRect(rx, ry, 26, 40);
      vwctx.fillStyle = '#4c7563';
      vwctx.fillRect(rx - 9, ry, 8, 40);
      vwctx.fillRect(rx + 27, ry, 8, 40);
      vwctx.fillStyle = '#d9c8b0';
      vwctx.fillRect(rx - 10, ry + 40, 46, 5);
    }
  }
  const villaWallMap = configureTexture(vwc, 1, 1, true);

  // 8. Terracotta Roof Tiles
  const [vrc, vrctx] = makeCanvas(128, 128);
  vrctx.fillStyle = '#bf5837';
  vrctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 16) {
    for (let x = 0; x < 128; x += 16) {
      const shade = (hash(x * 3 + y * 17) - 0.5) * 28;
      vrctx.fillStyle = `rgb(${Math.min(255, 191 + shade)}, ${Math.min(255, 88 + shade * 0.6)}, ${Math.min(255, 55 + shade * 0.4)})`;
      vrctx.fillRect(x, y, 15, 14);
    }
  }
  const villaRoofMap = configureTexture(vrc, 2, 2, true);

  // 9. Harbour Bay Skyscraper Window Facade + Emissive Map
  const [twc, twctx] = makeCanvas(256, 512);
  const [twec, twectx] = makeCanvas(256, 512);
  twctx.fillStyle = '#152236';
  twctx.fillRect(0, 0, 256, 512);
  twectx.fillStyle = '#000000';
  twectx.fillRect(0, 0, 256, 512);
  for (let y = 12; y < 500; y += 22) {
    for (let x = 10; x < 246; x += 24) {
      const lit = hash(x * 1.7 + y * 3.1);
      if (lit > 0.36) {
        const warm = hash(x * 4.3 + y * 9.1) > 0.28;
        const c = warm ? '#ffd485' : '#85e8ff';
        twctx.fillStyle = c;
        twectx.fillStyle = c;
        twctx.fillRect(x, y, 16, 12);
        twectx.fillRect(x, y, 16, 12);
      } else {
        twctx.fillStyle = '#1d3048';
        twctx.fillRect(x, y, 16, 12);
      }
    }
  }
  const towerMap = configureTexture(twc, 1, 1, true);
  const towerEmissiveMap = configureTexture(twec, 1, 1, true);

  // 10. Start/finish checkered line
  const [sc, sctx] = makeCanvas(512, 128);
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      sctx.fillStyle = (x + y) % 2 === 0 ? '#f6f6f2' : '#181a1f';
      sctx.fillRect(x * cw, y * ch, cw, ch);
    }
  }
  const startLineMap = configureTexture(sc, 1, 1, true);
  startLineMap.wrapS = THREE.ClampToEdgeWrapping;
  startLineMap.wrapT = THREE.ClampToEdgeWrapping;

  // 11. Corner chevron sign
  const [chc, chctx] = makeCanvas(256, 128);
  chctx.fillStyle = palette.isNight ? '#11161d' : '#f2ede4';
  chctx.fillRect(0, 0, 256, 128);
  chctx.fillStyle = palette.isNight ? '#ff9f1c' : '#e03124';
  chctx.beginPath();
  chctx.moveTo(42, 0);
  chctx.lineTo(132, 0);
  chctx.lineTo(192, 64);
  chctx.lineTo(132, 128);
  chctx.lineTo(42, 128);
  chctx.lineTo(102, 64);
  chctx.closePath();
  chctx.fill();
  chctx.strokeStyle = palette.isNight ? '#ffd280' : '#1d1e22';
  chctx.lineWidth = 8;
  chctx.strokeRect(4, 4, 248, 120);
  const chevronMap = configureTexture(chc, 1, 1, true);
  chevronMap.wrapS = THREE.ClampToEdgeWrapping;
  chevronMap.wrapT = THREE.ClampToEdgeWrapping;

  // 12. Start/Finish Gantry Banner
  const [bnc, bnctx] = makeCanvas(1024, 192);
  const bgrad = bnctx.createLinearGradient(0, 0, 1024, 0);
  bgrad.addColorStop(0, '#10141c');
  bgrad.addColorStop(0.5, '#1d2433');
  bgrad.addColorStop(1, '#10141c');
  bnctx.fillStyle = bgrad;
  bnctx.fillRect(0, 0, 1024, 192);
  bnctx.fillStyle = palette.isNight ? '#2ef2c8' : '#ff6b2b';
  bnctx.fillRect(0, 0, 1024, 14);
  bnctx.fillRect(0, 178, 1024, 14);
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 2; j++) {
      bnctx.fillStyle = (i + j) % 2 === 0 ? '#ffffff' : '#141821';
      bnctx.fillRect(28 + j * 24, 26 + i * 24, 24, 24);
      bnctx.fillRect(1024 - 76 + j * 24, 26 + i * 24, 24, 24);
    }
  }
  bnctx.fillStyle = '#f8f9fa';
  bnctx.font = 'italic 900 84px system-ui, -apple-system, sans-serif';
  bnctx.textAlign = 'center';
  bnctx.textBaseline = 'middle';
  bnctx.fillText('APEX SOLIS', 512, 92);
  bnctx.fillStyle = palette.isNight ? '#2ef2c8' : '#ffba52';
  bnctx.font = '700 22px system-ui, -apple-system, sans-serif';
  bnctx.fillText('GRAND PRIX CIRCUIT  •  OFFICIAL TIMING', 512, 148);
  const bannerMap = configureTexture(bnc, 1, 1, true);
  bannerMap.wrapS = THREE.ClampToEdgeWrapping;
  bannerMap.wrapT = THREE.ClampToEdgeWrapping;

  // 13. Sector Arch Banner
  const [sbc, sbctx] = makeCanvas(512, 96);
  sbctx.fillStyle = '#121822';
  sbctx.fillRect(0, 0, 512, 96);
  sbctx.fillStyle = palette.isNight ? '#2ef2c8' : palette.curbA;
  sbctx.fillRect(0, 0, 512, 8);
  sbctx.fillRect(0, 88, 512, 8);
  sbctx.fillStyle = '#f8f9fa';
  sbctx.font = 'italic 900 40px system-ui, -apple-system, sans-serif';
  sbctx.textAlign = 'center';
  sbctx.textBaseline = 'middle';
  sbctx.fillText('SOLIS GP  •  APEX ZONE', 256, 50);
  const sectorBannerMap = configureTexture(sbc, 1, 1, true);
  sectorBannerMap.wrapS = THREE.ClampToEdgeWrapping;
  sectorBannerMap.wrapT = THREE.ClampToEdgeWrapping;

  // 14. Carbon fiber weave
  const [cbc, cbctx] = makeCanvas(64, 64);
  cbctx.fillStyle = '#181b22';
  cbctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      cbctx.fillStyle = ((x + y) / 8) % 2 === 0 ? '#2a303d' : '#12151b';
      cbctx.fillRect(x, y, 8, 8);
    }
  }
  const carbonMap = configureTexture(cbc, 4, 4, true);

  // 14b. Weathered Concrete Guardrail Barrier (expansion seams, tire scuffs, rust stains, bottom AO grime!)
  const [brc, brctx] = makeCanvas(512, 256);
  const [brbc, brbctx] = makeCanvas(512, 256);
  brctx.fillStyle = palette.barrierColor;
  brctx.fillRect(0, 0, 512, 256);
  brbctx.fillStyle = '#808080';
  brbctx.fillRect(0, 0, 512, 256);

  // Baked Ambient Occlusion grime darkening near bottom & top lip
  const brAo = brctx.createLinearGradient(0, 0, 0, 256);
  brAo.addColorStop(0.0, 'rgba(15,18,22,0.48)'); // bottom ground grime (v=0 maps to base)
  brAo.addColorStop(0.28, 'rgba(30,28,24,0.16)');
  brAo.addColorStop(0.85, 'rgba(255,255,255,0.03)');
  brAo.addColorStop(1.0, 'rgba(0,0,0,0.22)');
  brctx.fillStyle = brAo;
  brctx.fillRect(0, 0, 512, 256);

  // Concrete aggregate & vertical rain weathering streaks
  for (let i = 0; i < 6000; i++) {
    const x = hash(i * 3.1) * 512;
    const y = hash(i * 7.9) * 256;
    brctx.fillStyle = hash(i * 1.7) > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(20,18,16,0.09)';
    brctx.fillRect(x, y, 2, 2);
  }
  for (let s = 0; s < 18; s++) {
    const sx = hash(s * 5.7) * 512;
    const sw = 3 + hash(s * 2.3) * 8;
    const sg = brctx.createLinearGradient(0, 0, 0, 256);
    sg.addColorStop(0, 'rgba(25,22,18,0.24)');
    sg.addColorStop(0.5, 'rgba(40,34,26,0.08)');
    sg.addColorStop(1, 'rgba(30,26,20,0.14)');
    brctx.fillStyle = sg;
    brctx.fillRect(sx, 0, sw, 256);
  }
  // Panel expansion joints + rust bolt marks
  for (let x = 0; x < 512; x += 128) {
    brctx.fillStyle = 'rgba(0,0,0,0.34)';
    brctx.fillRect(x, 0, 3, 256);
    brbctx.fillStyle = '#383838';
    brbctx.fillRect(x, 0, 4, 256);
    brctx.fillStyle = 'rgba(135,70,35,0.38)';
    brctx.fillRect(x + 12, 40, 4, 18);
    brctx.fillRect(x + 112, 40, 4, 18);
  }
  // Black tire-rub scuff streaks along barrier height
  for (let t = 0; t < 10; t++) {
    const tx = hash(t * 8.3) * 440;
    const tw = 38 + hash(t * 4.1) * 70;
    const ty = 95 + hash(t * 2.9) * 90;
    brctx.fillStyle = `rgba(18,18,20,${(0.14 + hash(t) * 0.2).toFixed(3)})`;
    brctx.fillRect(tx, ty, tw, 6 + hash(t * 6.7) * 14);
  }
  const barrierMap = configureTexture(brc, 1, 1, true);
  const barrierBump = configureTexture(brbc, 1, 1, false);

  // 14c. Car Clearcoat Micro-Scratches, Swirls, Road Grime & Panel Seams
  const [crrc, crrctx] = makeCanvas(512, 512);
  const [crbc, crbctx] = makeCanvas(512, 512);
  crrctx.fillStyle = '#3c3c3c'; // glossy clearcoat base roughness
  crrctx.fillRect(0, 0, 512, 512);
  crbctx.fillStyle = '#808080';
  crbctx.fillRect(0, 0, 512, 512);

  // Subtle swirl / race-wear hairline scratches
  for (let i = 0; i < 420; i++) {
    const x = hash(i * 4.3) * 512;
    const y = hash(i * 9.1) * 512;
    const len = 8 + hash(i * 2.7) * 34;
    const ang = (hash(i * 6.1) - 0.5) * 1.4;
    crrctx.strokeStyle = `rgba(155,155,155,${(0.08 + hash(i) * 0.14).toFixed(3)})`;
    crrctx.lineWidth = 1;
    crrctx.beginPath();
    crrctx.moveTo(x, y);
    crrctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    crrctx.stroke();

    crbctx.strokeStyle = 'rgba(65,65,65,0.28)';
    crbctx.beginPath();
    crbctx.moveTo(x, y);
    crbctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    crbctx.stroke();
  }
  // Fine stone-chip / tire-kickup dirt speckles near lower panels
  for (let i = 0; i < 1800; i++) {
    const x = hash(i * 1.3) * 512;
    const y = hash(i * 5.7) * 512;
    const grime = 0.08 + hash(i * 8.9) * 0.22;
    crrctx.fillStyle = `rgba(190,185,175,${grime.toFixed(3)})`;
    crrctx.fillRect(x, y, 2, 2);
  }
  // Subtle panel seam lines
  crbctx.strokeStyle = 'rgba(30,30,30,0.55)';
  crbctx.lineWidth = 2;
  crbctx.strokeRect(64, 64, 384, 384);
  crbctx.beginPath();
  crbctx.moveTo(256, 0);
  crbctx.lineTo(256, 512);
  crbctx.stroke();
  const carRoughnessMap = configureTexture(crrc, 1, 1, false);
  const carBumpMap = configureTexture(crbc, 1, 1, false);

  // 15. Soft radial glow particle
  const [pc, pctx] = makeCanvas(64, 64);
  const pg = pctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  pg.addColorStop(0, 'rgba(255,255,255,1)');
  pg.addColorStop(0.35, 'rgba(255,255,255,0.82)');
  pg.addColorStop(1, 'rgba(255,255,255,0)');
  pctx.fillStyle = pg;
  pctx.fillRect(0, 0, 64, 64);
  const particleGlow = configureTexture(pc, 1, 1, true);
  particleGlow.wrapS = THREE.ClampToEdgeWrapping;
  particleGlow.wrapT = THREE.ClampToEdgeWrapping;

  // 16. Smoke puff
  const [smc, smctx] = makeCanvas(64, 64);
  const smg = smctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  smg.addColorStop(0, 'rgba(255,255,255,0.85)');
  smg.addColorStop(0.6, 'rgba(240,242,245,0.45)');
  smg.addColorStop(1, 'rgba(235,238,242,0)');
  smctx.fillStyle = smg;
  smctx.fillRect(0, 0, 64, 64);
  const smokePuff = configureTexture(smc, 1, 1, true);
  smokePuff.wrapS = THREE.ClampToEdgeWrapping;
  smokePuff.wrapT = THREE.ClampToEdgeWrapping;

  const all = [
    asphaltMap,
    asphaltRoughness,
    asphaltBump,
    curbMap,
    runoffMap,
    cliffMap,
    cliffBump,
    terrainMap,
    barrierMap,
    barrierBump,
    carRoughnessMap,
    carBumpMap,
    standMap,
    villaWallMap,
    villaRoofMap,
    towerMap,
    towerEmissiveMap,
    startLineMap,
    chevronMap,
    bannerMap,
    sectorBannerMap,
    carbonMap,
    particleGlow,
    smokePuff,
  ];

  return {
    asphaltMap,
    asphaltRoughness,
    asphaltBump,
    curbMap,
    runoffMap,
    cliffMap,
    cliffBump,
    terrainMap,
    barrierMap,
    barrierBump,
    carRoughnessMap,
    carBumpMap,
    standMap,
    villaWallMap,
    villaRoofMap,
    towerMap,
    towerEmissiveMap,
    startLineMap,
    chevronMap,
    bannerMap,
    sectorBannerMap,
    carbonMap,
    particleGlow,
    smokePuff,
    dispose: () => all.forEach((t) => t.dispose()),
  };
}
