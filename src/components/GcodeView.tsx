import { useMemo, useState } from 'react';
import { Check, ClipboardPaste, Copy, Download, FileCode2, FileJson, Upload, X } from 'lucide-react';
import {
  GcodeCoordMode,
  GcodeOptions,
  MachineConfig,
  PenCommandMode,
  ToolpathData,
} from '../types/brachio';
import {
  buildJsonExport,
  buildSvgExport,
  downloadTextFile,
  GeneratedGcode,
} from '../core/gcode';
import { sampleToolpath } from '../core/playback';

interface GcodeViewProps {
  gcode: GeneratedGcode;
  gcodeOptions: GcodeOptions;
  onGcodeOptionsChange: (next: GcodeOptions) => void;
  toolpath: ToolpathData;
  machine: MachineConfig;
  timeline: number;
  onDownloadGcode: () => void;
  onUploadGcodeClick: () => void;
  onImportGcodeText: (text: string, label: string) => void;
}

const MAX_DISPLAY_LINES = 600;

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
}

export function GcodeView({
  gcode,
  gcodeOptions,
  onGcodeOptionsChange,
  toolpath,
  machine,
  timeline,
  onDownloadGcode,
  onUploadGcodeClick,
  onImportGcodeText,
}: GcodeViewProps) {
  const [copied, setCopied] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');

  const activeLine = useMemo(() => {
    const home = { x: 0, y: Math.max(20, machine.bounds[1]) };
    const sample = sampleToolpath(toolpath, timeline, home);
    if (sample.segmentIndex < 0) return -1;
    return gcode.segmentToLine[sample.segmentIndex] ?? -1;
  }, [gcode, machine.bounds, timeline, toolpath]);

  const visibleLines = useMemo(() => {
    return gcode.lines.slice(0, MAX_DISPLAY_LINES);
  }, [gcode.lines]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(gcode.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context — fallback textarea
      const ta = document.createElement('textarea');
      ta.value = gcode.text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownloadSvg = () => {
    downloadTextFile(
      buildSvgExport(toolpath, machine),
      'brachiograph-disegno.svg',
      'image/svg+xml;charset=utf-8',
    );
  };

  const handleDownloadJson = () => {
    downloadTextFile(
      buildJsonExport(toolpath, machine),
      'brachiograph-angoli.json',
      'application/json;charset=utf-8',
    );
  };

  return (
    <div className="h-full w-full overflow-auto studio-scroll bg-[#ECEEF1] p-4 lg:p-6">
      <div className="mx-auto grid max-w-[1380px] grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        {/* Left: G-code Output */}
        <div className="lg:col-span-8 flex flex-col rounded-xl border border-[#D6DBE2] bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E9EF] px-5 py-3.5">
            <div>
              <h2 className="font-display text-base font-semibold text-[#181B20]">
                Codice G-code generato
              </h2>
              <p className="mt-0.5 text-xs text-[#5A6270] font-mono tabular-nums">
                {gcode.lineCount} righe · {toolpath.stats.drawLengthMm.toFixed(1)} mm tratto ·{' '}
                {toolpath.stats.travelLengthMm.toFixed(1)} mm a vuoto · ~
                {formatDuration(toolpath.stats.estimatedSeconds)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onUploadGcodeClick}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6DBE2] bg-white px-3 py-1.5 text-xs font-medium text-[#181B20] hover:bg-[#F5F6F8] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-[#1D5EE8]" />
                Importa .gcode
              </button>
              <button
                type="button"
                onClick={() => {
                  setPasteDraft('');
                  setPasteOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6DBE2] bg-white px-3 py-1.5 text-xs font-medium text-[#181B20] hover:bg-[#F5F6F8] transition-colors whitespace-nowrap cursor-pointer"
              >
                <ClipboardPaste className="h-3.5 w-3.5 text-[#5A6270]" />
                Incolla
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6DBE2] bg-white px-3 py-1.5 text-xs font-medium text-[#181B20] hover:bg-[#F5F6F8] transition-colors whitespace-nowrap cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                    Copiato
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copia
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onDownloadGcode}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D5EE8] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#174EC2] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Scarica .gcode
              </button>
            </div>
          </div>

          {pasteOpen && (
            <div className="border-b border-[#E5E9EF] bg-[#F5F6F8] p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-[#181B20]">
                  Incolla codice G-code (X/Y, archi G2/G3, M3 S, Z oppure A/B servo)
                </span>
                <button
                  type="button"
                  onClick={() => setPasteOpen(false)}
                  aria-label="Chiudi pannello incolla"
                  className="text-[#5A6270] hover:text-[#181B20] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <textarea
                value={pasteDraft}
                onChange={(e) => setPasteDraft(e.target.value)}
                rows={6}
                placeholder={'G21\nG90\nM3 S30\nG0 X-20 Y60\nM3 S90\nG1 X20 Y60 F1200\nG1 X0 Y100 F1200\nG1 X-20 Y60 F1200\nM3 S30'}
                className="w-full rounded-lg border border-[#D6DBE2] bg-white p-3 font-mono text-xs text-[#181B20] focus:border-[#1D5EE8] focus:outline-none studio-scroll"
              />
              <div className="mt-2.5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPasteOpen(false)}
                  className="rounded-lg border border-[#D6DBE2] bg-white px-3 py-1.5 text-xs font-medium text-[#5A6270] hover:text-[#181B20] cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  disabled={!pasteDraft.trim()}
                  onClick={() => {
                    onImportGcodeText(pasteDraft, 'G-code incollato');
                    setPasteOpen(false);
                  }}
                  className="rounded-lg bg-[#1D5EE8] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#174EC2] disabled:opacity-45 cursor-pointer"
                >
                  Carica e traccia nel simulatore
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 max-h-[580px] overflow-auto studio-scroll bg-[#16191F] p-4 font-mono text-xs leading-relaxed text-[#E4E7EC]">
            {visibleLines.map((line, i) => {
              const lineNo = i + 1;
              const isActive = lineNo === activeLine;
              const isComment = line.trim().startsWith(';');
              const isRapid = line.trim().startsWith('G0');
              return (
                <div
                  key={lineNo}
                  className={`flex gap-4 px-2 py-0.5 rounded ${
                    isActive ? 'bg-[#1D5EE8]/30 text-white' : ''
                  }`}
                >
                  <span className="w-10 shrink-0 text-right text-[#6B7280] select-none tabular-nums">
                    {lineNo}
                  </span>
                  <span
                    className={`whitespace-pre ${
                      isComment
                        ? 'text-[#7E8A9C]'
                        : isRapid
                          ? 'text-[#F3B06B]'
                          : 'text-[#E4E7EC]'
                    }`}
                  >
                    {line || ' '}
                  </span>
                </div>
              );
            })}
            {gcode.lineCount > MAX_DISPLAY_LINES && (
              <div className="mt-3 border-t border-white/10 px-2 pt-3 text-[#9CA3AF]">
                Visualizzate le prime {MAX_DISPLAY_LINES} righe di {gcode.lineCount}. Il file
                scaricato contiene il programma completo.
              </div>
            )}
          </div>
        </div>

        {/* Right: Export Configuration & Alternate Formats */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          <div className="rounded-xl border border-[#D6DBE2] bg-white p-5">
            <h3 className="font-display text-sm font-semibold text-[#181B20] mb-4">
              Formato post-processore
            </h3>

            <div className="space-y-4">
              <div>
                <span className="block text-xs font-medium text-[#5A6270] mb-1.5">
                  Sistema di coordinate
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#F1F3F6] p-1">
                  {(
                    [
                      ['cartesian', 'Cartesiano X/Y'],
                      ['polar_servo', 'Servo A/B (°)'],
                    ] as Array<[GcodeCoordMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onGcodeOptionsChange({ ...gcodeOptions, coordMode: mode })}
                      className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        gcodeOptions.coordMode === mode
                          ? 'bg-white text-[#181B20] shadow-xs'
                          : 'text-[#5A6270] hover:text-[#181B20]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#5A6270] mb-1.5">
                  Comando alzata penna
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#F1F3F6] p-1">
                  {(
                    [
                      ['servo', 'Servo (M3 S…)'],
                      ['z_axis', 'Asse Z (G0 Z…)'],
                    ] as Array<[PenCommandMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onGcodeOptionsChange({ ...gcodeOptions, penMode: mode })}
                      className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        gcodeOptions.penMode === mode
                          ? 'bg-white text-[#181B20] shadow-xs'
                          : 'text-[#5A6270] hover:text-[#181B20]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Velocità disegno (F)"
                  value={gcodeOptions.drawFeedrate}
                  min={200}
                  max={6000}
                  step={100}
                  onChange={(drawFeedrate) =>
                    onGcodeOptionsChange({ ...gcodeOptions, drawFeedrate })
                  }
                />
                <NumberField
                  label="Velocità rapido (F)"
                  value={gcodeOptions.travelFeedrate}
                  min={400}
                  max={8000}
                  step={100}
                  onChange={(travelFeedrate) =>
                    onGcodeOptionsChange({ ...gcodeOptions, travelFeedrate })
                  }
                />
                {gcodeOptions.penMode === 'servo' ? (
                  <>
                    <NumberField
                      label="Servo penna SU (S)"
                      value={gcodeOptions.servoUpValue}
                      min={0}
                      max={255}
                      step={5}
                      onChange={(servoUpValue) =>
                        onGcodeOptionsChange({ ...gcodeOptions, servoUpValue })
                      }
                    />
                    <NumberField
                      label="Servo penna GIÙ (S)"
                      value={gcodeOptions.servoDownValue}
                      min={0}
                      max={255}
                      step={5}
                      onChange={(servoDownValue) =>
                        onGcodeOptionsChange({ ...gcodeOptions, servoDownValue })
                      }
                    />
                  </>
                ) : (
                  <>
                    <NumberField
                      label="Quota Z SU (mm)"
                      value={gcodeOptions.zUp}
                      min={0}
                      max={30}
                      step={0.5}
                      onChange={(zUp) => onGcodeOptionsChange({ ...gcodeOptions, zUp })}
                    />
                    <NumberField
                      label="Quota Z GIÙ (mm)"
                      value={gcodeOptions.zDown}
                      min={-5}
                      max={10}
                      step={0.5}
                      onChange={(zDown) => onGcodeOptionsChange({ ...gcodeOptions, zDown })}
                    />
                  </>
                )}
              </div>

              <NumberField
                label="Attesa assestamento servo (ms)"
                value={gcodeOptions.dwellMs}
                min={0}
                max={800}
                step={20}
                onChange={(dwellMs) => onGcodeOptionsChange({ ...gcodeOptions, dwellMs })}
              />

              <label className="flex items-center gap-2 text-xs text-[#181B20] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={gcodeOptions.includeHeaderComments}
                  onChange={(e) =>
                    onGcodeOptionsChange({
                      ...gcodeOptions,
                      includeHeaderComments: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded accent-[#1D5EE8]"
                />
                Includi commenti descrittivi nell&apos;intestazione
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-[#D6DBE2] bg-white p-5">
            <h3 className="font-display text-sm font-semibold text-[#181B20] mb-3">
              Altri formati di esportazione
            </h3>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="flex w-full items-center justify-between rounded-lg border border-[#D6DBE2] px-3.5 py-2.5 text-left text-xs font-medium text-[#181B20] hover:bg-[#F5F6F8] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FileCode2 className="h-4 w-4 text-[#5A6270]" />
                  Esporta vettoriale SVG (mm)
                </span>
                <Download className="h-3.5 w-3.5 text-[#5A6270]" />
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="flex w-full items-center justify-between rounded-lg border border-[#D6DBE2] px-3.5 py-2.5 text-left text-xs font-medium text-[#181B20] hover:bg-[#F5F6F8] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FileJson className="h-4 w-4 text-[#5A6270]" />
                  Esporta JSON angoli (BrachioGraph)
                </span>
                <Download className="h-3.5 w-3.5 text-[#5A6270]" />
              </button>
            </div>
            <p className="mt-3 text-xs text-[#5A6270] leading-relaxed">
              Il file JSON contiene sia le coordinate cartesiane <span className="font-mono">x, y</span> in millimetri sia gli angoli esatti dei servomotori <span className="font-mono">theta1_deg, theta2_deg</span> pronti per script Python o microcontrollori.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}) {
  return (
    <label className="block">
      <span className="block text-[11px] font-medium text-[#5A6270] mb-1">{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (!Number.isNaN(v)) onChange(Math.max(min, Math.min(max, v)));
        }}
        className="w-full rounded-lg border border-[#D6DBE2] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#181B20] focus:border-[#1D5EE8] focus:outline-none"
      />
    </label>
  );
}
