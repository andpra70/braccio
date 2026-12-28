import { IKResult, MachineConfig, Point2D, Stroke } from '../types/brachio';

export const DEFAULT_MACHINE_CONFIG: MachineConfig = {
  innerArm: 80,
  outerArm: 80,
  bounds: [-68, 36, 68, 134],
  margin: 6,
  elbowSide: 'right',
  segmentStep: 2.0,
};

/**
 * Clamp a point inside the BrachioGraph reachable annulus [|L1-L2|+eps, L1+L2-eps].
 */
export function clampToReachable(
  x: number,
  y: number,
  innerArm: number,
  outerArm: number,
): { point: Point2D; clamped: boolean } {
  const maxR = innerArm + outerArm - 0.5;
  const minR = Math.abs(innerArm - outerArm) + 1.0;
  const dist = Math.hypot(x, y);

  if (dist < 1e-6) {
    return { point: { x: 0, y: minR }, clamped: true };
  }
  if (dist > maxR) {
    const s = maxR / dist;
    return { point: { x: x * s, y: y * s }, clamped: true };
  }
  if (dist < minR) {
    const s = minR / dist;
    return { point: { x: x * s, y: y * s }, clamped: true };
  }
  return { point: { x, y }, clamped: false };
}

/**
 * Exact closed-form inverse kinematics for a 2-link planar BrachioGraph arm.
 */
export function solveInverseKinematics(
  targetX: number,
  targetY: number,
  config: Pick<MachineConfig, 'innerArm' | 'outerArm' | 'elbowSide'>,
): IKResult {
  const L1 = config.innerArm;
  const L2 = config.outerArm;

  const { point, clamped } = clampToReachable(targetX, targetY, L1, L2);
  const { x, y } = point;

  const distSq = x * x + y * y;
  let cosTheta2 = (distSq - L1 * L1 - L2 * L2) / (2 * L1 * L2);
  cosTheta2 = Math.max(-1, Math.min(1, cosTheta2));

  // 'right' elbow bend uses positive theta2 so elbow protrudes toward +X when reaching along +Y
  const theta2 =
    config.elbowSide === 'right' ? Math.acos(cosTheta2) : -Math.acos(cosTheta2);

  const k1 = L1 + L2 * Math.cos(theta2);
  const k2 = L2 * Math.sin(theta2);
  const theta1 = Math.atan2(y, x) - Math.atan2(k2, k1);

  const elbow: Point2D = {
    x: L1 * Math.cos(theta1),
    y: L1 * Math.sin(theta1),
  };

  const tip: Point2D = {
    x: elbow.x + L2 * Math.cos(theta1 + theta2),
    y: elbow.y + L2 * Math.sin(theta1 + theta2),
  };

  return {
    theta1,
    theta2,
    deg1: (theta1 * 180) / Math.PI,
    deg2: (theta2 * 180) / Math.PI,
    elbow,
    tip,
    reachable: !clamped,
  };
}

/**
 * Forward kinematics check: returns elbow and tip given shoulder and relative elbow angles (radians).
 */
export function solveForwardKinematics(
  theta1: number,
  theta2: number,
  innerArm: number,
  outerArm: number,
): { elbow: Point2D; tip: Point2D } {
  const elbow: Point2D = {
    x: innerArm * Math.cos(theta1),
    y: innerArm * Math.sin(theta1),
  };
  const tip: Point2D = {
    x: elbow.x + outerArm * Math.cos(theta1 + theta2),
    y: elbow.y + outerArm * Math.sin(theta1 + theta2),
  };
  return { elbow, tip };
}

/**
 * Subdivide straight line segments longer than `maxStep` mm so real BrachioGraph servos
 * trace straight lines instead of curved circular arcs.
 */
export function subdivideStroke(stroke: Stroke, maxStep: number): Stroke {
  if (stroke.length < 2 || maxStep <= 0) return stroke;
  const out: Stroke = [stroke[0]];

  for (let i = 1; i < stroke.length; i++) {
    const a = stroke[i - 1];
    const b = stroke[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > maxStep) {
      const steps = Math.ceil(d / maxStep);
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    out.push(b);
  }
  return out;
}

/**
 * Compute paper dimensions and drawable rectangle inside the bounds.
 */
export function getPaperMetrics(config: MachineConfig) {
  const [xmin, ymin, xmax, ymax] = config.bounds;
  const width = xmax - xmin;
  const height = ymax - ymin;
  const drawXmin = xmin + config.margin;
  const drawYmin = ymin + config.margin;
  const drawXmax = xmax - config.margin;
  const drawYmax = ymax - config.margin;
  return {
    xmin,
    ymin,
    xmax,
    ymax,
    width,
    height,
    centerX: (xmin + xmax) / 2,
    centerY: (ymin + ymax) / 2,
    drawXmin,
    drawYmin,
    drawXmax,
    drawYmax,
    drawWidth: Math.max(10, drawXmax - drawXmin),
    drawHeight: Math.max(10, drawYmax - drawYmin),
  };
}
