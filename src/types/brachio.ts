export type TraceMode = 'contours' | 'hatch' | 'mixed';

export type ElbowSide = 'right' | 'left';

export type PenCommandMode = 'servo' | 'z_axis';

export type GcodeCoordMode = 'cartesian' | 'polar_servo';

export type InkColor = '#181b20' | '#1d5ee8' | '#b91c1c' | '#0f766e';

export type AppTab = 'sim3d' | 'path2d' | 'gcode' | 'guide';

export type CameraPreset = 'perspective' | 'top' | 'side' | 'arm';

export interface Point2D {
  x: number;
  y: number;
}

export type Stroke = Point2D[];

export interface MachineConfig {
  /** Inner arm length (shoulder to elbow) in mm */
  innerArm: number;
  /** Outer arm length (elbow to pen tip) in mm */
  outerArm: number;
  /** Paper drawing bounds in plotter space [xmin, ymin, xmax, ymax] in mm */
  bounds: [number, number, number, number];
  /** Margin inside paper bounds in mm */
  margin: number;
  /** Which IK elbow branch to prefer */
  elbowSide: ElbowSide;
  /** Max straight-line step length when subdividing for accurate servo interpolation (mm) */
  segmentStep: number;
}

export interface VectorizeOptions {
  mode: TraceMode;
  /** Maximum raster dimension in pixels for image sampling (100–600) */
  sampleResolution: number;
  /** Edge detection sensitivity / threshold (10–95) */
  threshold: number;
  /** Ramer-Douglas-Peucker simplification tolerance in px (0.3–3.0) */
  simplify: number;
  /** Minimum stroke length in px to keep */
  minStrokeLength: number;
  /** Hatch line spacing in px (3–12) */
  hatchSpacing: number;
  /** Hatch brightness cutoff (0–255) */
  hatchThreshold: number;
  /** Contrast boost (-0.5 to 1.0) */
  contrast: number;
  /** Invert image brightness */
  invert: boolean;
  /** Enable cross-hatching in very dark zones */
  crossHatch: boolean;
  /** Optimize stroke order to minimize pen-up travel */
  optimizeOrder: boolean;
}

export interface GcodeOptions {
  coordMode: GcodeCoordMode;
  penMode: PenCommandMode;
  drawFeedrate: number;
  travelFeedrate: number;
  servoUpValue: number;
  servoDownValue: number;
  zUp: number;
  zDown: number;
  dwellMs: number;
  includeHeaderComments: boolean;
}

export interface MotionSegment {
  from: Point2D;
  to: Point2D;
  penDown: boolean;
  length: number;
  /** Cumulative timeline distance (weighted so travel moves animate slightly faster) */
  cumStart: number;
  cumEnd: number;
  /** Line index in generated G-code (1-based) */
  gcodeLine?: number;
  /** Stroke index for drawing moves */
  strokeIndex?: number;
}

export interface IKResult {
  /** Shoulder angle in radians */
  theta1: number;
  /** Relative elbow angle in radians */
  theta2: number;
  /** Shoulder angle in degrees */
  deg1: number;
  /** Relative elbow angle in degrees */
  deg2: number;
  /** Elbow coordinates in mm */
  elbow: Point2D;
  /** Actual reachable tip coordinates in mm (clamped if target outside annulus) */
  tip: Point2D;
  /** True if target was inside reachable annulus without clamping */
  reachable: boolean;
}

export interface ToolpathStats {
  strokeCount: number;
  pointCount: number;
  drawLengthMm: number;
  travelLengthMm: number;
  naiveTravelLengthMm: number;
  estimatedSeconds: number;
  clippedPoints: number;
}

export interface ToolpathData {
  strokes: Stroke[];
  segments: MotionSegment[];
  totalTimeline: number;
  stats: ToolpathStats;
  /** Optional raw edge/raster preview dimensions */
  sourceWidth: number;
  sourceHeight: number;
}

export interface SampleArtwork {
  id: string;
  label: string;
  subtitle: string;
  defaultMode: TraceMode;
  generate: () => string;
}
