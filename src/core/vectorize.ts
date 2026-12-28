import {
  MachineConfig,
  MotionSegment,
  Point2D,
  Stroke,
  ToolpathData,
  VectorizeOptions,
} from '../types/brachio';
import { clampToReachable, getPaperMetrics, subdivideStroke } from './kinematics';

export const DEFAULT_VECTORIZE_OPTIONS: VectorizeOptions = {
  mode: 'mixed',
  sampleResolution: 300,
  threshold: 42,
  simplify: 1.1,
  minStrokeLength: 6,
  hatchSpacing: 5,
  hatchThreshold: 145,
  contrast: 0.15,
  invert: false,
  crossHatch: true,
  optimizeOrder: true,
};

/**
 * Load an image URL / data URL into an HTMLImageElement.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Impossibile caricare l\'immagine selezionata.'));
    img.src = src;
  });
}

/**
 * Convert an HTMLImageElement to a blurred grayscale buffer with contrast adjustment.
 */
function imageToGrayscale(
  img: HTMLImageElement,
  sampleResolution: number,
  contrast: number,
  invert: boolean,
): { gray: Float32Array; width: number; height: number } {
  const srcW = img.naturalWidth || img.width || 300;
  const srcH = img.naturalHeight || img.height || 300;
  const maxDim = Math.max(80, Math.min(640, Math.round(sampleResolution)));
  const scale = maxDim / Math.max(srcW, srcH);
  const width = Math.max(24, Math.round(srcW * scale));
  const height = Math.max(24, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { gray: new Float32Array(width * height).fill(255), width, height };
  }

  // Paint white backdrop first so transparent PNG/SVGs trace cleanly
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const imgData = ctx.getImageData(0, 0, width, height).data;
  const raw = new Float32Array(width * height);
  const cFactor = contrast >= 0 ? 1 + contrast * 2.2 : 1 + contrast * 0.7;

  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    let lum = 0.299 * imgData[p] + 0.587 * imgData[p + 1] + 0.114 * imgData[p + 2];
    lum = (lum - 128) * cFactor + 128;
    if (invert) lum = 255 - lum;
    raw[i] = Math.max(0, Math.min(255, lum));
  }

  // Gentle 3x3 Gaussian blur to reduce pixel noise before edge detection
  const gray = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let wSum = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const ny = Math.min(height - 1, Math.max(0, y + ky));
        for (let kx = -1; kx <= 1; kx++) {
          const nx = Math.min(width - 1, Math.max(0, x + kx));
          const w = kx === 0 && ky === 0 ? 4 : kx === 0 || ky === 0 ? 2 : 1;
          sum += raw[ny * width + nx] * w;
          wSum += w;
        }
      }
      gray[y * width + x] = sum / wSum;
    }
  }

  return { gray, width, height };
}

/**
 * Sobel edge detection + non-maximum suppression + hysteresis threshold.
 */
function detectEdges(
  gray: Float32Array,
  width: number,
  height: number,
  thresholdPct: number,
): Uint8Array {
  const mag = new Float32Array(width * height);
  const dir = new Float32Array(width * height);
  let maxMag = 0;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx =
        -gray[i - width - 1] +
        gray[i - width + 1] -
        2 * gray[i - 1] +
        2 * gray[i + 1] -
        gray[i + width - 1] +
        gray[i + width + 1];
      const gy =
        -gray[i - width - 1] -
        2 * gray[i - width] -
        gray[i - width + 1] +
        gray[i + width - 1] +
        2 * gray[i + width] +
        gray[i + width + 1];
      const m = Math.hypot(gx, gy);
      mag[i] = m;
      if (m > maxMag) maxMag = m;
      dir[i] = Math.atan2(gy, gx);
    }
  }

  // Non-maximum suppression for crisp 1px edges
  const nms = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const m = mag[i];
      if (m < 8) continue;

      let angle = (dir[i] * 180) / Math.PI;
      if (angle < 0) angle += 180;

      let a = 0;
      let b = 0;
      if (angle < 22.5 || angle >= 157.5) {
        a = mag[i - 1];
        b = mag[i + 1];
      } else if (angle < 67.5) {
        a = mag[i - width + 1];
        b = mag[i + width - 1];
      } else if (angle < 112.5) {
        a = mag[i - width];
        b = mag[i + width];
      } else {
        a = mag[i - width - 1];
        b = mag[i + width + 1];
      }
      if (m >= a && m >= b) {
        nms[i] = m;
      }
    }
  }

  // Scale threshold intuitively: higher slider = fewer / stronger edges
  const normBase = Math.max(80, Math.min(280, maxMag * 0.65));
  const high = (thresholdPct / 100) * normBase;
  const low = high * 0.48;

  const edges = new Uint8Array(width * height);
  const stack: number[] = [];

  for (let i = 0; i < width * height; i++) {
    if (nms[i] >= high) {
      edges[i] = 2;
      stack.push(i);
    } else if (nms[i] >= low) {
      edges[i] = 1;
    }
  }

  // Hysteresis connectivity
  while (stack.length > 0) {
    const idx = stack.pop()!;
    const cx = idx % width;
    const cy = Math.floor(idx / width);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx <= 0 || nx >= width - 1 || ny <= 0 || ny >= height - 1) continue;
        const nIdx = ny * width + nx;
        if (edges[nIdx] === 1) {
          edges[nIdx] = 2;
          stack.push(nIdx);
        }
      }
    }
  }

  for (let i = 0; i < width * height; i++) {
    edges[i] = edges[i] === 2 ? 1 : 0;
  }

  return edges;
}

const NEIGHBORS_8: Array<[number, number]> = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

/**
 * Trace 8-connected binary edge pixels into smooth polylines.
 */
function traceEdgeContours(
  edges: Uint8Array,
  width: number,
  height: number,
  minLength: number,
): Stroke[] {
  const visited = new Uint8Array(width * height);
  const strokes: Stroke[] = [];

  const traceFrom = (startX: number, startY: number): Stroke => {
    const pts: Stroke = [{ x: startX, y: startY }];
    visited[startY * width + startX] = 1;

    let cx = startX;
    let cy = startY;
    let prevDx = 0;
    let prevDy = 0;

    while (true) {
      let bestX = -1;
      let bestY = -1;
      let bestScore = -999;

      for (let k = 0; k < NEIGHBORS_8.length; k++) {
        const [dx, dy] = NEIGHBORS_8[k];
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (edges[nIdx] === 0 || visited[nIdx] === 1) continue;

        // Prefer continuing smoothly in the current direction
        const dirScore = prevDx === 0 && prevDy === 0 ? 0 : dx * prevDx + dy * prevDy;
        const orthoBonus = dx === 0 || dy === 0 ? 0.15 : 0;
        const score = dirScore + orthoBonus;
        if (score > bestScore) {
          bestScore = score;
          bestX = nx;
          bestY = ny;
        }
      }

      if (bestX === -1) break;
      prevDx = bestX - cx;
      prevDy = bestY - cy;
      cx = bestX;
      cy = bestY;
      visited[cy * width + cx] = 1;
      pts.push({ x: cx, y: cy });
    }
    return pts;
  };

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (edges[i] === 1 && visited[i] === 0) {
        const stroke = traceFrom(x, y);
        if (stroke.length >= minLength) {
          strokes.push(stroke);
        }
      }
    }
  }

  return strokes;
}

/**
 * Perpendicular distance from point p to segment (a, b).
 */
function perpDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Iterative Ramer-Douglas-Peucker polyline simplification.
 */
function simplifyRDP(points: Stroke, tolerance: number): Stroke {
  if (points.length <= 2 || tolerance <= 0) return points;

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxD = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpDist(points[i], points[start], points[end]);
      if (d > maxD) {
        maxD = d;
        maxIdx = i;
      }
    }
    if (maxD > tolerance && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: Stroke = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i] === 1) out.push(points[i]);
  }
  return out;
}

/**
 * Generate diagonal hatch line strokes based on local darkness values.
 */
function generateHatchStrokes(
  gray: Float32Array,
  width: number,
  height: number,
  spacing: number,
  cutoff: number,
  angleDeg: number,
  minLenPx: number,
): Stroke[] {
  const strokes: Stroke[] = [];
  const step = Math.max(2, spacing);
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const diag = Math.hypot(width, height);
  const cx = width / 2;
  const cy = height / 2;

  let flip = false;
  for (let offset = -diag / 2; offset <= diag / 2; offset += step) {
    let current: Stroke | null = null;
    for (let s = -diag / 2; s <= diag / 2; s += 1.5) {
      const px = cx + s * cos - offset * sin;
      const py = cy + s * sin + offset * cos;
      if (px < 0 || px >= width - 1 || py < 0 || py >= height - 1) {
        if (current && current.length >= minLenPx) strokes.push(current);
        current = null;
        continue;
      }
      const lum = gray[Math.round(py) * width + Math.round(px)];
      if (lum < cutoff) {
        if (!current) current = [];
        current.push({ x: px, y: py });
      } else {
        if (current && current.length >= minLenPx) strokes.push(current);
        current = null;
      }
    }
    if (current && current.length >= minLenPx) {
      // Keep only start and end points for crisp straight hatch segments
      const simplified: Stroke = [current[0], current[current.length - 1]];
      if (flip) simplified.reverse();
      strokes.push(simplified);
    }
    flip = !flip;
  }

  return strokes;
}

/**
 * Measure total pen-up travel distance for a stroke list.
 */
function measureTravel(strokes: Stroke[], origin: Point2D): number {
  let dist = 0;
  let cur = origin;
  for (const s of strokes) {
    if (s.length === 0) continue;
    dist += Math.hypot(s[0].x - cur.x, s[0].y - cur.y);
    cur = s[s.length - 1];
  }
  return dist;
}

/**
 * Greedy nearest-neighbor optimization allowing stroke reversal to minimize pen-up travel.
 */
function optimizeStrokeOrder(strokes: Stroke[], origin: Point2D): Stroke[] {
  if (strokes.length <= 2) return strokes;
  const remaining = strokes.map((s) => s.slice());
  const ordered: Stroke[] = [];
  let cur = origin;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    let bestReverse = false;

    for (let i = 0; i < remaining.length; i++) {
      const s = remaining[i];
      const dStart = Math.hypot(s[0].x - cur.x, s[0].y - cur.y);
      if (dStart < bestDist) {
        bestDist = dStart;
        bestIdx = i;
        bestReverse = false;
      }
      const dEnd = Math.hypot(s[s.length - 1].x - cur.x, s[s.length - 1].y - cur.y);
      if (dEnd < bestDist) {
        bestDist = dEnd;
        bestIdx = i;
        bestReverse = true;
      }
    }

    const chosen = remaining.splice(bestIdx, 1)[0];
    if (bestReverse) chosen.reverse();
    ordered.push(chosen);
    cur = chosen[chosen.length - 1];
  }

  return ordered;
}

/**
 * Run full image-to-BrachioGraph pipeline and return normalized plotter-space toolpath data.
 */
export async function generateToolpathFromImage(
  imageSrc: string,
  options: VectorizeOptions,
  machineConfig: MachineConfig,
): Promise<ToolpathData> {
  const img = await loadImageElement(imageSrc);
  const { gray, width, height } = imageToGrayscale(
    img,
    options.sampleResolution,
    options.contrast,
    options.invert,
  );

  // Scale minimum contour length gently with resolution so coarse/fine sampling stay balanced
  const resFactor = options.sampleResolution / 300;
  const scaledMinLen = Math.max(3, Math.round(options.minStrokeLength * resFactor));

  const rawStrokes: Stroke[] = [];

  if (options.mode === 'contours' || options.mode === 'mixed') {
    const edges = detectEdges(gray, width, height, options.threshold);
    const contours = traceEdgeContours(edges, width, height, scaledMinLen);
    for (const c of contours) {
      const simp = simplifyRDP(c, options.simplify);
      if (simp.length >= 2) rawStrokes.push(simp);
    }
  }

  if (options.mode === 'hatch' || options.mode === 'mixed') {
    const baseSpacing = options.mode === 'mixed' ? options.hatchSpacing + 1.5 : options.hatchSpacing;
    const spacing = Math.max(2.5, baseSpacing * Math.max(0.75, resFactor));
    const cutoff =
      options.mode === 'mixed' ? Math.max(45, options.hatchThreshold - 35) : options.hatchThreshold;

    const primary = generateHatchStrokes(gray, width, height, spacing, cutoff, 45, 3);
    rawStrokes.push(...primary);

    if (options.crossHatch) {
      const darkCutoff = Math.max(30, cutoff * 0.58);
      const secondary = generateHatchStrokes(
        gray,
        width,
        height,
        spacing * 1.15,
        darkCutoff,
        -45,
        3,
      );
      rawStrokes.push(...secondary);
    }
  }

  // Fit pixel strokes nicely inside the BrachioGraph drawable paper rectangle
  const paper = getPaperMetrics(machineConfig);
  const scale = Math.min(paper.drawWidth / width, paper.drawHeight / height);
  const drawW = width * scale;
  const drawH = height * scale;
  const offsetX = paper.centerX - drawW / 2;
  const offsetY = paper.centerY - drawH / 2;

  let clippedPoints = 0;

  let mappedStrokes: Stroke[] = rawStrokes.map((stroke) => {
    const mapped: Stroke = stroke.map((p) => {
      // Flip Y so top of image maps to +Y (top of paper away from shoulder)
      const wx = offsetX + p.x * scale;
      const wy = offsetY + (height - p.y) * scale;
      const { point, clamped } = clampToReachable(
        wx,
        wy,
        machineConfig.innerArm,
        machineConfig.outerArm,
      );
      if (clamped) clippedPoints++;
      return point;
    });
    return mapped;
  });

  const home: Point2D = { x: 0, y: Math.max(20, paper.ymin) };
  const naiveTravelLengthMm = measureTravel(mappedStrokes, home);

  if (options.optimizeOrder) {
    mappedStrokes = optimizeStrokeOrder(mappedStrokes, home);
  }

  const finalStrokes: Stroke[] = mappedStrokes.map((s) =>
    subdivideStroke(s, machineConfig.segmentStep),
  );

  // Build sequential motion segments with weighted timeline for smooth simulation playback
  const segments: MotionSegment[] = [];
  let cursor: Point2D = home;
  let timeline = 0;
  let drawLengthMm = 0;
  let travelLengthMm = 0;
  let pointCount = 0;
  const TRAVEL_SPEED_WEIGHT = 0.52;

  finalStrokes.forEach((stroke, strokeIndex) => {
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

  // Return to home at end
  const homeLen = Math.hypot(home.x - cursor.x, home.y - cursor.y);
  if (homeLen > 0.5 && finalStrokes.length > 0) {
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

  // Rough physical plotting time estimate (mm/s + pen lift dwell)
  const estimatedSeconds =
    drawLengthMm / 20 + travelLengthMm / 42 + finalStrokes.length * 0.3;

  return {
    strokes: finalStrokes,
    segments,
    totalTimeline: Math.max(0.001, timeline),
    stats: {
      strokeCount: finalStrokes.length,
      pointCount,
      drawLengthMm,
      travelLengthMm,
      naiveTravelLengthMm,
      estimatedSeconds,
      clippedPoints,
    },
    sourceWidth: width,
    sourceHeight: height,
  };
}
