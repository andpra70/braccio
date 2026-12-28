import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Pause,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  AppTab,
  CameraPreset,
  GcodeOptions,
  InkColor,
  MachineConfig,
  ToolpathData,
  TraceMode,
  VectorizeOptions,
} from './types/brachio';
import { DEFAULT_MACHINE_CONFIG } from './core/kinematics';
import {
  DEFAULT_VECTORIZE_OPTIONS,
  generateToolpathFromImage,
} from './core/vectorize';
import {
  buildGcode,
  DEFAULT_GCODE_OPTIONS,
  downloadTextFile,
} from './core/gcode';
import {
  DEFAULT_GCODE_IMPORT_OPTIONS,
  GcodeImportOptions,
  ParsedGcodeMeta,
  parseGcodeToToolpath,
} from './core/gcodeParser';
import { SAMPLE_ARTWORKS } from './core/samples';
import { Brachio3DViewer } from './components/Brachio3DViewer';
import { Path2DView } from './components/Path2DView';
import { GcodeView } from './components/GcodeView';
import { GuideView } from './components/GuideView';

const EMPTY_TOOLPATH: ToolpathData = {
  strokes: [],
  segments: [],
  totalTimeline: 1,
  stats: {
    strokeCount: 0,
    pointCount: 0,
    drawLengthMm: 0,
    travelLengthMm: 0,
    naiveTravelLengthMm: 0,
    estimatedSeconds: 0,
    clippedPoints: 0,
  },
  sourceWidth: 0,
  sourceHeight: 0,
};

const INK_SWATCHES: Array<{ color: InkColor; label: string }> = [
  { color: '#181b20', label: 'Grafite' },
  { color: '#1d5ee8', label: 'Blu' },
  { color: '#b91c1c', label: 'Rosso' },
  { color: '#0f766e', label: 'Ottanio' },
];

const SPEED_OPTIONS = [1, 2, 4, 8];

export function App() {
  const initialSample = SAMPLE_ARTWORKS[0];
  const [activeTab, setActiveTab] = useState<AppTab>('sim3d');
  const [sourceKind, setSourceKind] = useState<'image' | 'gcode'>('image');
  const [imageSrc, setImageSrc] = useState<string>(() => initialSample.generate());
  const [imageName, setImageName] = useState<string>(initialSample.label);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(initialSample.id);
  const [importedGcodeText, setImportedGcodeText] = useState<string>('');
  const [gcodeImportOptions, setGcodeImportOptions] = useState<GcodeImportOptions>(
    DEFAULT_GCODE_IMPORT_OPTIONS,
  );
  const [gcodeMeta, setGcodeMeta] = useState<ParsedGcodeMeta | null>(null);

  const [machine, setMachine] = useState<MachineConfig>(DEFAULT_MACHINE_CONFIG);
  const [vectorOptions, setVectorOptions] = useState<VectorizeOptions>({
    ...DEFAULT_VECTORIZE_OPTIONS,
    mode: initialSample.defaultMode,
  });
  const [gcodeOptions, setGcodeOptions] = useState<GcodeOptions>(DEFAULT_GCODE_OPTIONS);

  const [toolpath, setToolpath] = useState<ToolpathData>(EMPTY_TOOLPATH);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [inkColor, setInkColor] = useState<InkColor>('#181b20');
  const [showTravelLines, setShowTravelLines] = useState<boolean>(false);
  const [showGhostPath, setShowGhostPath] = useState<boolean>(true);
  const [dockOpen, setDockOpen] = useState<boolean>(true);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('perspective');
  const [cameraTrigger, setCameraTrigger] = useState<number>(0);

  // Playback state (refs keep the 3D render loop lock-free at 60fps)
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(4);
  const [hud, setHud] = useState({
    timeline: 0,
    progress: 0,
    penDown: false,
    x: 0,
    y: 36,
    deg1: 90,
    deg2: 0,
  });

  const timelineRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(true);
  const speedRef = useRef<number>(4);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const gcodeInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Keep refs synced
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  // Re-generate toolpath whenever source (image OR imported G-code) or options change
  useEffect(() => {
    let cancelled = false;
    setIsProcessing(true);
    setErrorMsg(null);

    const timer = window.setTimeout(() => {
      if (sourceKind === 'gcode') {
        try {
          const parsed = parseGcodeToToolpath(importedGcodeText, machine, gcodeImportOptions);
          if (!cancelled) {
            setGcodeMeta(parsed.meta);
            setToolpath(parsed.toolpath);
            timelineRef.current = 0;
            setHud((prev) => ({
              ...prev,
              timeline: 0,
              progress: 0,
              penDown: false,
            }));
            setIsPlaying(parsed.toolpath.segments.length > 0);
            isPlayingRef.current = parsed.toolpath.segments.length > 0;
          }
        } catch (err) {
          if (!cancelled) {
            setErrorMsg(
              err instanceof Error
                ? err.message
                : 'Errore durante la lettura del file G-code.',
            );
          }
        } finally {
          if (!cancelled) setIsProcessing(false);
        }
        return;
      }

      setGcodeMeta(null);
      generateToolpathFromImage(imageSrc, vectorOptions, machine)
        .then((data) => {
          if (cancelled) return;
          setToolpath(data);
          timelineRef.current = 0;
          setHud((prev) => ({
            ...prev,
            timeline: 0,
            progress: 0,
            penDown: false,
          }));
          setIsPlaying(data.segments.length > 0);
          isPlayingRef.current = data.segments.length > 0;
        })
        .catch((err) => {
          if (cancelled) return;
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Errore durante la conversione dell\'immagine.',
          );
        })
        .finally(() => {
          if (!cancelled) setIsProcessing(false);
        });
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sourceKind, imageSrc, importedGcodeText, vectorOptions, gcodeImportOptions, machine]);

  // Generate G-code memoized from current toolpath
  const gcode = useMemo(
    () => buildGcode(toolpath, machine, gcodeOptions),
    [toolpath, machine, gcodeOptions],
  );

  // Import pasted or loaded G-code text and switch to 3D simulator to trace it live
  const loadGcodeText = useCallback((text: string, label: string, switchTo3D = true) => {
    setErrorMsg(null);
    setActiveSampleId(null);
    setImageName(label);
    setImportedGcodeText(text);
    setSourceKind('gcode');
    if (switchTo3D) setActiveTab('sim3d');
  }, []);

  // Handle real file upload for both Images and G-code files (drag-and-drop or picker)
  const acceptDroppedFile = useCallback(
    (file: File | undefined | null) => {
      if (!file) return;
      const lower = file.name.toLowerCase();
      const isGcodeExt = /\.(gcode|nc|ngc|gco|cnc|txt)$/.test(lower);

      if (isGcodeExt || (!file.type.startsWith('image/') && file.type.startsWith('text/'))) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            loadGcodeText(reader.result, file.name, true);
          }
        };
        reader.onerror = () => {
          setErrorMsg('Impossibile leggere il file G-code selezionato.');
        };
        reader.readAsText(file);
        return;
      }

      if (!file.type.startsWith('image/')) {
        setErrorMsg(
          'Formato non supportato. Trascina un\'immagine (PNG, JPG, WebP, SVG) oppure un file G-code (.gcode, .nc, .ngc, .txt).',
        );
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setErrorMsg(null);
          setActiveSampleId(null);
          setSourceKind('image');
          setImageName(file.name);
          setImageSrc(reader.result);
        }
      };
      reader.onerror = () => {
        setErrorMsg('Impossibile leggere il file selezionato.');
      };
      reader.readAsDataURL(file);
    },
    [loadGcodeText],
  );

  // Global window drag-and-drop handlers
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current++;
      setIsDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);
      const file = e.dataTransfer?.files?.[0];
      acceptDroppedFile(file);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [acceptDroppedFile]);

  // Keyboard shortcuts (Space = Play/Pause, H = Hide/Show dock)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((prev) => {
          if (!prev && timelineRef.current >= toolpath.totalTimeline - 0.05) {
            timelineRef.current = 0;
          }
          return !prev;
        });
      } else if (e.key === 'h' || e.key === 'H') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toolpath.totalTimeline]);

  const handleTogglePlay = () => {
    if (!isPlaying && timelineRef.current >= toolpath.totalTimeline - 0.05) {
      timelineRef.current = 0;
    }
    setIsPlaying((p) => !p);
  };

  const handleReset = () => {
    timelineRef.current = 0;
    setIsPlaying(false);
    setHud((prev) => ({ ...prev, timeline: 0, progress: 0, penDown: false }));
  };

  const handleScrub = (progressFraction: number) => {
    const next = Math.max(0, Math.min(1, progressFraction)) * toolpath.totalTimeline;
    timelineRef.current = next;
    setHud((prev) => ({ ...prev, timeline: next, progress: progressFraction }));
  };

  const handlePlaybackTick = useCallback(
    (
      timeline: number,
      progress: number,
      penDown: boolean,
      x: number,
      y: number,
      deg1: number,
      deg2: number,
    ) => {
      setHud({ timeline, progress, penDown, x, y, deg1, deg2 });
    },
    [],
  );

  const handlePlaybackEnd = useCallback(() => {
    setIsPlaying(false);
  }, []);

  const handleDownloadGcode = () => {
    const baseName = imageName.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'brachiograph';
    downloadTextFile(gcode.text, `${baseName}.gcode`, 'text/plain;charset=utf-8');
  };

  const handleSelectSample = (sampleId: string) => {
    const s = SAMPLE_ARTWORKS.find((item) => item.id === sampleId);
    if (!s) return;
    setActiveSampleId(s.id);
    setSourceKind('image');
    setImageName(s.label);
    setImageSrc(s.generate());
    setVectorOptions((prev) => ({ ...prev, mode: s.defaultMode }));
  };

  const handleCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraTrigger((c) => c + 1);
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#ECEEF1] text-[#181B20]">
      {/* Hidden shared file inputs (images + G-code) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.gcode,.nc,.ngc,.gco,.cnc,.txt"
        className="hidden"
        onChange={(e) => {
          acceptDroppedFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={gcodeInputRef}
        type="file"
        accept=".gcode,.nc,.ngc,.gco,.cnc,.txt"
        className="hidden"
        onChange={(e) => {
          acceptDroppedFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Top Bar — Strict 3-zone contract */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-[#D6DBE2] bg-white px-5 lg:px-6 z-20">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('sim3d')}
          className="font-display text-lg font-semibold tracking-tight text-[#181B20] whitespace-nowrap shrink-0 cursor-pointer"
        >
          BrachioGraph
        </button>

        {/* Zone 2: Clean single-line text navigation */}
        <nav className="flex items-center gap-5 lg:gap-7 overflow-x-auto">
          {(
            [
              ['sim3d', 'Simulatore 3D'],
              ['path2d', 'Percorso 2D'],
              ['gcode', 'G-code'],
              ['guide', 'Guida'],
            ] as Array<[AppTab, string]>
          ).map(([id, label]) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`relative h-14 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-[#181B20]' : 'text-[#5A6270] hover:text-[#181B20]'
                }`}
              >
                {label}
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#1D5EE8]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleDownloadGcode}
            disabled={toolpath.segments.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D5EE8] px-4 py-2 text-xs font-medium text-white hover:bg-[#174EC2] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Esporta G-code
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative flex-1 min-h-0 overflow-hidden">
        {/* Error toast if image loading fails */}
        {errorMsg && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded-lg border border-[#F3C6C6] bg-[#FEF2F2] px-4 py-2 text-xs font-medium text-[#991B1B] shadow-sm">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="underline cursor-pointer"
            >
              Chiudi
            </button>
          </div>
        )}

        {/* Persistent 3D Simulator Viewport (stays alive across tab switches) */}
        <div className={activeTab === 'sim3d' ? 'relative h-full w-full' : 'hidden'}>
          <Brachio3DViewer
            toolpath={toolpath}
            machine={machine}
            inkColor={inkColor}
            showTravelLines={showTravelLines}
            showGhostPath={showGhostPath}
            cameraPreset={cameraPreset}
            cameraTrigger={cameraTrigger}
            timelineRef={timelineRef}
            isPlayingRef={isPlayingRef}
            speedRef={speedRef}
            onPlaybackTick={handlePlaybackTick}
            onPlaybackEnd={handlePlaybackEnd}
          />

          {/* Quiet top-left telemetry readout (solid surface, no backdrop-blur over WebGL) */}
          <div className="pointer-events-none absolute top-4 left-4 z-10 rounded-lg border border-[#D6DBE2] bg-white/92 px-3.5 py-2 shadow-xs">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] tabular-nums text-[#181B20]">
              <span>X {hud.x.toFixed(1)} mm</span>
              <span className="text-[#9AA4B2]" aria-hidden="true">·</span>
              <span>Y {hud.y.toFixed(1)} mm</span>
              <span className="text-[#9AA4B2]" aria-hidden="true">·</span>
              <span>θ₁ {hud.deg1.toFixed(1)}°</span>
              <span className="text-[#9AA4B2]" aria-hidden="true">·</span>
              <span>θ₂ {hud.deg2.toFixed(1)}°</span>
              <span className="text-[#9AA4B2]" aria-hidden="true">·</span>
              <span className={hud.penDown ? 'font-medium text-[#1D5EE8]' : 'text-[#C86D14]'}>
                {hud.penDown ? 'Penna GIÙ' : 'Penna SU'}
              </span>
              <span className="text-[#9AA4B2]" aria-hidden="true">·</span>
              <span>{Math.round(hud.progress * 100)}%</span>
            </div>
          </div>

          {/* Subtle top-right Import button */}
          <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
            {isProcessing && (
              <span className="rounded-lg border border-[#D6DBE2] bg-white/92 px-3 py-2 text-xs font-medium text-[#1D5EE8]">
                {sourceKind === 'gcode' ? 'Lettura G-code…' : 'Vettorizzazione…'}
              </span>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D6DBE2] bg-white/95 px-3.5 py-2 text-xs font-medium text-[#181B20] shadow-xs hover:bg-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-[#1D5EE8]" />
              Importa immagine / G-code
            </button>
          </div>

          {/* Collapsible Bottom Control Dock (no side panels obstructing the 3D scene!) */}
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex flex-col items-center px-3">
            <button
              type="button"
              onClick={() => setDockOpen((v) => !v)}
              className="pointer-events-auto mb-1.5 inline-flex items-center gap-1 rounded-full border border-[#D6DBE2] bg-white/95 px-3 py-1 text-[11px] font-medium text-[#5A6270] hover:text-[#181B20] shadow-xs transition-colors cursor-pointer"
            >
              {dockOpen ? (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  Nascondi controlli
                </>
              ) : (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  Mostra controlli
                </>
              )}
            </button>

            <div
              className={`pointer-events-auto w-full max-w-[960px] rounded-2xl border border-[#D6DBE2] bg-white/96 shadow-lg transition-all duration-200 ${
                dockOpen
                  ? 'translate-y-0 opacity-100 p-3.5'
                  : 'pointer-events-none translate-y-6 opacity-0 h-0 p-0 overflow-hidden border-0'
              }`}
            >
              {/* Row 1: Playback transport, progress scrubber, speed, camera presets */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={isPlaying ? 'Pausa simulazione' : 'Avvia simulazione'}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#1D5EE8] text-white hover:bg-[#174EC2] transition-colors cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5 ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    aria-label="Riavvia dall'inizio"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D6DBE2] bg-white text-[#181B20] hover:bg-[#F5F6F8] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Scrubber */}
                <div className="flex min-w-[140px] flex-1 items-center gap-2.5">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.001}
                    value={hud.progress}
                    onChange={(e) => handleScrub(parseFloat(e.target.value))}
                    aria-label="Progresso simulazione"
                    className="studio-slider w-full"
                  />
                  <span className="w-10 text-right font-mono text-[11px] tabular-nums text-[#5A6270] shrink-0">
                    {Math.round(hud.progress * 100)}%
                  </span>
                </div>

                {/* Speed segmented buttons */}
                <div className="flex items-center rounded-lg bg-[#F1F3F6] p-0.5 shrink-0">
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setSpeed(sp)}
                      className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                        speed === sp
                          ? 'bg-white text-[#181B20] shadow-xs'
                          : 'text-[#5A6270] hover:text-[#181B20]'
                      }`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>

                {/* Camera presets */}
                <div className="flex items-center rounded-lg bg-[#F1F3F6] p-0.5 shrink-0">
                  {(
                    [
                      ['perspective', '3D'],
                      ['top', 'Alto'],
                      ['side', 'Lato'],
                      ['arm', 'Braccio'],
                    ] as Array<[CameraPreset, string]>
                  ).map(([preset, label]) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleCameraPreset(preset)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        cameraPreset === preset
                          ? 'bg-white text-[#181B20] shadow-xs'
                          : 'text-[#5A6270] hover:text-[#181B20]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 2: Samples, tracing style, ink color, overlays */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEEF2] pt-2.5">
                {/* Sample selector */}
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  <span className="text-[11px] text-[#5A6270] mr-1 whitespace-nowrap">
                    Esempi:
                  </span>
                  {SAMPLE_ARTWORKS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleSelectSample(s.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        activeSampleId === s.id
                          ? 'bg-[#1D5EE8]/12 text-[#1D5EE8]'
                          : 'bg-[#F5F6F8] text-[#5A6270] hover:text-[#181B20]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {/* Sampling precision + Trace mode OR G-code quick controls */}
                <div className="flex flex-wrap items-center gap-3">
                  {sourceKind === 'gcode' ? (
                    <div className="flex items-center gap-3 text-[11px] text-[#5A6270]">
                      <span className="max-w-[160px] truncate font-medium text-[#181B20]">
                        {imageName}
                      </span>
                      <label className="flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={gcodeImportOptions.autoFitToPaper}
                          onChange={(e) =>
                            setGcodeImportOptions((prev) => ({
                              ...prev,
                              autoFitToPaper: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 rounded accent-[#1D5EE8]"
                        />
                        Adatta foglio
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={gcodeImportOptions.invertPen}
                          onChange={(e) =>
                            setGcodeImportOptions((prev) => ({
                              ...prev,
                              invertPen: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 rounded accent-[#1D5EE8]"
                        />
                        Inverti penna
                      </label>
                    </div>
                  ) : (
                    <>
                      <label
                        className="flex items-center gap-2 text-[11px] text-[#5A6270] whitespace-nowrap"
                        title="Risoluzione di campionamento dell'immagine (px)"
                      >
                        <span>Campionamento</span>
                        <input
                          type="range"
                          min={100}
                          max={600}
                          step={20}
                          value={vectorOptions.sampleResolution}
                          onChange={(e) =>
                            setVectorOptions((prev) => ({
                              ...prev,
                              sampleResolution: parseInt(e.target.value, 10),
                            }))
                          }
                          aria-label="Precisione campionamento immagine"
                          className="studio-slider w-20"
                        />
                        <span className="w-11 font-mono tabular-nums text-[#181B20]">
                          {vectorOptions.sampleResolution}px
                        </span>
                      </label>

                      <div className="flex items-center rounded-lg bg-[#F1F3F6] p-0.5">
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
                            onClick={() => setVectorOptions((prev) => ({ ...prev, mode }))}
                            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                              vectorOptions.mode === mode
                                ? 'bg-white text-[#181B20] shadow-xs'
                                : 'text-[#5A6270] hover:text-[#181B20]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {/* Ink swatches */}
                  <div className="flex items-center gap-1.5" role="group" aria-label="Colore penna">
                    {INK_SWATCHES.map((sw) => (
                      <button
                        key={sw.color}
                        type="button"
                        title={sw.label}
                        onClick={() => setInkColor(sw.color)}
                        className={`h-5 w-5 rounded-full border-2 transition-transform cursor-pointer ${
                          inkColor === sw.color
                            ? 'border-[#1D5EE8] scale-110'
                            : 'border-white shadow-xs hover:scale-105'
                        }`}
                        style={{ backgroundColor: sw.color }}
                      />
                    ))}
                  </div>

                  {/* Compact toggles */}
                  <label className="flex items-center gap-1.5 text-[11px] text-[#5A6270] cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={showTravelLines}
                      onChange={(e) => setShowTravelLines(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-[#C86D14]"
                    />
                    Spostamenti
                  </label>
                  <label className="flex items-center gap-1.5 text-[11px] text-[#5A6270] cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={showGhostPath}
                      onChange={(e) => setShowGhostPath(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-[#1D5EE8]"
                    />
                    Traccia guida
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 2D Kinematic Path & Vectorization View */}
        {activeTab === 'path2d' && (
          <Path2DView
            sourceKind={sourceKind}
            imageSrc={imageSrc}
            imageName={imageName}
            toolpath={toolpath}
            machine={machine}
            vectorOptions={vectorOptions}
            onVectorOptionsChange={setVectorOptions}
            gcodeMeta={gcodeMeta}
            gcodeImportOptions={gcodeImportOptions}
            onGcodeImportOptionsChange={setGcodeImportOptions}
            onMachineChange={setMachine}
            onUploadClick={() => fileInputRef.current?.click()}
            inkColor={inkColor}
            showTravelLines={showTravelLines}
            timeline={hud.timeline}
            isProcessing={isProcessing}
          />
        )}

        {/* G-code Viewer & Export Panel */}
        {activeTab === 'gcode' && (
          <GcodeView
            gcode={gcode}
            gcodeOptions={gcodeOptions}
            onGcodeOptionsChange={setGcodeOptions}
            toolpath={toolpath}
            machine={machine}
            timeline={hud.timeline}
            onDownloadGcode={handleDownloadGcode}
            onUploadGcodeClick={() => gcodeInputRef.current?.click()}
            onImportGcodeText={(text, label) => loadGcodeText(text, label, true)}
          />
        )}

        {/* Technical Guide View */}
        {activeTab === 'guide' && <GuideView machine={machine} />}

        {/* Full-viewport drag-and-drop overlay */}
        {isDragging && (
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#1D5EE8]/12 p-6">
            <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#1D5EE8] bg-white/95 px-12 py-10 text-center shadow-xl">
              <Upload className="h-10 w-10 text-[#1D5EE8] mb-3" />
              <div className="font-display text-lg font-semibold text-[#181B20]">
                Rilascia qui immagine o G-code
              </div>
              <p className="mt-1 text-xs text-[#5A6270]">
                PNG, JPG, WebP, SVG oppure file .gcode / .nc / .ngc — tracciati subito sul BrachioGraph
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
