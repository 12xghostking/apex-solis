import { BuiltTrack } from './tracks';
import { RacerState } from './physics';

export class MinimapRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private pathPts: Array<{ x: number; y: number }> = [];
  private minX = 0;
  private maxX = 1;
  private minZ = 0;
  private maxZ = 1;
  private scale = 1;
  private ox = 0;
  private oy = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  public setTrack(track: BuiltTrack): void {
    const size = this.canvas.width;
    const pad = 16;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < track.samples.length; i += 4) {
      const p = track.samples[i].pos;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    this.minX = minX;
    this.maxX = maxX;
    this.minZ = minZ;
    this.maxZ = maxZ;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    this.scale = (size - pad * 2) / Math.max(spanX, spanZ);
    this.ox = (size - spanX * this.scale) * 0.5;
    this.oy = (size - spanZ * this.scale) * 0.5;

    this.pathPts = [];
    for (let i = 0; i < track.samples.length; i += 4) {
      const p = track.samples[i].pos;
      this.pathPts.push({
        x: (p.x - this.minX) * this.scale + this.ox,
        y: (p.z - this.minZ) * this.scale + this.oy,
      });
    }
  }

  public draw(racers: RacerState[], accentHex: string): void {
    const ctx = this.ctx;
    const size = this.canvas.width;
    ctx.clearRect(0, 0, size, size);
    if (this.pathPts.length < 3) return;

    // Outer track backing
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    this.pathPts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    // Start/finish line marker
    const s0 = this.pathPts[0];
    const s1 = this.pathPts[1];
    const ang = Math.atan2(s1.y - s0.y, s1.x - s0.x);
    ctx.save();
    ctx.translate(s0.x, s0.y);
    ctx.rotate(ang);
    ctx.fillStyle = accentHex;
    ctx.fillRect(-1.8, -6, 3.6, 12);
    ctx.restore();

    // Rival dots first
    for (const r of racers) {
      if (r.isPlayer) continue;
      const x = (r.pos.x - this.minX) * this.scale + this.ox;
      const y = (r.pos.z - this.minZ) * this.scale + this.oy;
      ctx.beginPath();
      ctx.arc(x, y, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = r.color;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.stroke();
    }

    // Player directional chevron on top
    const player = racers.find((r) => r.isPlayer);
    if (player) {
      const px = (player.pos.x - this.minX) * this.scale + this.ox;
      const py = (player.pos.z - this.minZ) * this.scale + this.oy;
      const fx = -Math.sin(player.yaw);
      const fz = -Math.cos(player.yaw);
      const heading = Math.atan2(fz, fx);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(heading);
      ctx.beginPath();
      ctx.moveTo(7.5, 0);
      ctx.lineTo(-5, 4.8);
      ctx.lineTo(-2.6, 0);
      ctx.lineTo(-5, -4.8);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#ff4d2e';
      ctx.stroke();
      ctx.restore();
    }
  }
}
