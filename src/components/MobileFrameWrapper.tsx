import React, { useEffect, useState } from 'react';
import { Wifi, BatteryMedium, Signal } from 'lucide-react';
import { isAppInstalledOnDevice, isMobileDevice } from '../services/installService';

interface MobileFrameWrapperProps {
  isMobileChassis: boolean;
  children: React.ReactNode;
}

export const MobileFrameWrapper: React.FC<MobileFrameWrapperProps> = ({
  isMobileChassis,
  children,
}) => {
  const [useNativeFullScreen, setUseNativeFullScreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return isAppInstalledOnDevice() || isMobileDevice() || window.innerWidth < 1024;
  });

  useEffect(() => {
    const evaluateViewport = () => {
      const shouldFillScreen =
        isAppInstalledOnDevice() || isMobileDevice() || window.innerWidth < 1024;
      setUseNativeFullScreen(shouldFillScreen);
    };

    evaluateViewport();
    window.addEventListener('resize', evaluateViewport);
    window.addEventListener('orientationchange', evaluateViewport);
    return () => {
      window.removeEventListener('resize', evaluateViewport);
      window.removeEventListener('orientationchange', evaluateViewport);
    };
  }, []);

  // Real mobile phones, tablets, foldables, landscape phones, and installed PWAs
  // ALWAYS render edge-to-edge full screen with consistent safe-area insets and zero fake bezel.
  if (useNativeFullScreen) {
    return (
      <div className="fixed inset-0 h-full w-full bg-slate-950 text-slate-200 flex flex-col overflow-hidden overscroll-none [overscroll-behavior:none] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <div className="flex-1 min-h-0 w-full flex flex-col bg-slate-950 relative overflow-hidden overscroll-none [overscroll-behavior:none]">
          {children}
        </div>
      </div>
    );
  }

  // Desktop expanded view
  if (!isMobileChassis) {
    return (
      <div className="fixed inset-0 h-full w-full bg-slate-950 text-slate-200 flex flex-col items-center justify-start overflow-hidden overscroll-none [overscroll-behavior:none]">
        <div className="w-full max-w-5xl h-full flex flex-col bg-slate-950 shadow-2xl overflow-hidden relative overscroll-none [overscroll-behavior:none]">
          {children}
        </div>
      </div>
    );
  }

  // Desktop-only mobile simulator bezel (strictly hidden on actual phones/tablets/installed PWAs)
  return (
    <div className="fixed inset-0 h-full w-full bg-slate-950 py-4 px-4 flex items-center justify-center overflow-hidden overscroll-none [overscroll-behavior:none]">
      <div className="w-[412px] max-w-full h-[min(840px,92dvh)] bg-slate-900 border-[10px] border-slate-800 rounded-[44px] shadow-[0_25px_70px_rgba(0,0,0,0.8)] overflow-hidden flex flex-col relative ring-1 ring-slate-700/80 overscroll-none [overscroll-behavior:none]">
        {/* Desktop Simulator Status Bar & Dynamic Island */}
        <div className="flex h-8 bg-slate-950 w-full items-center justify-between px-6 shrink-0 select-none border-b border-slate-900/50 touch-none">
          <span className="text-[11px] font-semibold text-slate-300 font-mono">09:41</span>
          <div className="w-24 h-4 bg-black rounded-full flex items-center justify-between px-2.5 shadow-inner">
            <div className="w-1.5 h-1.5 rounded-full bg-slate-800" />
            <div className="w-2 h-2 rounded-full bg-sky-950 border border-sky-500/40" />
          </div>
          <div className="flex items-center gap-1.5 text-slate-300">
            <Signal className="w-3 h-3 text-slate-300" />
            <Wifi className="w-3 h-3 text-slate-300" />
            <BatteryMedium className="w-3.5 h-3.5 text-emerald-400" />
          </div>
        </div>

        {/* Device Screen Content Container */}
        <div className="flex-1 min-h-0 flex flex-col bg-slate-950 relative overflow-hidden overscroll-none [overscroll-behavior:none]">
          {children}
        </div>
      </div>
    </div>
  );
};
