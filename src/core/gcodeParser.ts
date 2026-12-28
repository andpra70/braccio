import {
  MachineConfig,
  MotionSegment,
  Point2D,
  Stroke,
  ToolpathData,
} from '../types/brachio';
import {
  clampToReachable,
  getPaperMetrics,
  solveForwardKinematics,
  subdivideStroke,
} from './kinematics';

export interface GcodeImportOptions {
  /** Scale and center imported Cartesian strokes to fit inside the paper bounds */
  autoFitToPaper: boolean;
  /** Flip pen-up / pen-down detection if a file uses inverted M3/Z polarity */
  invertPen: boolean;
}

export const DEFAULT_GCODE_IMPORT_OPTIONS: GcodeImportOptions = {
  autoFitToPaper: true,
  invertPen: false,
};

export type DetectedGcodeDialect = 'cartesian_servo' | 'cartesian_z' | 'cartesian_g0g1' | 'polar_servo';

export interface ParsedGcodeMeta {
  dialect: DetectedGcodeDialect;
  dialectLabel: string;
  units: 'mm' | 'in';
  originalBounds: { xmin: number; ymin: number; xmax: number; ymax: number };
  originalWidthMm: number;
  originalHeightMm: number;
  commandCount: number;
  arcCount: number;
  wasAutoFitted: boolean;
  rawLineCount: number;
}

export interface ParsedGcodeResult {
  toolpath: ToolpathData;
  meta: ParsedGcodeMeta;
}

interface RawMove {
  x: number;
  y: number;
  z: number;
  isRapid: boolean;
  penDown: boolean;
  isArc: boolean;
}

const DIALECT_LABELS: Record<DetectedGcodeDialect, string> = {
  cartesian_servo: 'Cartesiano con servo (M3 S / M5)',
  cartesian_z: 'Cartesiano con asse Z',
  cartesian_g0g1: 'Cartesiano (G0 su / G1 giù)',
  polar_servo: 'Angoli servo BrachioGraph (A / B)',
};

/**
 * Strip ';' and '(...)' comments and parse uppercase letter-number word pairs from one G-code line.
 */
function tokenizeLine(rawLine: string): { words: Array<{ letter: string; value: number }>; gCodes: number[]; mCodes: number[] } {
  const noParen = rawLine.replace(/\([^)]*\)/g, '');
  const code = noParen.split(';')[0].trim().toUpperCase();
  const words: Array<{ letter: string; value: number }> = [];
  const gCodes: number[] = [];
  const mCodes: number[] = [];
  if (!code) return { words, gCodes, mCodes };

  const regex = /([A-Z])\s*(-?(?:\d+\.?\d*|\.\d+))/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(code)) !== null) {
    const letter = match[1];
    const value = parseFloat(match[2]);
    if (Number.isNaN(value)) continue;
    words.push({ letter, value });
    if (letter === 'G') gCodes.push(Math.round(value));
    if (letter === 'M') mCodes.push(Math.round(value));
  }
  return { words, gCodes, mCodes };
}

/**
 * Sample a G2 (CW) or G3 (CCW) circular arc from (x0,y0) to (x1,y1) with center offset (iOff, jOff).
 */
function interpolateArc(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  iOff: number,
  jOff: number,
  clockwise: boolean,
  stepMm: number,
): Point2D[] {
  const cx = x0 + iOff;
  const cy = y0 + jOff;
  const r = Math.hypot(x0 - cx, y0 - cy);
  if (r < 1e-4) return [{ x: x1, y: y1 }];

  const a0 = Math.atan2(y0 - cy, x0 - cx);
  let a1 = Math.atan2(y1 - cy, x1 - cx);

  let delta = a1 - a0;
  if (clockwise) {
    if (delta >= 0) delta -= Math.PI * 2;
    if (Math.abs(delta) < 1e-4 && Math.hypot(x1 - x0, y1 - y0) < 1e-3) {
      delta = -Math.PI * 2;
    }
  } else {
    if (delta <= 0) delta += Math.PI * 2;
    if (Math.abs(delta) < 1e-4 && Math.hypot(x1 - x0, y1 - y0) < 1e-3) {
      delta = Math.PI * 2;
    }
  }

  const arcLen = Math.abs(delta) * r;
  const steps = Math.max(4, Math.min(200, Math.ceil(arcLen / Math.max(0.8, stepMm))));
  const pts: Point2D[] = [];
  for (let s = 1; s <= steps; s++) {
    const a = a0 + (delta * s) / steps;
    pts.push({
      x: cx + r * Math.cos(a),
      y: cy + r * Math.sin(a),
    });
  }
  return pts;
}

/**
 * Parse a G-code string (GRBL, Marlin, Inkscape/CNC plotter, or BrachioGraph A/B servo format)
 * into a BrachioGraph-compatible ToolpathData object.
 */
export function parseGcodeToToolpath(
  gcodeText: string,
  machine: MachineConfig,
  importOptions: GcodeImportOptions,
): ParsedGcodeResult {
  const rawLines = gcodeText.split(/\r?\n/);

  // Pass 1: inspect file to detect dialect, units, S values, and Z values
  let hasAB = false;
  let hasXY = false;
  let hasServoM3 = false;
  let hasM5 = false;
  const sValues: number[] = [];
  const zValues: number[] = [];
  let unitScale = 1;
  let units: 'mm' | 'in' = 'mm';

  for (const line of rawLines) {
    const { words, gCodes, mCodes } = tokenizeLine(line);
    if (words.length === 0) continue;

    if (gCodes.includes(20)) {
      unitScale = 25.4;
      units = 'in';
    } else if (gCodes.includes(21)) {
      unitScale = 1;
      units = 'mm';
    }

    const letters = new Map<string, number>();
    for (const w of words) letters.set(w.letter, w.value);

    if (letters.has('A') || letters.has('B')) hasAB = true;
    if (letters.has('X') || letters.has('Y')) hasXY = true;
    if (letters.has('Z')) zValues.push(letters.get('Z')! * unitScale);
    if (mCodes.includes(3) || mCodes.includes(4)) {
      hasServoM3 = true;
      if (letters.has('S')) sValues.push(letters.get('S')!);
    }
    if (mCodes.includes(5)) hasM5 = true;
  }

  const isPolar = hasAB && !hasXY;
  let dialect: DetectedGcodeDialect = 'cartesian_g0g1';

  // Determine servo S threshold if M3 S is used
  const uniqueS = Array.from(new Set(sValues)).sort((a, b) => a - b);
  let servoThreshold = 50;
  let useServoMode = false;
  let useZMode = false;
  let zDrawCutoff = 0;

  if (hasServoM3 && uniqueS.length >= 2) {
    useServoMode = true;
    servoThreshold = (uniqueS[0] + uniqueS[uniqueS.length - 1]) / 2;
    dialect = isPolar ? 'polar_servo' : 'cartesian_servo';
  } else if (hasServoM3 && hasM5 && uniqueS.length >= 1) {
    useServoMode = true;
    servoThreshold = uniqueS[0] - 0.1;
    dialect = isPolar ? 'polar_servo' : 'cartesian_servo';
  } else {
    const uniqueZ = Array.from(new Set(zValues.map((v) => Math.round(v * 100) / 100))).sort(
      (a, b) => a - b,
    );
    if (uniqueZ.length >= 2) {
      useZMode = true;
      // Lowest Z is the drawing surface; anything meaningfully above it is pen-up
      zDrawCutoff = uniqueZ[0] + Math.min(0.4, (uniqueZ[1] - uniqueZ[0]) * 0.45);
      dialect = isPolar ? 'polar_servo' : 'cartesian_z';
    } else if (isPolar) {
      dialect = 'polar_servo';
    }
  }

  // Pass 2: execute modal G-code interpreter to build ordered raw moves
  let absolute = true;
  let motionMode = 0; // 0=G0, 1=G1, 2=G2, 3=G3
  let curX = 0;
  let curY = 0;
  let curZ = useZMode ? zDrawCutoff + 5 : 0;
  let curA = 90;
  let curB = 0;
  let servoDown = false;
  let arcCount = 0;
  let commandCount = 0;

  unitScale = 1;
  const moves: RawMove[] = [];

  for (const line of rawLines) {
    const { words, gCodes, mCodes } = tokenizeLine(line);
    if (words.length === 0) continue;

    if (gCodes.includes(20)) unitScale = 25.4;
    if (gCodes.includes(21)) unitScale = 1;
    if (gCodes.includes(90)) absolute = true;
    if (gCodes.includes(91)) absolute = false;

    for (const g of gCodes) {
      if (g === 0 || g === 1 || g === 2 || g === 3) {
        motionMode = g;
      }
    }

    const params = new Map<string, number>();
    for (const w of words) params.set(w.letter, w.value);

    // Update pen servo state from M3/M4/M5
    if (useServoMode) {
      if (mCodes.includes(5)) {
        servoDown = false;
      } else if (mCodes.includes(3) || mCodes.includes(4)) {
        if (params.has('S')) {
          servoDown = params.get('S')! >= servoThreshold;
        } else {
          servoDown = true;
        }
      }
    }

    // Update Z if present
    if (params.has('Z')) {
      const zVal = params.get('Z')! * unitScale;
      curZ = absolute ? zVal : curZ + zVal;
    }

    const hasMotionCoord = isPolar
      ? params.has('A') || params.has('B')
      : params.has('X') || params.has('Y');

    if (!hasMotionCoord) continue;
    commandCount++;

    // Determine pen state for this move
    let penDown: boolean;
    if (useServoMode) {
      penDown = servoDown;
    } else if (useZMode) {
      penDown = curZ <= zDrawCutoff;
    } else {
      penDown = motionMode !== 0;
    }
    if (importOptions.invertPen) {
      penDown = !penDown;
    }

    if (isPolar) {
      const nextA = params.has('A')
        ? absolute
          ? params.get('A')!
          : curA + params.get('A')!
        : curA;
      const nextB = params.has('B')
        ? absolute
          ? params.get('B')!
          : curB + params.get('B')!
        : curB;
      curA = nextA;
      curB = nextB;
      const fk = solveForwardKinematics(
        (curA * Math.PI) / 180,
        (curB * Math.PI) / 180,
        machine.innerArm,
        machine.outerArm,
      );
      moves.push({
        x: fk.tip.x,
        y: fk.tip.y,
        z: curZ,
        isRapid: motionMode === 0,
        penDown,
        isArc: false,
      });
    } else {
      const xRaw = params.has('X') ? params.get('X')! * unitScale : null;
      const yRaw = params.has('Y') ? params.get('Y')! * unitScale : null;
      const nextX = xRaw !== null ? (absolute ? xRaw : curX + xRaw) : curX;
      const nextY = yRaw !== null ? (absolute ? yRaw : curY + yRaw) : curY;

      if ((motionMode === 2 || motionMode === 3) && (params.has('I') || params.has('J'))) {
        arcCount++;
        const iOff = (params.get('I') ?? 0) * unitScale;
        const jOff = (params.get('J') ?? 0) * unitScale;
        const pts = interpolateArc(
          curX,
          curY,
          nextX,
          nextY,
          iOff,
          jOff,
          motionMode === 2,
          machine.segmentStep,
        );
        for (const p of pts) {
          moves.push({
            x: p.x,
            y: p.y,
            z: curZ,
            isRapid: false,
            penDown,
            isArc: true,
          });
        }
      } else {
        moves.push({
          x: nextX,
          y: nextY,
          z: curZ,
          isRapid: motionMode === 0,
          penDown,
          isArc: false,
        });
      }

      curX = nextX;
      curY = nextY;
    }
  }

  // Group consecutive pen-down moves into clean Strokes
  const rawStrokes: Stroke[] = [];
  let activeStroke: Stroke | null = null;
  let lastPt: Point2D = { x: 0, y: 0 };

  for (const m of moves) {
    const pt: Point2D = { x: m.x, y: m.y };
    if (m.penDown) {
      if (!activeStroke) {
        // Start stroke from previous position only if it was already near/just lowered,
        // otherwise start cleanly at this move's destination after traveling pen-up.
        activeStroke = [pt];
      } else {
        const last = activeStroke[activeStroke.length - 1];
        if (Math.hypot(pt.x - last.x, pt.y - last.y) > 0.01) {
          activeStroke.push(pt);
        }
      }
    } else {
      if (activeStroke && activeStroke.length >= 2) {
        rawStrokes.push(activeStroke);
      }
      activeStroke = null;
    }
    lastPt = pt;
  }
  if (activeStroke && activeStroke.length >= 2) {
    rawStrokes.push(activeStroke);
  }
  void lastPt;

  if (rawStrokes.length === 0) {
    throw new Error(
      'Nessun tratto di disegno trovato nel file G-code. Controlla che contenga comandi G0/G1 con coordinate X/Y o angoli A/B.',
    );
  }

  // Compute bounding box of imported drawing strokes
  let xmin = Infinity;
  let ymin = Infinity;
  let xmax = -Infinity;
  let ymax = -Infinity;
  for (const s of rawStrokes) {
    for (const p of s) {
      if (p.x < xmin) xmin = p.x;
      if (p.y < ymin) ymin = p.y;
      if (p.x > xmax) xmax = p.x;
      if (p.y > ymax) ymax = p.y;
    }
  }
  const origW = Math.max(0.01, xmax - xmin);
  const origH = Math.max(0.01, ymax - ymin);

  // Check if strokes already fit inside the BrachioGraph paper bounds
  const paper = getPaperMetrics(machine);
  const fitsNative =
    xmin >= paper.xmin &&
    xmax <= paper.xmax &&
    ymin >= paper.ymin &&
    ymax <= paper.ymax;

  const shouldAutoFit = !isPolar && importOptions.autoFitToPaper && !fitsNative;
  const scale = shouldAutoFit
    ? Math.min(paper.drawWidth / origW, paper.drawHeight / origH)
    : 1;
  const origCenterX = (xmin + xmax) / 2;
  const origCenterY = (ymin + ymax) / 2;

  let clippedPoints = 0;
  const mappedStrokes: Stroke[] = rawStrokes.map((stroke) => {
    const mapped = stroke.map((p) => {
      const wx = shouldAutoFit ? paper.centerX + (p.x - origCenterX) * scale : p.x;
      const wy = shouldAutoFit ? paper.centerY + (p.y - origCenterY) * scale : p.y;
      const { point, clamped } = clampToReachable(
        wx,
        wy,
        machine.innerArm,
        machine.outerArm,
      );
      if (clamped) clippedPoints++;
      return point;
    });
    return subdivideStroke(mapped, machine.segmentStep);
  });

  // Build sequential motion segments (preserving exact imported stroke order!)
  const home: Point2D = { x: 0, y: Math.max(20, paper.ymin) };
  const segments: MotionSegment[] = [];
  let cursor: Point2D = home;
  let timeline = 0;
  let drawLengthMm = 0;
  let travelLengthMm = 0;
  let pointCount = 0;
  const TRAVEL_SPEED_WEIGHT = 0.52;

  mappedStrokes.forEach((stroke, strokeIndex) => {
    if (stroke.length < 2) return;
    pointCount += stroke.length;

    const first = stroke[0];
    const tLen = Math.hypot(first.x - cursor.x, first.y - cursor.y);
    if (tLen > 0.05) {
      const dur = tLen * TRAVEL_SPEED_WEIGHT;
      segments.push({
        from: cursor,
        to: first,
        penDown: false,
        length: tLen,
        cumStart: timeline,
        cumEnd: timeline + dur,
        strokeIndex,
      });
      timeline += dur;
      travelLengthMm += tLen;
      cursor = first;
    }

    for (let i = 1; i < stroke.length; i++) {
      const next = stroke[i];
      const len = Math.hypot(next.x - cursor.x, next.y - cursor.y);
      if (len < 0.02) continue;
      segments.push({
        from: cursor,
        to: next,
        penDown: true,
        length: len,
        cumStart: timeline,
        cumEnd: timeline + len,
        strokeIndex,
      });
      timeline += len;
      drawLengthMm += len;
      cursor = next;
    }
  });

  // Return home at end
  const homeLen = Math.hypot(home.x - cursor.x, home.y - cursor.y);
  if (homeLen > 0.5) {
    const dur = homeLen * TRAVEL_SPEED_WEIGHT;
    segments.push({
      from: cursor,
      to: home,
      penDown: false,
      length: homeLen,
      cumStart: timeline,
      cumEnd: timeline + dur,
    });
    timeline += dur;
    travelLengthMm += homeLen;
  }

  const estimatedSeconds =
    drawLengthMm / 20 + travelLengthMm / 42 + mappedStrokes.length * 0.3;

  return {
    toolpath: {
      strokes: mappedStrokes,
      segments,
      totalTimeline: Math.max(0.001, timeline),
      stats: {
        strokeCount: mappedStrokes.length,
        pointCount,
        drawLengthMm,
        travelLengthMm,
        naiveTravelLengthMm: travelLengthMm,
        estimatedSeconds,
        clippedPoints,
      },
      sourceWidth: Math.round(origW),
      sourceHeight: Math.round(origH),
    },
    meta: {
      dialect,
      dialectLabel: DIALECT_LABELS[dialect],
      units,
      originalBounds: { xmin, ymin, xmax, ymax },
      originalWidthMm: origW,
      originalHeightMm: origH,
      commandCount,
      arcCount,
      wasAutoFitted: shouldAutoFit,
      rawLineCount: rawLines.length,
    },
  };
}
