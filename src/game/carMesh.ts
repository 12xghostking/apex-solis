import * as THREE from 'three';

export interface CarMeshRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelPivots: [THREE.Group, THREE.Group, THREE.Group, THREE.Group]; // FL, FR, RL, RR
  wheelSpinners: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  brakeLightMat: THREE.MeshBasicMaterial;
  exhaustFlames: [THREE.Mesh, THREE.Mesh];
  headlightGlows: [THREE.Mesh, THREE.Mesh];
  headlightSpot?: THREE.SpotLight;
  setBrakeLight: (intensity: number) => void;
  setExhaustFlame: (strength: number, isBlue: boolean) => void;
  dispose: () => void;
}

export interface CarVisualOptions {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  caliperColor: string;
  carbonMap?: THREE.Texture;
  carRoughnessMap?: THREE.Texture;
  carBumpMap?: THREE.Texture;
  isNight?: boolean;
  isPlayer?: boolean;
  isGhost?: boolean;
}

export function createCarMesh(opts: CarVisualOptions): CarMeshRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: Array<{ dispose: () => void }> = [];
  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const ghost = Boolean(opts.isGhost);

  const paintMat = regMat(
    new THREE.MeshPhysicalMaterial({
      color: ghost ? '#4df0ff' : opts.primaryColor,
      metalness: ghost ? 0.1 : 0.68,
      roughness: ghost ? 0.25 : 0.24,
      roughnessMap: ghost ? undefined : opts.carRoughnessMap,
      bumpMap: ghost ? undefined : opts.carBumpMap,
      bumpScale: ghost ? 0 : 0.012,
      clearcoat: ghost ? 0.4 : 1.0,
      clearcoatRoughness: ghost ? 0.08 : 0.11,
      transparent: ghost,
      opacity: ghost ? 0.32 : 1.0,
    })
  );

  const trimMat = regMat(
    new THREE.MeshStandardMaterial({
      color: ghost ? '#22aacc' : opts.secondaryColor,
      map: ghost ? undefined : opts.carbonMap,
      roughness: 0.42,
      metalness: 0.45,
      transparent: ghost,
      opacity: ghost ? 0.28 : 1.0,
    })
  );

  const accentMat = regMat(
    new THREE.MeshStandardMaterial({
      color: ghost ? '#b8f9ff' : opts.accentColor,
      roughness: 0.3,
      metalness: 0.5,
      emissive: ghost ? '#4df0ff' : '#000000',
      emissiveIntensity: ghost ? 0.4 : 0,
      transparent: ghost,
      opacity: ghost ? 0.4 : 1.0,
    })
  );

  const glassMat = regMat(
    new THREE.MeshPhysicalMaterial({
      color: ghost ? '#8cf5ff' : '#0d1520',
      metalness: 0.15,
      roughness: 0.08,
      clearcoat: 1.0,
      transparent: true,
      opacity: ghost ? 0.24 : 0.86,
    })
  );

  // --- Sculpted GT lower chassis profile extruded side-to-side ---
  // In local coords: -Z is forward, +Y is up, +X is right
  const chassisShape = new THREE.Shape();
  // X = -Z (forward axis), Y = height
  chassisShape.moveTo(-2.22, 0.24); // rear diffuser bottom
  chassisShape.lineTo(2.26, 0.22);  // front splitter bottom
  chassisShape.quadraticCurveTo(2.36, 0.38, 2.22, 0.56); // front nose curve
  chassisShape.quadraticCurveTo(1.75, 0.72, 1.08, 0.80); // low sculpted hood
  chassisShape.lineTo(-1.82, 0.88); // beltline sweeping up slightly to rear deck
  chassisShape.quadraticCurveTo(-2.28, 0.86, -2.30, 0.54); // rear tail fascia
  chassisShape.closePath();

  const chassisGeo = regGeo(
    new THREE.ExtrudeGeometry(chassisShape, {
      depth: 1.88,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.07,
      bevelSegments: 3,
      curveSegments: 10,
    })
  );
  chassisGeo.translate(0, 0, -0.94);
  chassisGeo.rotateY(Math.PI / 2); // now shape X -> local -Z (forward)
  const chassis = new THREE.Mesh(chassisGeo, paintMat);
  chassis.castShadow = !ghost;
  chassis.receiveShadow = !ghost;
  bodyGroup.add(chassis);

  // Sculpted cockpit canopy
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-1.35, 0.82);
  canopyShape.quadraticCurveTo(-0.55, 1.30, 0.35, 1.24);
  canopyShape.quadraticCurveTo(0.88, 1.12, 1.18, 0.76);
  canopyShape.closePath();
  const canopyGeo = regGeo(
    new THREE.ExtrudeGeometry(canopyShape, {
      depth: 1.24,
      bevelEnabled: true,
      bevelThickness: 0.13,
      bevelSize: 0.06,
      bevelSegments: 3,
    })
  );
  canopyGeo.translate(0, 0, -0.62);
  canopyGeo.rotateY(Math.PI / 2);
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.castShadow = !ghost;
  bodyGroup.add(canopy);

  // Roof paint strip over cockpit
  const roofCapGeo = regGeo(new THREE.BoxGeometry(1.06, 0.08, 0.92));
  const roofCap = new THREE.Mesh(roofCapGeo, paintMat);
  roofCap.position.set(0, 1.27, 0.16);
  roofCap.rotation.x = -0.06;
  bodyGroup.add(roofCap);

  // Racing stripe accent down hood & roof
  const stripeGeo = regGeo(new THREE.BoxGeometry(0.28, 0.04, 1.38));
  const hoodStripe = new THREE.Mesh(stripeGeo, accentMat);
  hoodStripe.position.set(0, 0.80, -1.35);
  hoodStripe.rotation.x = 0.13;
  bodyGroup.add(hoodStripe);

  // Front carbon splitter + side skirts + rear diffuser
  const splitter = new THREE.Mesh(regGeo(new THREE.BoxGeometry(2.14, 0.08, 0.56)), trimMat);
  splitter.position.set(0, 0.21, -2.14);
  bodyGroup.add(splitter);

  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.18, 0.12, 2.35)), trimMat);
    skirt.position.set(side * 1.02, 0.24, 0.02);
    bodyGroup.add(skirt);

    // Side air intake scoop
    const intake = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.12, 0.28, 0.85)), trimMat);
    intake.position.set(side * 1.03, 0.56, 0.52);
    bodyGroup.add(intake);

    // Flared rear haunch badge / mirror
    const mirrorStem = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.24, 0.07, 0.16)), trimMat);
    mirrorStem.position.set(side * 0.98, 0.91, -0.58);
    const mirrorCap = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.22, 0.11, 0.22)), paintMat);
    mirrorCap.position.set(side * 1.12, 0.94, -0.58);
    bodyGroup.add(mirrorStem, mirrorCap);
  }

  const diffuser = new THREE.Mesh(regGeo(new THREE.BoxGeometry(1.92, 0.26, 0.34)), trimMat);
  diffuser.position.set(0, 0.28, 2.22);
  bodyGroup.add(diffuser);
  for (let f = -2; f <= 2; f++) {
    const fin = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.05, 0.24, 0.28)), trimMat);
    fin.position.set(f * 0.34, 0.28, 2.32);
    bodyGroup.add(fin);
  }

  // Swan-neck GT Rear Wing
  const wingBlade = new THREE.Mesh(regGeo(new THREE.BoxGeometry(2.14, 0.06, 0.44)), trimMat);
  wingBlade.position.set(0, 1.24, 2.02);
  wingBlade.rotation.x = 0.16;
  wingBlade.castShadow = !ghost;
  bodyGroup.add(wingBlade);

  const wingEdge = new THREE.Mesh(regGeo(new THREE.BoxGeometry(2.16, 0.04, 0.12)), accentMat);
  wingEdge.position.set(0, 1.27, 2.18);
  bodyGroup.add(wingEdge);

  for (const side of [-1, 1]) {
    const endplate = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.05, 0.34, 0.56)), paintMat);
    endplate.position.set(side * 1.07, 1.20, 2.02);
    const pylon = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.06, 0.42, 0.18)), trimMat);
    pylon.position.set(side * 0.46, 1.05, 1.94);
    pylon.rotation.x = -0.22;
    bodyGroup.add(endplate, pylon);
  }

  // Dual LED Headlights
  const hlMat = regMat(
    new THREE.MeshBasicMaterial({
      color: ghost ? '#7ef7ff' : '#f4fbff',
      transparent: ghost,
      opacity: ghost ? 0.5 : 1,
    })
  );
  const hlGeo = regGeo(new THREE.BoxGeometry(0.46, 0.11, 0.14));
  const hlL = new THREE.Mesh(hlGeo, hlMat);
  hlL.position.set(-0.68, 0.61, -2.24);
  hlL.rotation.y = 0.22;
  const hlR = new THREE.Mesh(hlGeo, hlMat);
  hlR.position.set(0.68, 0.61, -2.24);
  hlR.rotation.y = -0.22;
  bodyGroup.add(hlL, hlR);

  // Full-width sculpted LED taillight / brake light bar
  const brakeLightMat = regMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#8f1111'),
      transparent: ghost,
      opacity: ghost ? 0.3 : 1.0,
    })
  );
  const tailBar = new THREE.Mesh(regGeo(new THREE.BoxGeometry(1.76, 0.10, 0.08)), brakeLightMat);
  tailBar.position.set(0, 0.72, 2.31);
  bodyGroup.add(tailBar);

  for (const side of [-1, 1]) {
    const tailWing = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.44, 0.16, 0.09)), brakeLightMat);
    tailWing.position.set(side * 0.78, 0.72, 2.31);
    bodyGroup.add(tailWing);
  }

  // Dual Exhaust Pipes & Multi-layered Glowing Afterburner Plumes
  const pipeGeo = regGeo(new THREE.CylinderGeometry(0.085, 0.095, 0.24, 12));
  pipeGeo.rotateX(Math.PI / 2);
  const pipeMat = regMat(new THREE.MeshStandardMaterial({ color: '#8a929e', metalness: 0.9, roughness: 0.25 }));

  const flameOuterGeo = regGeo(new THREE.ConeGeometry(0.14, 1.15, 14, 1, true));
  flameOuterGeo.rotateX(Math.PI / 2);
  flameOuterGeo.translate(0, 0, 0.56);
  const flameOuterMat = regMat(
    new THREE.MeshBasicMaterial({
      color: '#ff962e',
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const flameCoreGeo = regGeo(new THREE.ConeGeometry(0.075, 0.68, 12));
  flameCoreGeo.rotateX(Math.PI / 2);
  flameCoreGeo.translate(0, 0, 0.34);
  const flameCoreMat = regMat(
    new THREE.MeshBasicMaterial({
      color: '#fff4db',
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  const exhaustFlames: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(pipeGeo, pipeMat);
    pipe.position.set(side * 0.42, 0.32, 2.32);
    const flame = new THREE.Mesh(flameOuterGeo, flameOuterMat);
    flame.position.set(side * 0.42, 0.32, 2.34);
    const core = new THREE.Mesh(flameCoreGeo, flameCoreMat);
    flame.add(core);
    flame.visible = false;
    bodyGroup.add(pipe, flame);
    exhaustFlames.push(flame);
  }

  // Optional player night headlight spot
  let headlightSpot: THREE.SpotLight | undefined;
  if (opts.isNight && opts.isPlayer && !ghost) {
    headlightSpot = new THREE.SpotLight('#e8f4ff', 85, 110, Math.PI * 0.22, 0.55, 1.3);
    headlightSpot.position.set(0, 0.85, -2.1);
    const target = new THREE.Object3D();
    target.position.set(0, -1.2, -36);
    bodyGroup.add(target);
    headlightSpot.target = target;
    bodyGroup.add(headlightSpot);
  }

  // --- 4 Articulated Wheels (FL, FR, RL, RR) ---
  const tireMat = regMat(
    new THREE.MeshStandardMaterial({
      color: ghost ? '#3ad7e6' : '#181a1f',
      roughness: 0.88,
      metalness: 0.05,
      transparent: ghost,
      opacity: ghost ? 0.3 : 1,
    })
  );
  const rimMat = regMat(
    new THREE.MeshStandardMaterial({
      color: ghost ? '#9cf5ff' : '#cfd6de',
      roughness: 0.24,
      metalness: 0.86,
      transparent: ghost,
      opacity: ghost ? 0.35 : 1,
    })
  );
  const caliperMat = regMat(
    new THREE.MeshBasicMaterial({ color: ghost ? '#60f0ff' : opts.caliperColor })
  );

  const wheelPositions: Array<[number, number, number, number]> = [
    [-1.02, 0.36, -1.38, 0.36], // FL
    [1.02, 0.36, -1.38, 0.36],  // FR
    [-1.06, 0.38, 1.36, 0.38],  // RL (wider rear)
    [1.06, 0.38, 1.36, 0.38],   // RR
  ];

  const wheelPivots: THREE.Group[] = [];
  const wheelSpinners: THREE.Group[] = [];

  wheelPositions.forEach(([x, y, z, radius], idx) => {
    const isRear = idx >= 2;
    const width = isRear ? 0.38 : 0.31;
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);

    const spinner = new THREE.Group();
    pivot.add(spinner);

    const tireGeo = regGeo(new THREE.CylinderGeometry(radius, radius, width, 32));
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = !ghost;
    spinner.add(tire);

    // Outer alloy rim + 5 spokes
    const rimSide = x > 0 ? 1 : -1;
    const hubGeo = regGeo(new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width + 0.02, 22));
    hubGeo.rotateZ(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeo, rimMat);
    spinner.add(hub);

    const spokeGeo = regGeo(new THREE.BoxGeometry(0.04, radius * 0.56, 0.065));
    for (let s = 0; s < 5; s++) {
      const ang = (s / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, trimMat);
      spoke.position.set(rimSide * (width * 0.5 + 0.01), Math.cos(ang) * radius * 0.31, Math.sin(ang) * radius * 0.31);
      spoke.rotation.x = ang;
      spinner.add(spoke);
    }

    // Brake caliper (does not spin)
    if (!ghost) {
      const cal = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.14, 0.22, 0.14)), caliperMat);
      cal.position.set(rimSide * (width * 0.25), 0.08, isRear ? -0.14 : 0.14);
      pivot.add(cal);
    }

    bodyGroup.add(pivot);
    wheelPivots.push(pivot);
    wheelSpinners.push(spinner);
  });

  // Soft under-chassis + 4-wheel contact Ambient Occlusion shadows
  if (!ghost) {
    const shadowGeo = regGeo(new THREE.PlaneGeometry(2.75, 5.25));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 256;
    const sctx = shadowCanvas.getContext('2d')!;
    // Wide soft underbody AO
    const grad = sctx.createRadialGradient(64, 128, 18, 64, 128, 118);
    grad.addColorStop(0, 'rgba(0,0,0,0.72)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.38)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 256);
    // Crisp dark contact AO pools directly beneath each tire
    const wheelPts = [
      [26, 62],
      [102, 62],
      [24, 192],
      [104, 192],
    ];
    for (const [wx, wy] of wheelPts) {
      const wg = sctx.createRadialGradient(wx, wy, 2, wx, wy, 22);
      wg.addColorStop(0, 'rgba(0,0,0,0.88)');
      wg.addColorStop(1, 'rgba(0,0,0,0)');
      sctx.fillStyle = wg;
      sctx.beginPath();
      sctx.arc(wx, wy, 22, 0, Math.PI * 2);
      sctx.fill();
    }
    const sTex = new THREE.CanvasTexture(shadowCanvas);
    disposables.push(sTex);
    const shadowMat = regMat(
      new THREE.MeshBasicMaterial({
        map: sTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    const shadowBlob = new THREE.Mesh(shadowGeo, shadowMat);
    shadowBlob.position.y = 0.055;
    root.add(shadowBlob);
  }

  return {
    root,
    bodyGroup,
    wheelPivots: wheelPivots as [THREE.Group, THREE.Group, THREE.Group, THREE.Group],
    wheelSpinners: wheelSpinners as [THREE.Group, THREE.Group, THREE.Group, THREE.Group],
    brakeLightMat,
    exhaustFlames: exhaustFlames as [THREE.Mesh, THREE.Mesh],
    headlightGlows: [hlL, hlR],
    headlightSpot,
    setBrakeLight: (intensity: number) => {
      if (ghost) return;
      const clamped = Math.max(0, Math.min(1, intensity));
      // Rest dim crimson -> bright HDR-bloom red on brake
      brakeLightMat.color.setRGB(
        0.55 + clamped * 2.1,
        0.04 + clamped * 0.14,
        0.04 + clamped * 0.06
      );
    },
    setExhaustFlame: (strength: number, isBlue: boolean) => {
      if (ghost) return;
      const active = strength > 0.05;
      flameOuterMat.color.set(isBlue ? '#38d9ff' : '#ff8c24');
      flameCoreMat.color.set(isBlue ? '#e8fbff' : '#fff3d4');
      flameOuterMat.opacity = 0.28 + strength * 0.26;
      for (const f of exhaustFlames) {
        f.visible = active;
        if (active) {
          const jitter = 0.8 + Math.random() * 0.45;
          f.scale.set(0.7 + strength * 0.5, 0.7 + strength * 0.5, (0.5 + strength * 1.15) * jitter);
        }
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
