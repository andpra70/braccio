import { MotionSegment, Point2D, ToolpathData } from '../types/brachio';

export interface PlaybackSample {
  position: Point2D;
  penDown: boolean;
  segmentIndex: number;
  segmentT: number;
  progress: number;
}

/**
 * Binary search the exact plotter position and pen state at a given timeline value.
 */
export function sampleToolpath(
  toolpath: ToolpathData,
  timeline: number,
  home: Point2D,
): PlaybackSample {
  const segs = toolpath.segments;
  if (segs.length === 0) {
    return {
      position: home,
      penDown: false,
      segmentIndex: -1,
      segmentT: 0,
      progress: 0,
    };
  }

  const total = toolpath.totalTimeline;
  const t = Math.max(0, Math.min(total, timeline));

  if (t <= 0) {
    return {
      position: segs[0].from,
      penDown: false,
      segmentIndex: 0,
      segmentT: 0,
      progress: 0,
    };
  }

  if (t >= total) {
    const last = segs[segs.length - 1];
    return {
      position: last.to,
      penDown: false,
      segmentIndex: segs.length - 1,
      segmentT: 1,
      progress: 1,
    };
  }

  let lo = 0;
  let hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (segs[mid].cumEnd < t) lo = mid + 1;
    else hi = mid;
  }

  const seg: MotionSegment = segs[lo];
  const span = Math.max(1e-6, seg.cumEnd - seg.cumStart);
  const segT = Math.max(0, Math.min(1, (t - seg.cumStart) / span));

  return {
    position: {
      x: seg.from.x + (seg.to.x - seg.from.x) * segT,
      y: seg.from.y + (seg.to.y - seg.from.y) * segT,
    },
    penDown: seg.penDown,
    segmentIndex: lo,
    segmentT: segT,
    progress: t / total,
  };
}
