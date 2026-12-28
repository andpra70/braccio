import { useEffect, useRef } from 'react';
import { Upload } from 'lucide-react';
import {
  InkColor,
  MachineConfig,
  ToolpathData,
  TraceMode,
  VectorizeOptions,
} from '../types/brachio';
import { solveInverseKinematics } from '../core/kinematics';
import { sampleToolpath } from '../core/playback';

import { GcodeImportOptions, ParsedGcodeMeta } from '../core/gcodeParser';

interface Path2DViewProps {
  sourceKind: 'image' | 'gcode';
  imageSrc: string;
  imageName: string;
  toolpath: ToolpathData;
  machine: MachineConfig;
  vectorOptions: VectorizeOptions;
  onVectorOptionsChange: (next: VectorizeOptions) => void;
  gcodeMeta: ParsedGcodeMeta | null;
  gcodeImportOptions: GcodeImportOptions;
  onGcodeImportOptionsChange: (next: GcodeImportOptions) => void;
  onMachineChange: (next: MachineConfig) => void;
  onUploadClick: () => void;
  inkColor: InkColor;
  showTravelLines: boolean;
  timeline: number;
  isProcessing: boolean;
}

export function Path2DView({
  sourceKind,
  imageSrc,
  imageName,
  toolpath,
  machine,
  vectorOptions,
  onVectorOptionsChange,
  gcodeMeta,
  gcodeImportOptions,
  onGcodeImportOptionsChange,
  onMachineChange,
  onUploadClick,
  inkColor,
  showTravelLines,
  timeline,
  isProcessing,
}: Path2DViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.round(rect.width));
    const h = Math.max(260, Math.round(rect.height));

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle drafting grid backdrop
    ctx.fillStyle = '#F5F6F8';
    ctx.fillRect(0, 0, w, h);

    // Fit full workspace (origin + reachable arc + paper bounds) neatly
    const maxR = machine.innerArm + machine.outerArm;
    const viewXmin = Math.min(-maxR * 0.68, machine.bounds[0] - 24);
    const viewXmax = Math.max(maxR * 0.68, machine.bounds[2] + 24);
    const viewYmin = -22;
    const viewYmax = Math.max(machine.bounds[3] + 18, maxR * 0.94);

    const scale = Math.min(
      (w - 40) / (viewXmax - viewXmin),
      (h - 40) / (viewYmax - viewYmin),
    );
    const cx = w / 2 - ((viewXmin + viewXmax) / 2) * scale;
    const cy = h / 2 + ((viewYmin + viewYmax) / 2) * scale;

    const toPx = (x: number, y: number) => ({
      x: cx + x * scale,
      y: cy - y * scale,
    });

    // 20 mm metric grid
    ctx.strokeStyle = 'rgba(90, 98, 112, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = -160; gx <= 160; gx += 20) {
      const a = toPx(gx, -40);
      const b = toPx(gx, 180);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    for (let gy = -40; gy <= 180; gy += 20) {
      const a = toPx(-160, gy);
      const b = toPx(160, gy);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    // Reachable annulus
    const orig = toPx(0, 0);
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(29, 94, 232, 0.32)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(orig.x, orig.y, maxR * scale, Math.PI, Math.PI * 2);
    ctx.stroke();
    const minR = Math.abs(machine.innerArm - machine.outerArm);
    if (minR > 1) {
      ctx.beginPath();
      ctx.arc(orig.x, orig.y, minR * scale, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Paper sheet rectangle
    const pTL = toPx(machine.bounds[0], machine.bounds[3]);
    const pBR = toPx(machine.bounds[2], machine.bounds[1]);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#CBD2DC';
    ctx.lineWidth = 1.2;
    ctx.fillRect(pTL.x, pTL.y, pBR.x - pTL.x, pBR.y - pTL.y);
    ctx.strokeRect(pTL.x, pTL.y, pBR.x - pTL.x, pBR.y - pTL.y);

    // Drawable margin guide
    const dTL = toPx(machine.bounds[0] + machine.margin, machine.bounds[3] - machine.margin);
    const dBR = toPx(machine.bounds[2] - machine.margin, machine.bounds[1] + machine.margin);
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = 'rgba(29, 94, 232, 0.25)';
    ctx.strokeRect(dTL.x, dTL.y, dBR.x - dTL.x, dBR.y - dTL.y);
    ctx.restore();

    // Ghost remaining strokes
    ctx.strokeStyle = 'rgba(90, 98, 112, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const s of toolpath.strokes) {
      if (s.length < 2) continue;
      const p0 = toPx(s[0].x, s[0].y);
      ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < s.length; i++) {
        const pi = toPx(s[i].x, s[i].y);
        ctx.lineTo(pi.x, pi.y);
      }
    }
    ctx.stroke();

    // Pen-up travel moves (amber dashed)
    if (showTravelLines) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(200, 109, 20, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const seg of toolpath.segments) {
        if (!seg.penDown) {
          const a = toPx(seg.from.x, seg.from.y);
          const b = toPx(seg.to.x, seg.to.y);
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Drawn ink strokes up to current timeline
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 1.65;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const seg of toolpath.segments) {
      if (seg.cumStart > timeline) break;
      if (!seg.penDown) continue;
      const span = Math.max(1e-6, seg.cumEnd - seg.cumStart);
      const frac = Math.max(0, Math.min(1, (timeline - seg.cumStart) / span));
      const tx = seg.from.x + (seg.to.x - seg.from.x) * frac;
      const ty = seg.from.y + (seg.to.y - seg.from.y) * frac;
      const a = toPx(seg.from.x, seg.from.y);
      const b = toPx(tx, ty);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    // Articulated BrachioGraph 2D overlay at current timeline
    const home = { x: 0, y: Math.max(20, machine.bounds[1]) };
    const sample = sampleToolpath(toolpath, timeline, home);
    const ik = solveInverseKinematics(sample.position.x, sample.position.y, machine);
    const elbowPx = toPx(ik.elbow.x, ik.elbow.y);
    const tipPx = toPx(ik.tip.x, ik.tip.y);

    // Inner arm (L1)
    ctx.strokeStyle = 'rgba(185, 143, 99, 0.92)';
    ctx.lineWidth = Math.max(6, 12 * (scale / 3));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(orig.x, orig.y);
    ctx.lineTo(elbowPx.x, elbowPx.y);
    ctx.stroke();

    // Outer arm (L2)
    ctx.strokeStyle = 'rgba(223, 193, 154, 0.96)';
    ctx.lineWidth = Math.max(5, 10 * (scale / 3));
    ctx.beginPath();
    ctx.moveTo(elbowPx.x, elbowPx.y);
    ctx.lineTo(tipPx.x, tipPx.y);
    ctx.stroke();

    // Subtle hairline centerline on arms
    ctx.strokeStyle = 'rgba(24, 27, 32, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(orig.x, orig.y);
    ctx.lineTo(elbowPx.x, elbowPx.y);
    ctx.lineTo(tipPx.x, tipPx.y);
    ctx.stroke();

    // Shoulder servo hub
    ctx.fillStyle = '#1D5EE8';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(orig.x, orig.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Elbow servo hub
    ctx.fillStyle = '#1D5EE8';
    ctx.beginPath();
    ctx.arc(elbowPx.x, elbowPx.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pen tip indicator
    ctx.fillStyle = sample.penDown ? inkColor : '#FFFFFF';
    ctx.strokeStyle = sample.penDown ? '#FFFFFF' : '#C86D14';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tipPx.x, tipPx.y, sample.penDown ? 4.5 : 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Origin label
    ctx.fillStyle = '#5A6270';
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Spalla (0,0)', orig.x, orig.y + 18);
  }, [toolpath, machine, inkColor, showTravelLines, timeline]);

  const savedTravelPct =
    toolpath.stats.naiveTravelLengthMm > 1
      ? Math.max(
          0,
          Math.round(
            (1 - toolpath.stats.travelLengthMm / toolpath.stats.naiveTravelLengthMm) * 100,
          ),
        )
      : 0;

  return (
    <div className="h-full w-full overflow-auto studio-scroll bg-[#ECEEF1] p-4 lg:p-6">
      <div className="mx-auto grid max-w-[1380px] grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        {/* Left: Live 2D Kinematic Sheet */}
        <div className="lg:col-span-8 flex flex-col rounded-xl border border-[#D6DBE2] bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E9EF] px-5 py-3.5">
            <div>
              <h2 className="font-display text-base font-semibold text-[#181B20]">
                Piano cinematico e percorso vettoriale
              </h2>
              <p className="mt-0.5 text-xs text-[#5A6270] font-mono tabular-nums">
                {toolpath.sourceWidth}×{toolpath.sourceHeight} px · {toolpath.stats.strokeCount} tratti ·{' '}
                {toolpath.stats.pointCount} nodi · {(toolpath.stats.drawLengthMm / 10).toFixed(1)} cm
                {savedTravelPct > 0 ? ` · -${savedTravelPct}% a vuoto` : ''}
              </p>
            </div>
            {isProcessing && (
              <span className="text-xs font-medium text-[#1D5EE8]">Elaborazione…</span>
            )}
          </div>
          <div className="relative flex-1 min-h-[420px] lg:min-h-[540px]">
            <canvas ref={canvasRef} className="w-full h-full block" />
          </div>
        </div>

        {/* Right: Source image + Vectorization Parameters */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          {/* Source Preview (Image or Imported G-code) */}
          <div className="rounded-xl border border-[#D6DBE2] bg-white p-4">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-semibold text-[#181B20]">
                  {sourceKind === 'gcode' ? 'G-code importato' : 'Immagine sorgente'}
                </h3>
                <p className="truncate text-xs text-[#5A6270]">{imageName}</p>
              </div>
              <button
                type="button"
                onClick={onUploadClick}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6DBE2] bg-white px-3 py-1.5 text-xs font-medium text-[#181B20] hover:bg-[#F5F6F8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Cambia
              </button>
            </div>
            {sourceKind === 'gcode' && gcodeMeta ? (
              <div className="rounded-lg bg-[#F5F6F8] border border-[#E5E9EF] p-3.5 text-xs space-y-1.5 text-[#5A6270]">
                <div className="flex justify-between gap-2">
                  <span>Formato rilevato</span>
                  <span className="font-medium text-[#181B20] text-right">
                    {gcodeMeta.dialectLabel}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Dimensioni originali</span>
                  <span className="font-mono tabular-nums text-[#181B20]">
                    {gcodeMeta.originalWidthMm.toFixed(1)} × {gcodeMeta.originalHeightMm.toFixed(1)} mm
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Comandi di moto</span>
                  <span className="font-mono tabular-nums text-[#181B20]">
                    {gcodeMeta.commandCount}
                    {gcodeMeta.arcCount > 0 ? ` (${gcodeMeta.arcCount} archi)` : ''}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Scala sul foglio</span>
                  <span className="text-[#181B20]">
                    {gcodeMeta.wasAutoFitted ? 'Adattata automaticamente' : 'Originale 1:1'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="aspect-[16/10] w-full overflow-hidden rounded-lg bg-[#F5F6F8] border border-[#E5E9EF] flex items-center justify-center">
                <img
                  src={imageSrc}
                  alt={imageName}
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
            )}
          </div>

          {/* Vectorization OR G-code Import Controls */}
          <div className="rounded-xl border border-[#D6DBE2] bg-white p-5 flex-1">
            <h3 className="font-display text-sm font-semibold text-[#181B20] mb-4">
              {sourceKind === 'gcode' ? 'Opzioni tracciatura G-code' : 'Parametri di conversione'}
            </h3>

            {sourceKind === 'gcode' ? (
              <div className="space-y-3.5">
                <label className="flex items-start gap-2.5 text-xs text-[#181B20] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gcodeImportOptions.autoFitToPaper}
                    onChange={(e) =>
                      onGcodeImportOptionsChange({
                        ...gcodeImportOptions,
                        autoFitToPaper: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded accent-[#1D5EE8]"
                  />
                  <span>
                    <strong className="font-medium block">Adatta automaticamente al foglio</strong>
                    <span className="text-[#5A6270]">
                      Scala e centra il G-code nell&apos;area raggiungibile del BrachioGraph se esce dai bordi.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-[#181B20] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gcodeImportOptions.invertPen}
                    onChange={(e) =>
                      onGcodeImportOptionsChange({
                        ...gcodeImportOptions,
                        invertPen: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded accent-[#1D5EE8]"
                  />
                  <span>
                    <strong className="font-medium block">Inverti stato penna (SU / GIÙ)</strong>
                    <span className="text-[#5A6270]">
                      Utile per file con polarità servo M3 S invertita o quote Z non standard.
                    </span>
                  </span>
                </label>
              </div>
            ) : (
              <>

            {/* Trace mode */}
            <div className="mb-4">
              <span className="block text-xs font-medium text-[#5A6270] mb-2">
                Stile di tracciato
              </span>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F1F3F6] p-1">
                {(
                  [
                    ['contours', 'Contorni'],
                    ['hatch', 'Tratteggio'],
                    ['mixed', 'Misto'],
                  ] as Array<[TraceMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onVectorOptionsChange({ ...vectorOptions, mode })}
                    className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      vectorOptions.mode === mode
                        ? 'bg-white text-[#181B20] shadow-xs'
                        : 'text-[#5A6270] hover:text-[#181B20]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3.5">
              <SliderRow
                label="Precisione campionamento"
                value={vectorOptions.sampleResolution}
                min={100}
                max={600}
                step={20}
                display={`${vectorOptions.sampleResolution} px`}
                onChange={(sampleResolution) =>
                  onVectorOptionsChange({ ...vectorOptions, sampleResolution })
                }
              />

              {vectorOptions.mode !== 'hatch' && (
                <>
                  <SliderRow
                    label="Soglia bordi"
                    value={vectorOptions.threshold}
                    min={12}
                    max={88}
                    step={1}
                    display={`${vectorOptions.threshold}%`}
                    onChange={(threshold) =>
                      onVectorOptionsChange({ ...vectorOptions, threshold })
                    }
                  />
                  <SliderRow
                    label="Semplificazione linee"
                    value={vectorOptions.simplify}
                    min={0.3}
                    max={3.0}
                    step={0.1}
                    display={`${vectorOptions.simplify.toFixed(1)} px`}
                    onChange={(simplify) =>
                      onVectorOptionsChange({ ...vectorOptions, simplify })
                    }
                  />
                </>
              )}

              {vectorOptions.mode !== 'contours' && (
                <>
                  <SliderRow
                    label="Spaziatura tratteggio"
                    value={vectorOptions.hatchSpacing}
                    min={3}
                    max={11}
                    step={0.5}
                    display={`${vectorOptions.hatchSpacing.toFixed(1)} px`}
                    onChange={(hatchSpacing) =>
                      onVectorOptionsChange({ ...vectorOptions, hatchSpacing })
                    }
                  />
                  <SliderRow
                    label="Soglia ombreggiatura"
                    value={vectorOptions.hatchThreshold}
                    min={60}
                    max={220}
                    step={5}
                    display={`${vectorOptions.hatchThreshold}`}
                    onChange={(hatchThreshold) =>
                      onVectorOptionsChange({ ...vectorOptions, hatchThreshold })
                    }
                  />
                </>
              )}

              <SliderRow
                label="Contrasto immagine"
                value={vectorOptions.contrast}
                min={-0.4}
                max={0.8}
                step={0.05}
                display={`${vectorOptions.contrast >= 0 ? '+' : ''}${Math.round(
                  vectorOptions.contrast * 100,
                )}%`}
                onChange={(contrast) =>
                  onVectorOptionsChange({ ...vectorOptions, contrast })
                }
              />

              <div className="pt-2 border-t border-[#E5E9EF] grid grid-cols-2 gap-3">
                <label className="flex items-center gap-2 text-xs text-[#181B20] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vectorOptions.invert}
                    onChange={(e) =>
                      onVectorOptionsChange({ ...vectorOptions, invert: e.target.checked })
                    }
                    className="h-4 w-4 rounded accent-[#1D5EE8]"
                  />
                  Inverti toni
                </label>
                <label className="flex items-center gap-2 text-xs text-[#181B20] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vectorOptions.optimizeOrder}
                    onChange={(e) =>
                      onVectorOptionsChange({
                        ...vectorOptions,
                        optimizeOrder: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded accent-[#1D5EE8]"
                  />
                  Ottimizza tragitti
                </label>
                {vectorOptions.mode !== 'contours' && (
                  <label className="col-span-2 flex items-center gap-2 text-xs text-[#181B20] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vectorOptions.crossHatch}
                      onChange={(e) =>
                        onVectorOptionsChange({
                          ...vectorOptions,
                          crossHatch: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded accent-[#1D5EE8]"
                    />
                    Tratteggio incrociato nelle ombre scure
                  </label>
                )}
              </div>
              </div>
            </>
            )}

            <div className="mt-4 pt-3 border-t border-[#E5E9EF]">
                <span className="block text-xs font-medium text-[#5A6270] mb-2">
                  Configurazione braccio
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <SliderRow
                    label="Braccio interno L1"
                    value={machine.innerArm}
                    min={65}
                    max={105}
                    step={1}
                    display={`${machine.innerArm} mm`}
                    onChange={(innerArm) => onMachineChange({ ...machine, innerArm })}
                  />
                  <SliderRow
                    label="Braccio esterno L2"
                    value={machine.outerArm}
                    min={65}
                    max={105}
                    step={1}
                    display={`${machine.outerArm} mm`}
                    onChange={(outerArm) => onMachineChange({ ...machine, outerArm })}
                  />
                </div>
                <div className="mt-3">
                  <SliderRow
                    label="Passo interpolazione segmenti"
                    value={machine.segmentStep}
                    min={0.5}
                    max={6.0}
                    step={0.5}
                    display={`${machine.segmentStep.toFixed(1)} mm`}
                    onChange={(segmentStep) =>
                      onMachineChange({ ...machine, segmentStep })
                    }
                  />
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#5A6270]">Lato gomito</span>
                  <div className="flex rounded-lg bg-[#F1F3F6] p-0.5">
                    {(['right', 'left'] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => onMachineChange({ ...machine, elbowSide: side })}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                          machine.elbowSide === side
                            ? 'bg-white text-[#181B20] shadow-xs'
                            : 'text-[#5A6270] hover:text-[#181B20]'
                        }`}
                      >
                        {side === 'right' ? 'Destro' : 'Sinistro'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (val: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1">
        <span className="text-[#5A6270]">{label}</span>
        <span className="font-mono tabular-nums text-[#181B20] font-medium">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="studio-slider w-full"
      />
    </div>
  );
}
