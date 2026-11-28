/*
 * From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/spicy-wolverine-85
 * MIT License, Copyright (c) Nawsome
 */
import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { ActiveScreen } from '../types';
import { OfficialLogo } from './OfficialLogo';

export interface LoadingProcessInfo {
  type: 'module_transition' | 'batch_sync' | 'save_reading' | 'ocr_scan' | 'reset_database' | 'login' | 'logout';
  targetModule?: ActiveScreen;
  title: string;
  subtitle: string;
  steps?: string[];
  durationMs?: number;
  metadata?: Record<string, any>;
}

interface MobileLoaderProps {
  visible?: boolean;
  processInfo?: LoadingProcessInfo | null;
  onFinished?: () => void;
  inline?: boolean;
  className?: string;
}

export const MobileLoader: React.FC<MobileLoaderProps> = ({
  visible = true,
  processInfo = null,
  onFinished,
  inline = false,
  className = '',
}) => {
  const [progress, setProgress] = useState<number>(30);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (!visible || !processInfo) return;

    setProgress(30);
    const duration = Math.min(processInfo.durationMs || 200, 400);

    const progressTimer = setInterval(() => {
      setProgress((prev: number) => (prev < 90 ? prev + 30 : prev));
    }, duration / 3);

    const finishTimer = setTimeout(() => {
      setProgress(100);
      setTimeout(() => {
        if (onFinished) {
          onFinished();
        }
      }, 30);
    }, duration);

    return () => {
      clearInterval(progressTimer);
      clearTimeout(finishTimer);
    };
  }, [visible, processInfo, onFinished]);

  const loaderGraphic = (
    <div className="inline-flex items-center justify-center rounded-2xl bg-white/95 px-6 py-4 shadow-lg border border-slate-200/80">
      <div className="twd-uiverse-loader" aria-hidden="true">
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__ball" />
      </div>
    </div>
  );

  if (inline) {
    if (!visible) return null;
    return (
      <div
        className={`inline-flex items-center justify-center ${className}`}
        role="status"
        aria-label="Loading"
      >
        {loaderGraphic}
      </div>
    );
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="mobile-loader-overlay"
          role="dialog"
          aria-modal="true"
          aria-busy="true"
          aria-label={processInfo?.title || 'Loading'}
          initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: shouldReduceMotion ? 0 : 0.14 }}
          className={`absolute inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 select-none pointer-events-auto ${className}`}
          onClick={(e) => e.stopPropagation()}
        >
          <motion.div
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 4 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-xs bg-slate-900/95 border border-slate-700/80 rounded-2xl p-5 shadow-2xl space-y-3.5 text-center"
          >
            {/* Official Logo & Uiverse Bouncing-Bar Loader */}
            <div className="flex flex-col items-center justify-center gap-3 py-1">
              <OfficialLogo size="sm" />
              {loaderGraphic}
            </div>

            {/* Process Title & Subtitle */}
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#e2e8f0] tracking-[0.005em]">
                {processInfo?.title || 'Loading...'}
              </h2>
              {processInfo?.subtitle && (
                <p className="text-xs text-slate-300 font-mono truncate px-1">
                  {processInfo.subtitle}
                </p>
              )}
            </div>

            {/* Progress State Bar & Percentage */}
            <div className="space-y-1.5">
              <div className="w-full bg-slate-800/90 h-1.5 rounded-full overflow-hidden">
                <motion.div
                  className="h-full w-full origin-left bg-sky-500 rounded-full"
                  animate={{ scaleX: progress / 100 }}
                  transition={{ duration: shouldReduceMotion ? 0 : 0.15, ease: 'easeOut' }}
                />
              </div>
              <div className="text-xs font-mono font-semibold text-sky-300 tabular-nums">
                {progress}%
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default MobileLoader;
