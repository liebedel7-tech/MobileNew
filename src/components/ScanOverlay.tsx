import React from 'react';
import {
  Zap,
  RefreshCw,
  Tag,
  Target,
  CheckCircle2,
  Eye,
  ScanText,
  Sun,
  AlertTriangle,
  Crosshair,
  Move,
} from 'lucide-react';
import { formatOdometerReading } from '../constants/routes';
import { DetectedObjectBox, ImageQualityReport } from '../services/visionAnalysisService';

interface ScanOverlayProps {
  onCapture: () => void;
  onToggleTorch?: () => void;
  onFlipCamera?: () => void;
  onTypeReading?: () => void;
  onTapToFocus?: (nx: number, ny: number) => void;
  torchOn?: boolean;
  isProcessing?: boolean;
  cameraActive?: boolean;
  mode?: 'meter' | 'tag' | 'universal';
  isAutoScanning?: boolean;
  liveTagDetected?: string | null;
  liveReadingDigits?: string[] | null;
  liveReadingValue?: number | null;
  liveConfidence?: number;
  zoom?: number;
  onSetZoom?: (zoom: number) => void;
  isReadingClear?: boolean;
  clearConfidenceCount?: number;
  detectedObjects?: DetectedObjectBox[];
  qualityReport?: ImageQualityReport | null;
  liveDetectedNumbers?: string[];
  focusReticle?: { x: number; y: number; active: boolean } | null;
}

const getBoxTheme = (category: DetectedObjectBox['category']) => {
  switch (category) {
    case 'odometer':
      return {
        border: 'border-sky-400',
        corner: 'border-sky-300',
        labelBg: 'bg-sky-950/95 border-sky-400 text-sky-100',
      };
    case 'tag':
      return {
        border: 'border-emerald-400',
        corner: 'border-emerald-300',
        labelBg: 'bg-emerald-950/95 border-emerald-400 text-emerald-100',
      };
    case 'number':
      return {
        border: 'border-amber-400',
        corner: 'border-amber-300',
        labelBg: 'bg-amber-950/95 border-amber-400 text-amber-100',
      };
    case 'document':
      return {
        border: 'border-teal-400',
        corner: 'border-teal-300',
        labelBg: 'bg-teal-950/95 border-teal-400 text-teal-100',
      };
    default:
      return {
        border: 'border-cyan-400/80',
        corner: 'border-cyan-300',
        labelBg: 'bg-slate-950/95 border-cyan-400/80 text-cyan-100',
      };
  }
};

export const ScanOverlay: React.FC<ScanOverlayProps> = ({
  onToggleTorch,
  onFlipCamera,
  onTapToFocus,
  torchOn = false,
  mode = 'meter',
  liveTagDetected,
  liveReadingDigits,
  liveReadingValue,
  liveConfidence = 0,
  zoom = 1,
  onSetZoom,
  isReadingClear = false,
  clearConfidenceCount = 0,
  detectedObjects = [],
  qualityReport = null,
  liveDetectedNumbers = [],
  focusReticle = null,
}) => {
  const displayDigits =
    liveReadingValue !== null && liveReadingValue !== undefined
      ? formatOdometerReading(liveReadingValue).split('')
      : liveReadingDigits && liveReadingDigits.length === 5
      ? liveReadingDigits
      : null;
  const isDigitsIdentified = displayDigits && displayDigits.length === 5;
  const pct = Math.round(liveConfidence * 100);

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onTapToFocus) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
    onTapToFocus(nx, ny);
  };

  const focusLabel = !qualityReport
    ? 'Initializing'
    : qualityReport.focusState === 'SHARP'
    ? `Sharp ${qualityReport.sharpnessScore}%`
    : qualityReport.focusState === 'FOCUSING'
    ? `Soft ${qualityReport.sharpnessScore}%`
    : `Blurry ${qualityReport.sharpnessScore}%`;

  const lightingLabel = !qualityReport
    ? 'Exposure'
    : qualityReport.lightingState === 'GOOD'
    ? 'Light OK'
    : qualityReport.lightingState === 'TOO_DARK'
    ? 'Too Dark'
    : qualityReport.lightingState === 'GLARE_OVEREXPOSED'
    ? 'Glare'
    : 'Low Contrast';

  const alignTone =
    qualityReport?.guidanceCue === 'READY'
      ? 'border-emerald-500/80 bg-emerald-950/90 text-emerald-200'
      : qualityReport?.guidanceCue === 'ADJUST_LIGHT' || qualityReport?.guidanceCue === 'HOLD_STEADY'
      ? 'border-amber-500/80 bg-amber-950/90 text-amber-200'
      : 'border-slate-700 bg-slate-950/90 text-slate-200';

  return (
    <div
      onClick={handleSurfaceClick}
      className="absolute inset-0 flex flex-col justify-between p-2.5 z-20 overflow-hidden select-none"
    >
      {/* REAL-TIME OBJECT DETECTION BOUNDING BOXES LAYER */}
      <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
        {detectedObjects.map((obj) => {
          const theme = getBoxTheme(obj.category);
          const confPct = Math.round((obj.confidence || 0.75) * 100);
          return (
            <div
              key={obj.id}
              style={{
                left: `${Math.max(1, Math.min(94, obj.x * 100))}%`,
                top: `${Math.max(1, Math.min(92, obj.y * 100))}%`,
                width: `${Math.max(6, Math.min(98, obj.width * 100))}%`,
                height: `${Math.max(5, Math.min(96, obj.height * 100))}%`,
              }}
              className={`absolute border ${theme.border} rounded-md transition-all duration-150 bg-transparent`}
            >
              {/* Crisp corner ticks */}
              <span className={`absolute -top-0.5 -left-0.5 w-2.5 h-2.5 border-t-2 border-l-2 ${theme.corner}`} />
              <span className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 border-t-2 border-r-2 ${theme.corner}`} />
              <span className={`absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 border-b-2 border-l-2 ${theme.corner}`} />
              <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 border-b-2 border-r-2 ${theme.corner}`} />

              {/* Compact detection label */}
              <div
                className={`absolute -top-5 left-0 max-w-[190px] truncate px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold leading-none shadow-sm tabular-nums ${theme.labelBg}`}
              >
                {obj.label} · {confPct}%
              </div>
            </div>
          );
        })}

        {/* Tap-to-Focus Indicator Ring */}
        {focusReticle?.active && (
          <div
            style={{
              left: `${focusReticle.x * 100}%`,
              top: `${focusReticle.y * 100}%`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full border-2 border-amber-300 shadow-[0_0_16px_rgba(252,211,77,0.45)] flex items-center justify-center transition-transform duration-150"
          >
            <Crosshair className="w-4 h-4 text-amber-300" />
          </div>
        )}
      </div>

      {/* TOP GUIDANCE BAR: Mode + Focus & Lighting Analysis */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-20 flex items-center justify-between gap-2 pointer-events-auto"
      >
        <div className="inline-flex items-center gap-1.5 bg-slate-950/90 border border-slate-700 rounded-lg px-2.5 py-1 shadow-sm">
          {mode === 'tag' ? (
            <Tag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : mode === 'universal' ? (
            <ScanText className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <Target className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          )}
          <span className="text-[11px] font-mono font-semibold text-white whitespace-nowrap">
            {mode === 'tag' ? 'Tag Scan' : mode === 'universal' ? 'Object & Doc OCR' : '5-Digit Dial'}
          </span>
        </div>

        {/* Live Quality / Focus / Lighting Readout */}
        <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
          <div
            className={`px-2 py-1 rounded-lg border flex items-center gap-1 ${
              qualityReport?.focusState === 'SHARP'
                ? 'bg-emerald-950/90 border-emerald-500/80 text-emerald-200'
                : qualityReport?.focusState === 'BLURRY'
                ? 'bg-rose-950/90 border-rose-500/80 text-rose-200'
                : 'bg-slate-950/90 border-slate-700 text-slate-200'
            }`}
          >
            <Crosshair className="w-3 h-3 shrink-0" />
            <span className="whitespace-nowrap">{focusLabel}</span>
          </div>

          <div
            className={`px-2 py-1 rounded-lg border hidden xs:flex sm:flex items-center gap-1 ${
              qualityReport?.lightingState === 'GOOD'
                ? 'bg-slate-950/90 border-slate-700 text-slate-200'
                : 'bg-amber-950/90 border-amber-500/80 text-amber-200'
            }`}
          >
            <Sun className="w-3 h-3 shrink-0" />
            <span className="whitespace-nowrap">{lightingLabel}</span>
          </div>

          {mode === 'meter' && isDigitsIdentified && (
            <div className="px-2 py-1 rounded-lg border bg-sky-950/90 border-sky-500 text-sky-200 font-bold whitespace-nowrap">
              {pct}%
            </div>
          )}
        </div>
      </div>

      {/* CENTER SCANNING FRAME & ALIGNMENT GUIDES */}
      <div className="relative z-20 flex-1 flex flex-col items-center justify-center pointer-events-none my-auto">
        {mode === 'tag' ? (
          <div className="relative w-[84%] max-w-[290px] h-28 rounded-2xl border-2 transition-colors duration-200 flex items-center justify-center border-emerald-400/90 bg-slate-950/25 shadow-lg">
            <div className="absolute -top-1 -left-1 w-6 h-6 border-t-3 border-l-3 border-emerald-300 rounded-tl-xl" />
            <div className="absolute -top-1 -right-1 w-6 h-6 border-t-3 border-r-3 border-emerald-300 rounded-tr-xl" />
            <div className="absolute -bottom-1 -left-1 w-6 h-6 border-b-3 border-l-3 border-emerald-300 rounded-bl-xl" />
            <div className="absolute -bottom-1 -right-1 w-6 h-6 border-b-3 border-r-3 border-emerald-300 rounded-br-xl" />

            {/* Alignment center tick marks */}
            <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 border-t border-dashed border-emerald-400/35" />

            {liveTagDetected ? (
              <div className="bg-slate-950/95 border border-emerald-400 rounded-xl px-3 py-1.5 shadow-md flex items-center gap-2 z-10">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-sm font-mono font-bold text-emerald-200 tracking-[0.04em]">
                  {liveTagDetected}
                </span>
              </div>
            ) : (
              <span className="text-xs font-mono font-semibold text-emerald-200 bg-slate-950/85 px-3 py-1 rounded-md border border-emerald-700/80 z-10">
                Align Tag / Serial Badge
              </span>
            )}
          </div>
        ) : mode === 'universal' ? (
          <div
            className={`relative w-[90%] max-w-[360px] h-40 rounded-2xl border-2 transition-colors duration-200 flex flex-col items-center justify-center shadow-lg ${
              qualityReport?.isProperlyPositioned
                ? 'border-emerald-400/90 bg-emerald-950/10'
                : 'border-amber-400/85 bg-slate-950/15'
            }`}
          >
            {/* Corner alignment brackets */}
            <div className="absolute -top-1 -left-1 w-7 h-7 border-t-3 border-l-3 border-amber-300 rounded-tl-xl" />
            <div className="absolute -top-1 -right-1 w-7 h-7 border-t-3 border-r-3 border-amber-300 rounded-tr-xl" />
            <div className="absolute -bottom-1 -left-1 w-7 h-7 border-b-3 border-l-3 border-amber-300 rounded-bl-xl" />
            <div className="absolute -bottom-1 -right-1 w-7 h-7 border-b-3 border-r-3 border-amber-300 rounded-br-xl" />

            {/* Rule-of-thirds & center crosshair alignment guides */}
            <div className="absolute inset-y-2 left-1/3 border-l border-white/10" />
            <div className="absolute inset-y-2 right-1/3 border-r border-white/10" />
            <div className="absolute inset-x-2 top-1/2 -translate-y-1/2 border-t border-dashed border-amber-300/35" />

            {/* Live recognized numbers strip inside guide */}
            {liveDetectedNumbers.length > 0 ? (
              <div className="z-10 bg-slate-950/90 border border-amber-400/80 rounded-xl px-3 py-1.5 text-center max-w-[90%]">
                <span className="text-[10px] font-mono text-amber-300 block">Numbers Detected</span>
                <span className="text-sm font-mono font-bold text-white truncate block tabular-nums">
                  {liveDetectedNumbers.slice(0, 3).join(' · ')}
                </span>
              </div>
            ) : (
              <div className="z-10 flex items-center gap-1.5 bg-slate-950/85 border border-slate-700 px-3 py-1 rounded-md text-[11px] font-mono text-slate-200">
                <Crosshair className="w-3.5 h-3.5 text-amber-300" />
                <span>Frame Meter, Document, or Object</span>
              </div>
            )}
          </div>
        ) : (
          <div className="relative w-[92%] max-w-[340px] flex flex-col items-center">
            <div
              className={`relative w-full h-28 rounded-2xl border-2 transition-colors duration-200 flex items-center justify-center shadow-lg ${
                isReadingClear
                  ? 'border-emerald-400 bg-emerald-950/35'
                  : isDigitsIdentified
                  ? 'border-sky-400 bg-slate-950/40'
                  : qualityReport?.isProperlyPositioned
                  ? 'border-sky-400/80 bg-slate-950/25'
                  : 'border-slate-500/90 bg-slate-950/30'
              }`}
            >
              <div
                className={`absolute -top-1 -left-1 w-6 h-6 border-t-3 border-l-3 rounded-tl-xl transition-colors ${
                  isReadingClear ? 'border-emerald-300' : 'border-sky-400'
                }`}
              />
              <div
                className={`absolute -top-1 -right-1 w-6 h-6 border-t-3 border-r-3 rounded-tr-xl transition-colors ${
                  isReadingClear ? 'border-emerald-300' : 'border-sky-400'
                }`}
              />
              <div
                className={`absolute -bottom-1 -left-1 w-6 h-6 border-b-3 border-l-3 rounded-bl-xl transition-colors ${
                  isReadingClear ? 'border-emerald-300' : 'border-sky-400'
                }`}
              />
              <div
                className={`absolute -bottom-1 -right-1 w-6 h-6 border-b-3 border-r-3 rounded-br-xl transition-colors ${
                  isReadingClear ? 'border-emerald-300' : 'border-sky-400'
                }`}
              />

              {/* 5 Mechanical Wheel Alignment Slots */}
              <div className="flex items-center justify-center gap-1.5 sm:gap-2 z-10">
                {[0, 1, 2, 3, 4].map((i) => {
                  const digit = displayDigits && displayDigits[i] ? displayDigits[i] : null;
                  return (
                    <div
                      key={i}
                      className={`w-10 sm:w-11 h-14 rounded-lg flex items-center justify-center font-mono font-extrabold text-2xl sm:text-3xl transition-colors shadow-sm tabular-nums ${
                        digit !== null
                          ? isReadingClear
                            ? 'bg-emerald-500 text-slate-950 border-2 border-white'
                            : 'bg-white text-slate-950 border-2 border-sky-400'
                          : 'bg-slate-950/75 border border-slate-600/80 text-slate-400'
                      }`}
                    >
                      {digit !== null ? digit : '·'}
                    </div>
                  );
                })}
              </div>

              <div
                className={`absolute inset-x-2 top-1/2 -translate-y-1/2 h-0.5 transition-colors ${
                  isReadingClear ? 'bg-emerald-400/80' : 'bg-sky-400/50'
                }`}
              />
            </div>

            {isReadingClear && clearConfidenceCount > 0 && (
              <div className="w-full max-w-[240px] mt-1.5 bg-slate-950 rounded-full h-1.5 overflow-hidden border border-emerald-500">
                <div
                  className="bg-emerald-400 h-full transition-all duration-200"
                  style={{ width: `${Math.min(100, (clearConfidenceCount / 2) * 100)}%` }}
                />
              </div>
            )}

            {liveReadingValue !== null && liveReadingValue !== undefined && (
              <div
                className={`mt-1.5 flex items-center gap-2 rounded-lg px-3 py-1 shadow-md transition-colors ${
                  isReadingClear
                    ? 'bg-emerald-950 border border-emerald-400 text-emerald-100'
                    : 'bg-slate-950 border border-sky-400 text-sky-100'
                }`}
              >
                <Eye className={`w-3.5 h-3.5 ${isReadingClear ? 'text-emerald-400' : 'text-sky-400'}`} />
                <span className="font-mono text-xs font-bold tabular-nums">
                  {formatOdometerReading(liveReadingValue)} m³
                </span>
                <span className={`text-xs font-mono font-semibold tabular-nums ${isReadingClear ? 'text-emerald-300' : 'text-sky-300'}`}>
                  ({pct}%)
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM CONTROLS & REAL-TIME ALIGNMENT FEEDBACK */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-20 pointer-events-auto space-y-1.5"
      >
        {/* Real-Time Positioning & Quality Feedback Strip */}
        {qualityReport && (
          <div
            className={`mx-auto max-w-[350px] px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center justify-between gap-2 backdrop-blur-sm ${alignTone}`}
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              {qualityReport.guidanceCue === 'READY' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : qualityReport.guidanceCue === 'ADJUST_LIGHT' || qualityReport.guidanceCue === 'HOLD_STEADY' ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Move className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              )}
              <span className="truncate">{qualityReport.guidanceMessage}</span>
            </span>
            <span className="font-mono font-bold shrink-0 tabular-nums">
              Q:{qualityReport.qualityScore}%
            </span>
          </div>
        )}

        <div className="flex items-center justify-between px-1">
          {onToggleTorch ? (
            <button
              onClick={onToggleTorch}
              type="button"
              className={`min-w-[44px] min-h-[44px] rounded-full border flex items-center justify-center backdrop-blur-md transition cursor-pointer shadow-md active:scale-95 ${
                torchOn
                  ? 'bg-amber-400 border-amber-200 text-slate-950 shadow-amber-400/50'
                  : 'bg-slate-900/85 border-slate-700 text-slate-200 hover:bg-slate-800'
              }`}
              aria-label="Toggle Torch"
              title="Toggle Flashlight / Torch"
            >
              <Zap className="w-4 h-4 fill-current" />
            </button>
          ) : (
            <div className="w-11 h-11" />
          )}

          {onSetZoom && (
            <div className="flex items-center gap-1 bg-slate-950/85 backdrop-blur-md border border-slate-800 rounded-full p-1 shadow-md">
              {[1, 1.5, 2].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => onSetZoom(z)}
                  className={`min-h-[36px] px-3 rounded-full text-xs font-mono font-bold transition cursor-pointer whitespace-nowrap ${
                    zoom === z
                      ? 'bg-sky-500 text-slate-950 font-black'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {z}x
                </button>
              ))}
            </div>
          )}

          {onFlipCamera ? (
            <button
              onClick={onFlipCamera}
              type="button"
              className="min-w-[44px] min-h-[44px] rounded-full bg-slate-900/85 border border-slate-700 text-sky-400 hover:bg-slate-800 flex items-center justify-center transition cursor-pointer shadow-md active:scale-95"
              aria-label="Flip Camera"
              title="Switch Camera"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-11 h-11" />
          )}
        </div>
      </div>
    </div>
  );
};
