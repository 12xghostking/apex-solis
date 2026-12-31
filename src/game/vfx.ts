import * as THREE from 'three';
import { ProceduralTextures } from './textures';

interface Particle {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
  drag: number;
}

export class VfxSystem {
  public readonly group = new THREE.Group();

  // Skidmark ribbon ring buffer (each quad = 2 triangles = 6 verts)
  private readonly maxSkids = 680;
  private skidCursor = 0;
  private skidPos: Float32Array;
  private skidAlpha: Float32Array;
  private skidGeo: THREE.BufferGeometry;
  private skidMat: THREE.ShaderMaterial;

  // Pooled soft smoke/dust particles
  private readonly maxSmoke = 220;
  private smokePool: Particle[] = [];
  private smokePos: Float32Array;
  private smokeColor: Float32Array;
  private smokeSize: Float32Array;
  private smokeGeo: THREE.BufferGeometry;
  private smokePoints: THREE.Points;

  // Pooled glowing spark particles
  private readonly maxSparks = 200;
  private sparkPool: Particle[] = [];
  private sparkPos: Float32Array;
  private sparkColor: Float32Array;
  private sparkSize: Float32Array;
  private sparkGeo: THREE.BufferGeometry;
  private sparkPoints: THREE.Points;

  constructor(textures: ProceduralTextures) {
    // --- Skidmarks ---
    this.skidPos = new Float32Array(this.maxSkids * 6 * 3);
    this.skidAlpha = new Float32Array(this.maxSkids * 6);
    this.skidGeo = new THREE.BufferGeometry();
    this.skidGeo.setAttribute('position', new THREE.BufferAttribute(this.skidPos, 3));
    this.skidGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.skidAlpha, 1));
    this.skidMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          gl_FragColor = vec4(0.06, 0.06, 0.07, vAlpha);
        }
      `,
    });
    const skidMesh = new THREE.Mesh(this.skidGeo, this.skidMat);
    skidMesh.frustumCulled = false;
    this.group.add(skidMesh);

    // --- Smoke / Dust Particles ---
    this.smokePos = new Float32Array(this.maxSmoke * 3);
    this.smokeColor = new Float32Array(this.maxSmoke * 3);
    this.smokeSize = new Float32Array(this.maxSmoke);
    for (let i = 0; i < this.maxSmoke; i++) {
      this.smokePool.push({ active: false, life: 0, maxLife: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, size: 1, r: 1, g: 1, b: 1, gravity: 0, drag: 0 });
      this.smokePos[i * 3 + 1] = -999;
    }
    this.smokeGeo = new THREE.BufferGeometry();
    this.smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePos, 3));
    this.smokeGeo.setAttribute('color', new THREE.BufferAttribute(this.smokeColor, 3));
    this.smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(this.smokeSize, 1));
    const smokeMat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: textures.smokePuff } },
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      vertexShader: /* glsl */ `
        attribute float aSize;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (340.0 / max(-mv.z, 1.0)), 1.0, 140.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec3 vColor;
        void main() {
          vec4 t = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor, t.a * 0.42);
        }
      `,
    });
    this.smokePoints = new THREE.Points(this.smokeGeo, smokeMat);
    this.smokePoints.frustumCulled = false;
    this.group.add(this.smokePoints);

    // --- Glowing Sparks ---
    this.sparkPos = new Float32Array(this.maxSparks * 3);
    this.sparkColor = new Float32Array(this.maxSparks * 3);
    this.sparkSize = new Float32Array(this.maxSparks);
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparkPool.push({ active: false, life: 0, maxLife: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, size: 1, r: 1, g: 1, b: 1, gravity: 0, drag: 0 });
      this.sparkPos[i * 3 + 1] = -999;
    }
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparkGeo.setAttribute('color', new THREE.BufferAttribute(this.sparkColor, 3));
    this.sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(this.sparkSize, 1));
    const sparkMat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: textures.particleGlow } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      vertexShader: /* glsl */ `
        attribute float aSize;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (280.0 / max(-mv.z, 1.0)), 2.0, 64.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec3 vColor;
        void main() {
          vec4 t = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor * 1.45, t.a);
        }
      `,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.group.add(this.sparkPoints);
  }

  public addSkidQuad(
    a: THREE.Vector3,
    b: THREE.Vector3,
    right: THREE.Vector3,
    up: THREE.Vector3,
    halfWidth = 0.22,
    alpha = 0.55
  ): void {
    const idx = this.skidCursor;
    this.skidCursor = (this.skidCursor + 1) % this.maxSkids;
    const base = idx * 6;
    const rx = right.x * halfWidth;
    const ry = right.y * halfWidth;
    const rz = right.z * halfWidth;
    const lift = 0.055;
    const ax = a.x + up.x * lift;
    const ay = a.y + up.y * lift;
    const az = a.z + up.z * lift;
    const bx = b.x + up.x * lift;
    const by = b.y + up.y * lift;
    const bz = b.z + up.z * lift;

    const verts = [
      ax - rx, ay - ry, az - rz,
      ax + rx, ay + ry, az + rz,
      bx + rx, by + ry, bz + rz,
      ax - rx, ay - ry, az - rz,
      bx + rx, by + ry, bz + rz,
      bx - rx, by - ry, bz - rz,
    ];
    for (let i = 0; i < 18; i++) {
      this.skidPos[base * 3 + i] = verts[i];
    }
    for (let i = 0; i < 6; i++) {
      this.skidAlpha[base + i] = alpha;
    }
    this.skidGeo.attributes.position.needsUpdate = true;
    this.skidGeo.attributes.aAlpha.needsUpdate = true;
  }

  public spawnSmoke(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    size: number,
    maxLife: number,
    colorHex: number
  ): void {
    const p = this.smokePool.find((it) => !it.active);
    if (!p) return;
    p.active = true;
    p.life = 0;
    p.maxLife = maxLife;
    p.x = pos.x;
    p.y = pos.y;
    p.z = pos.z;
    p.vx = vel.x;
    p.vy = vel.y;
    p.vz = vel.z;
    p.size = size;
    p.gravity = -1.2;
    p.drag = 2.6;
    const c = new THREE.Color(colorHex);
    p.r = c.r;
    p.g = c.g;
    p.b = c.b;
  }

  public spawnSpark(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    size: number,
    maxLife: number,
    colorHex: number
  ): void {
    const p = this.sparkPool.find((it) => !it.active);
    if (!p) return;
    p.active = true;
    p.life = 0;
    p.maxLife = maxLife;
    p.x = pos.x;
    p.y = pos.y;
    p.z = pos.z;
    p.vx = vel.x;
    p.vy = vel.y;
    p.vz = vel.z;
    p.size = size;
    p.gravity = 16.5;
    p.drag = 1.4;
    const c = new THREE.Color(colorHex);
    p.r = c.r;
    p.g = c.g;
    p.b = c.b;
  }

  public burstSparks(pos: THREE.Vector3, count: number, colorHex: number, speed = 11): void {
    for (let i = 0; i < count; i++) {
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * speed * 1.4,
        2 + Math.random() * speed * 0.7,
        (Math.random() - 0.5) * speed * 1.4
      );
      this.spawnSpark(pos, vel, 0.55 + Math.random() * 0.45, 0.25 + Math.random() * 0.35, colorHex);
    }
  }

  /** Dramatic Daytona-classic crash explosion: fireball flash + sparks + billowing smoke! */
  public triggerCrashExplosion(pos: THREE.Vector3, carColorHex: string): void {
    const carColor = new THREE.Color(carColorHex).getHex();
    // Bright orange/white shower of metallic sparks
    this.burstSparks(pos, 28, 0xffaa2b, 17);
    this.burstSparks(pos, 16, 0xfff3c4, 14);
    // Painted debris flakes flying off the car!
    this.burstSparks(pos, 10, carColor, 13);
    // Dense billowing crash smoke & dust cloud
    for (let i = 0; i < 14; i++) {
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 9,
        2.5 + Math.random() * 6.5,
        (Math.random() - 0.5) * 9
      );
      const col = i < 4 ? 0x2b2d30 : i < 9 ? 0xd8dce0 : 0xff9f40;
      this.spawnSmoke(
        pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.4, (Math.random() - 0.5) * 1.6)),
        vel,
        i < 4 ? 2.8 : 2.1,
        0.95 + Math.random() * 0.65,
        col
      );
    }
  }

  public update(dt: number): void {
    // Slowly fade oldest skidmarks
    for (let i = 0; i < this.skidAlpha.length; i++) {
      if (this.skidAlpha[i] > 0) {
        this.skidAlpha[i] = Math.max(0, this.skidAlpha[i] - dt * 0.025);
      }
    }
    this.skidGeo.attributes.aAlpha.needsUpdate = true;

    // Update smoke
    let dirtySmoke = false;
    for (let i = 0; i < this.maxSmoke; i++) {
      const p = this.smokePool[i];
      if (!p.active) continue;
      dirtySmoke = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.smokePos[i * 3 + 1] = -999;
        this.smokeSize[i] = 0;
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.life / p.maxLife;
      this.smokePos[i * 3] = p.x;
      this.smokePos[i * 3 + 1] = p.y;
      this.smokePos[i * 3 + 2] = p.z;
      this.smokeColor[i * 3] = p.r * (1 - t * 0.45);
      this.smokeColor[i * 3 + 1] = p.g * (1 - t * 0.45);
      this.smokeColor[i * 3 + 2] = p.b * (1 - t * 0.45);
      this.smokeSize[i] = p.size * (0.7 + t * 2.2) * (1 - t * 0.35);
    }
    if (dirtySmoke) {
      this.smokeGeo.attributes.position.needsUpdate = true;
      this.smokeGeo.attributes.color.needsUpdate = true;
      this.smokeGeo.attributes.aSize.needsUpdate = true;
    }

    // Update sparks
    let dirtySparks = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const p = this.sparkPool[i];
      if (!p.active) continue;
      dirtySparks = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.sparkPos[i * 3 + 1] = -999;
        this.sparkSize[i] = 0;
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.life / p.maxLife;
      this.sparkPos[i * 3] = p.x;
      this.sparkPos[i * 3 + 1] = p.y;
      this.sparkPos[i * 3 + 2] = p.z;
      this.sparkColor[i * 3] = p.r * (1 - t * 0.7);
      this.sparkColor[i * 3 + 1] = p.g * (1 - t * 0.7);
      this.sparkColor[i * 3 + 2] = p.b * (1 - t * 0.7);
      this.sparkSize[i] = p.size * (1 - t * 0.65);
    }
    if (dirtySparks) {
      this.sparkGeo.attributes.position.needsUpdate = true;
      this.sparkGeo.attributes.color.needsUpdate = true;
      this.sparkGeo.attributes.aSize.needsUpdate = true;
    }
  }

  public clear(): void {
    this.skidAlpha.fill(0);
    this.skidGeo.attributes.aAlpha.needsUpdate = true;
    this.smokePool.forEach((p, i) => {
      p.active = false;
      this.smokePos[i * 3 + 1] = -999;
      this.smokeSize[i] = 0;
    });
    this.sparkPool.forEach((p, i) => {
      p.active = false;
      this.sparkPos[i * 3 + 1] = -999;
      this.sparkSize[i] = 0;
    });
    this.smokeGeo.attributes.position.needsUpdate = true;
    this.sparkGeo.attributes.position.needsUpdate = true;
  }

  public dispose(): void {
    this.skidGeo.dispose();
    this.skidMat.dispose();
    this.smokeGeo.dispose();
    (this.smokePoints.material as THREE.Material).dispose();
    this.sparkGeo.dispose();
    (this.sparkPoints.material as THREE.Material).dispose();
  }
}
