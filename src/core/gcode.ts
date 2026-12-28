import { GcodeOptions, MachineConfig, ToolpathData } from '../types/brachio';
import { solveInverseKinematics } from './kinematics';

export const DEFAULT_GCODE_OPTIONS: GcodeOptions = {
  coordMode: 'cartesian',
  penMode: 'servo',
  drawFeedrate: 1200,
  travelFeedrate: 2400,
  servoUpValue: 30,
  servoDownValue: 90,
  zUp: 5,
  zDown: 0,
  dwellMs: 120,
  includeHeaderComments: true,
};

export interface GeneratedGcode {
  text: string;
  lines: string[];
  lineCount: number;
  /** Mapping from motion segment index -> 1-based G-code line number */
  segmentToLine: number[];
}

const f2 = (n: number) => n.toFixed(2);

/**
 * Generate real exportable G-code from a BrachioGraph toolpath.
 * Supports Cartesian X/Y (GRBL / Marlin / CNC plotters) and Polar Servo Theta1/Theta2 mode.
 */
export function buildGcode(
  toolpath: ToolpathData,
  machine: MachineConfig,
  opts: GcodeOptions,
): GeneratedGcode {
  const lines: string[] = [];
  const segmentToLine: number[] = [];

  if (opts.includeHeaderComments) {
    lines.push('; BrachioGraph Studio — Percorso esportato');
    lines.push(
      `; Bracci: L1=${machine.innerArm}mm L2=${machine.outerArm}mm | Gomito=${machine.elbowSide === 'right' ? 'destro' : 'sinistro'}`,
    );
    lines.push(
      `; Area foglio: X[${machine.bounds[0]}..${machine.bounds[2]}] Y[${machine.bounds[1]}..${machine.bounds[3]}] mm`,
    );
    lines.push(
      `; Tratti: ${toolpath.stats.strokeCount} | Lunghezza tratto: ${toolpath.stats.drawLengthMm.toFixed(1)} mm`,
    );
    lines.push(
      `; Modalita: ${opts.coordMode === 'cartesian' ? 'Cartesiano (mm)' : 'Angoli Servo (gradi theta1/theta2)'}`,
    );
    lines.push('');
  }

  lines.push('G21 ; unita in millimetri');
  lines.push('G90 ; coordinate assolute');

  const penUpCmd = () =>
    opts.penMode === 'servo'
      ? `M3 S${opts.servoUpValue} ; penna su`
      : `G0 Z${f2(opts.zUp)} ; penna su`;

  const penDownCmd = () =>
    opts.penMode === 'servo'
      ? `M3 S${opts.servoDownValue} ; penna giu`
      : `G1 Z${f2(opts.zDown)} F${Math.max(100, Math.round(opts.drawFeedrate * 0.5))} ; penna giu`;

  const formatTarget = (x: number, y: number) => {
    if (opts.coordMode === 'cartesian') {
      return `X${f2(x)} Y${f2(y)}`;
    }
    const ik = solveInverseKinematics(x, y, machine);
    // Map to standard BrachioGraph servo coordinates A (shoulder) / B (elbow) in degrees
    return `A${f2(ik.deg1)} B${f2(ik.deg2)}`;
  };

  lines.push(penUpCmd());
  if (opts.dwellMs > 0) lines.push(`G4 P${Math.round(opts.dwellMs)}`);

  let penCurrentlyDown = false;

  for (let i = 0; i < toolpath.segments.length; i++) {
    const seg = toolpath.segments[i];

    if (seg.penDown && !penCurrentlyDown) {
      lines.push(penDownCmd());
      if (opts.dwellMs > 0) lines.push(`G4 P${Math.round(opts.dwellMs)}`);
      penCurrentlyDown = true;
    } else if (!seg.penDown && penCurrentlyDown) {
      lines.push(penUpCmd());
      if (opts.dwellMs > 0) lines.push(`G4 P${Math.round(opts.dwellMs)}`);
      penCurrentlyDown = false;
    }

    const cmd = seg.penDown
      ? `G1 ${formatTarget(seg.to.x, seg.to.y)} F${Math.round(opts.drawFeedrate)}`
      : `G0 ${formatTarget(seg.to.x, seg.to.y)} F${Math.round(opts.travelFeedrate)}`;

    lines.push(cmd);
    segmentToLine.push(lines.length); // 1-based line number
  }

  if (penCurrentlyDown) {
    lines.push(penUpCmd());
  }
  lines.push('M5 ; disattiva penna');
  lines.push('M2 ; fine programma');

  return {
    text: lines.join('\n'),
    lines,
    lineCount: lines.length,
    segmentToLine,
  };
}

/**
 * Generate a clean millimeter-accurate SVG string from the toolpath.
 */
export function buildSvgExport(toolpath: ToolpathData, machine: MachineConfig): string {
  const [xmin, ymin, xmax, ymax] = machine.bounds;
  const w = xmax - xmin;
  const h = ymax - ymin;

  const paths = toolpath.strokes
    .filter((s) => s.length >= 2)
    .map((stroke) => {
      const d = stroke
        .map((p, idx) => {
          const sx = (p.x - xmin).toFixed(2);
          const sy = (ymax - p.y).toFixed(2);
          return `${idx === 0 ? 'M' : 'L'}${sx},${sy}`;
        })
        .join(' ');
      return `  <path d="${d}" />`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="#ffffff" />
  <g fill="none" stroke="#181b20" stroke-width="0.35" stroke-linecap="round" stroke-linejoin="round">
${paths}
  </g>
</svg>`;
}

/**
 * Generate BrachioGraph-style JSON containing XY strokes and servo angle pairs.
 */
export function buildJsonExport(toolpath: ToolpathData, machine: MachineConfig): string {
  const payload = {
    generator: 'BrachioGraph Studio',
    machine: {
      inner_arm_mm: machine.innerArm,
      outer_arm_mm: machine.outerArm,
      bounds_mm: machine.bounds,
      elbow_side: machine.elbowSide,
    },
    stats: toolpath.stats,
    lines: toolpath.strokes.map((stroke) =>
      stroke.map((p) => {
        const ik = solveInverseKinematics(p.x, p.y, machine);
        return {
          x: Number(p.x.toFixed(2)),
          y: Number(p.y.toFixed(2)),
          theta1_deg: Number(ik.deg1.toFixed(2)),
          theta2_deg: Number(ik.deg2.toFixed(2)),
        };
      }),
    ),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Trigger a safe browser file download.
 */
export function downloadTextFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
