import * as THREE from 'three';
import { MachineConfig } from '../types/brachio';

/**
 * Generate a warm birch/popsicle-stick wood grain texture procedurally.
 */
export function createWoodTexture(maxAnisotropy: number, darker = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const base = darker ? '#b98f63' : '#dfc19a';
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 128);

  // Fine longitudinal grain streaks
  for (let i = 0; i < 160; i++) {
    const y = (i / 160) * 128;
    const alpha = 0.04 + ((Math.sin(i * 1.7) + 1) * 0.5) * 0.09;
    ctx.strokeStyle =
      i % 3 === 0
        ? `rgba(110, 72, 34, ${alpha})`
        : `rgba(255, 240, 215, ${alpha * 0.7})`;
    ctx.lineWidth = 0.8 + (i % 4) * 0.45;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) {
      const wave = Math.sin(x * 0.015 + i * 0.4) * 1.6;
      ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }

  // Subtle pore flecks
  ctx.fillStyle = darker ? 'rgba(80, 48, 20, 0.08)' : 'rgba(130, 90, 48, 0.06)';
  for (let i = 0; i < 240; i++) {
    const x = (i * 97) % 512;
    const y = (i * 53) % 128;
    ctx.fillRect(x, y, 4 + (i % 10), 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generate a tactile drafting-studio cutting mat texture with subtle metric grid
 * and BrachioGraph reachable arc markings centered at the shoulder origin.
 */
export function createMatTexture(
  maxAnisotropy: number,
  config: MachineConfig,
  matWidthCm: number,
  matDepthCm: number,
  originZOffsetCm: number,
): THREE.CanvasTexture {
  const pxPerCm = 32;
  const w = Math.round(matWidthCm * pxPerCm);
  const h = Math.round(matDepthCm * pxPerCm);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Matte architectural slate-sage cutting mat (subtle & calm)
  ctx.fillStyle = '#dde2e7';
  ctx.fillRect(0, 0, w, h);

  // Subtle matte grain
  ctx.fillStyle = 'rgba(24, 27, 32, 0.018)';
  for (let i = 0; i < 1800; i++) {
    const x = (i * 193) % w;
    const y = (i * 127) % h;
    ctx.fillRect(x, y, 2, 2);
  }

  // World (cm) -> Canvas pixel helper
  // Mat plane covers X: [-matWidth/2, +matWidth/2], Z: [-matDepth/2 + offset, +matDepth/2 + offset]
  // Note: plotter +Y maps to Three.js -Z (top of texture = low py)
  const worldToPx = (wx: number, wz: number) => ({
    px: (wx + matWidthCm / 2) * pxPerCm,
    py: (wz - (originZOffsetCm - matDepthCm / 2)) * pxPerCm,
  });

  // 1 cm minor grid lines
  ctx.strokeStyle = 'rgba(65, 76, 92, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -Math.floor(matWidthCm / 2); x <= Math.floor(matWidthCm / 2); x++) {
    const p1 = worldToPx(x, originZOffsetCm - matDepthCm / 2);
    const p2 = worldToPx(x, originZOffsetCm + matDepthCm / 2);
    ctx.moveTo(p1.px, p1.py);
    ctx.lineTo(p2.px, p2.py);
  }
  const zMin = Math.floor(originZOffsetCm - matDepthCm / 2);
  const zMax = Math.ceil(originZOffsetCm + matDepthCm / 2);
  for (let z = zMin; z <= zMax; z++) {
    const p1 = worldToPx(-matWidthCm / 2, z);
    const p2 = worldToPx(matWidthCm / 2, z);
    ctx.moveTo(p1.px, p1.py);
    ctx.lineTo(p2.px, p2.py);
  }
  ctx.stroke();

  // 5 cm major grid lines
  ctx.strokeStyle = 'rgba(42, 52, 68, 0.25)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let x = -15; x <= 15; x += 5) {
    const p1 = worldToPx(x, originZOffsetCm - matDepthCm / 2);
    const p2 = worldToPx(x, originZOffsetCm + matDepthCm / 2);
    ctx.moveTo(p1.px, p1.py);
    ctx.lineTo(p2.px, p2.py);
  }
  for (let z = -20; z <= 10; z += 5) {
    const p1 = worldToPx(-matWidthCm / 2, z);
    const p2 = worldToPx(matWidthCm / 2, z);
    ctx.moveTo(p1.px, p1.py);
    ctx.lineTo(p2.px, p2.py);
  }
  ctx.stroke();

  // Outer perimeter hairline border
  ctx.strokeStyle = 'rgba(29, 94, 232, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  // Reachable BrachioGraph annulus centered at shoulder origin (0, 0)
  const origin = worldToPx(0, 0);
  const maxRCm = (config.innerArm + config.outerArm) / 10;
  const minRCm = Math.abs(config.innerArm - config.outerArm) / 10;

  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = 'rgba(29, 94, 232, 0.42)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(origin.px, origin.py, maxRCm * pxPerCm, Math.PI, Math.PI * 2);
  ctx.stroke();
  if (minRCm > 0.2) {
    ctx.beginPath();
    ctx.arc(origin.px, origin.py, minRCm * pxPerCm, Math.PI, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Angle ticks around the shoulder origin
  ctx.strokeStyle = 'rgba(65, 76, 92, 0.28)';
  ctx.fillStyle = 'rgba(55, 65, 81, 0.65)';
  ctx.font = '500 13px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  for (let deg = 0; deg <= 180; deg += 30) {
    const rad = (deg * Math.PI) / 180;
    const x1 = Math.cos(rad) * (maxRCm - 0.5);
    const z1 = -Math.sin(rad) * (maxRCm - 0.5);
    const x2 = Math.cos(rad) * (maxRCm + 0.35);
    const z2 = -Math.sin(rad) * (maxRCm + 0.35);
    const p1 = worldToPx(x1, z1);
    const p2 = worldToPx(x2, z2);
    ctx.beginPath();
    ctx.moveTo(p1.px, p1.py);
    ctx.lineTo(p2.px, p2.py);
    ctx.stroke();
  }

  // Subtle origin label
  const lbl = worldToPx(0, 4.3);
  ctx.fillStyle = 'rgba(42, 52, 68, 0.55)';
  ctx.font = '500 15px "IBM Plex Mono", monospace';
  ctx.fillText('ORIGINE (0, 0)', lbl.px, lbl.py);

  // Dimension ticks along bottom of mat
  ctx.fillStyle = 'rgba(55, 65, 81, 0.52)';
  ctx.font = '500 13px "IBM Plex Mono", monospace';
  for (let x = -10; x <= 10; x += 5) {
    const p = worldToPx(x, originZOffsetCm + matDepthCm / 2 - 1.15);
    ctx.fillText(`${x * 10}mm`, p.px, p.py);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generate a subtle Raspberry Pi Zero-style green PCB texture.
 */
export function createPcbTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1f6a45';
  ctx.fillRect(0, 0, 256, 128);

  // Copper traces under solder mask
  ctx.strokeStyle = '#2d8a5c';
  ctx.lineWidth = 2;
  for (let i = 0; i < 18; i++) {
    const x = 18 + i * 12;
    ctx.beginPath();
    ctx.moveTo(x, 14);
    ctx.lineTo(x, 40 + (i % 4) * 8);
    ctx.lineTo(x + 14, 54 + (i % 4) * 8);
    ctx.lineTo(x + 14, 110);
    ctx.stroke();
  }

  // Gold solder pads along GPIO edge
  ctx.fillStyle = '#d4af37';
  for (let col = 0; col < 16; col++) {
    const x = 26 + col * 13;
    ctx.beginPath();
    ctx.arc(x, 16, 3.2, 0, Math.PI * 2);
    ctx.arc(x, 28, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Corner mounting holes
  ctx.fillStyle = '#133c27';
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 3;
  [
    [12, 12],
    [244, 12],
    [12, 116],
    [244, 116],
  ].forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  // White silkscreen accent label
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('CTRL PCB', 168, 108);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
