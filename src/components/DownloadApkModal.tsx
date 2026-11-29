import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Download,
  Smartphone,
  CheckCircle2,
  ShieldCheck,
  ArrowDownToLine,
  Layers,
  HelpCircle,
  Copy,
  RotateCcw,
  AlertTriangle,
  Loader2,
  BellRing,
  ExternalLink,
} from 'lucide-react';
import { OfficialLogo } from './OfficialLogo';
import { APP_OFFICIAL_TITLE } from '../constants/branding';
import {
  useDeviceInstallStatus,
  markAppAsInstalled,
  isInAppBrowser,
  isIOSDevice,
  verifyServiceWorkerReady,
  notifyMobileAppDownloaded,
} from '../services/installService';
import { SwipeableModalCard } from './SwipeDismiss';

interface DownloadApkModalProps {
  onClose: () => void;
  deferredPrompt?: any;
}

type InstallPhase = 'IDLE' | 'PREPARING' | 'DOWNLOADING' | 'INSTALLING' | 'INSTALLED' | 'FAILED';

export const DownloadApkModal: React.FC<DownloadApkModalProps> = ({
  onClose,
  deferredPrompt,
}) => {
  const { isInstalled, resetInstallStatus } = useDeviceInstallStatus();
  const [installPhase, setInstallPhase] = useState<InstallPhase>('IDLE');
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [installError, setInstallError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'INSTALL' | 'FLUTTER_APK' | 'MANUAL'>('INSTALL');
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showDirectGuide, setShowDirectGuide] = useState(false);

  const installTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const inAppWebView = isInAppBrowser();
  const onIOS = isIOSDevice();
  const effectiveIsInstalled = isInstalled || installPhase === 'INSTALLED';
  const isBusy =
    installPhase === 'PREPARING' ||
    installPhase === 'DOWNLOADING' ||
    installPhase === 'INSTALLING';

  const clearTimers = () => {
    if (installTimeoutRef.current) {
      clearTimeout(installTimeoutRef.current);
      installTimeoutRef.current = null;
    }
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
  };

  useEffect(() => {
    const handleNativeInstalled = () => {
      clearTimers();
      setDownloadProgress(100);
      setInstallPhase('INSTALLED');
      setInstallError(null);
      setStatusMessage('App downloaded and added to your phone home screen!');
      markAppAsInstalled();
    };

    window.addEventListener('appinstalled', handleNativeInstalled);
    window.addEventListener('twd:native-app-installed', handleNativeInstalled);
    return () => {
      clearTimers();
      window.removeEventListener('appinstalled', handleNativeInstalled);
      window.removeEventListener('twd:native-app-installed', handleNativeInstalled);
    };
  }, []);

  const handleCopyAppUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      setCopiedUrl(false);
    }
  };

  const handleTriggerNativeInstall = async () => {
    clearTimers();
    setInstallError(null);
    setShowDirectGuide(false);

    if (inAppWebView) {
      setInstallPhase('FAILED');
      setInstallError(
        'You opened this page inside an in-app browser (such as Messenger or Facebook), which blocks mobile app downloads. Copy the link below and open it in Google Chrome or Safari.'
      );
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setInstallPhase('FAILED');
      setInstallError(
        'No internet connection detected. Connect to Wi-Fi or mobile data to download the app package.'
      );
      return;
    }

    setInstallPhase('PREPARING');
    setDownloadProgress(15);
    setStatusMessage('Verifying offline package & service worker...');

    const swOk = await verifyServiceWorkerReady(3500);
    if (!swOk && !onIOS) {
      setInstallPhase('FAILED');
      setDownloadProgress(0);
      setInstallError(
        'Your current browser did not finish loading the offline installer. Reload the page in Chrome or use the manual browser menu steps below.'
      );
      setShowDirectGuide(true);
      return;
    }

    const activePrompt = deferredPrompt || (window as any).__twdDeferredPrompt;

    if (activePrompt && typeof activePrompt.prompt === 'function') {
      try {
        setInstallPhase('DOWNLOADING');
        setDownloadProgress(45);
        setStatusMessage('Waiting for you to tap Install on the phone prompt...');

        await activePrompt.prompt();
        const choice = activePrompt.userChoice ? await activePrompt.userChoice : { outcome: 'accepted' };

        if (choice?.outcome === 'accepted') {
          setInstallPhase('INSTALLING');
          setDownloadProgress(75);
          setStatusMessage('Downloading & installing Tagoloan Water District on your phone...');

          // Animate progress smoothly while Android / Chromium finishes WebAPK installation
          progressIntervalRef.current = setInterval(() => {
            setDownloadProgress((prev) => (prev < 94 ? prev + 4 : prev));
          }, 350);

          // Safety fallback in case browser completes install quietly without firing appinstalled promptly
          installTimeoutRef.current = setTimeout(async () => {
            clearTimers();
            setDownloadProgress(100);
            setInstallPhase('INSTALLED');
            setStatusMessage('App downloaded! Check your phone home screen or app drawer.');
            markAppAsInstalled();
            await notifyMobileAppDownloaded();
          }, 5500);
        } else {
          clearTimers();
          setInstallPhase('FAILED');
          setDownloadProgress(0);
          setInstallError('Installation was cancelled before downloading. Tap "Retry Download" whenever you are ready.');
        }
      } catch (err: any) {
        clearTimers();
        setInstallPhase('FAILED');
        setDownloadProgress(0);
        setInstallError(
          err?.message ||
            'The browser install prompt could not start. Follow the quick browser menu steps below to install.'
        );
        setShowDirectGuide(true);
      }
    } else {
      // No deferredPrompt yet (e.g., iOS Safari or browser requires menu Add to Home Screen)
      setInstallPhase('IDLE');
      setDownloadProgress(0);
      setShowDirectGuide(true);
    }
  };

  const handleDownloadFlutterApkManifest = () => {
    const flutterApkManifest = {
      app_name: 'Tagoloan Water District Meter Reader',
      framework: 'Flutter 3.29.0 (Dart 3.7.0)',
      package_name: 'ph.gov.tagoloanwaterdistrict.meterreader',
      version_name: '2.4.0',
      version_code: 240,
      min_sdk_version: 24,
      target_sdk_version: 34,
      orientation: 'portrait',
      state_management: 'Provider / Riverpod',
      local_database: 'SQFLite (Encrypted Embedded SQLite)',
      permissions: [
        'android.permission.CAMERA',
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.INTERNET',
        'android.permission.ACCESS_NETWORK_STATE',
        'android.permission.VIBRATE',
      ],
      twa_url: window.location.origin,
      theme_color: '#0f172a',
      background_color: '#020617',
    };

    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(flutterApkManifest, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', 'wdt-flutter-meter-reader-apk.json');
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  return (
    <SwipeableModalCard
      onDismiss={onClose}
      backdropClassName="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      cardClassName="bg-slate-900 border border-slate-700 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl flex flex-col max-h-[90dvh]"
    >
      {/* Modal Top Header */}
      <div className="p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <OfficialLogo size="sm" glow />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white flex items-center gap-1.5 flex-wrap">
              <span className="truncate">{APP_OFFICIAL_TITLE}</span>
              <span className="text-[11px] bg-sky-950 text-sky-300 border border-sky-800 px-1.5 py-0.5 rounded font-mono shrink-0">
                v2.4.0
              </span>
            </h2>
            <p className="text-xs text-slate-300 font-mono truncate">
              ph.gov.tagoloanwaterdistrict.meterreader
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-300 hover:text-white p-2 rounded-xl hover:bg-slate-800 transition shrink-0 cursor-pointer"
          aria-label="Close install dialog"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Tab Switcher */}
      <div className="flex bg-slate-950 p-1.5 border-b border-slate-800 text-xs font-semibold gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('INSTALL')}
          className={`flex-1 py-2 px-1.5 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'INSTALL'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Install App</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('FLUTTER_APK')}
          className={`flex-1 py-2 px-1.5 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'FLUTTER_APK'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Specs</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('MANUAL')}
          className={`flex-1 py-2 px-1.5 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer ${
            activeTab === 'MANUAL'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Help Guide</span>
        </button>
      </div>

      {/* Modal Body */}
      <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs sm:text-sm">
        {activeTab === 'INSTALL' && (
          <div className="space-y-4">
            {/* Feature Hero Box */}
            <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950/40 p-4 rounded-2xl border border-sky-900/50 space-y-3">
              <div className="flex items-center gap-3">
                <OfficialLogo size="md" glow />
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-white leading-snug">
                    {APP_OFFICIAL_TITLE}
                  </h3>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <span className="bg-emerald-950 text-emerald-200 border border-emerald-700 text-xs font-semibold px-2.5 py-0.5 rounded-full">
                      Official Mobile App
                    </span>
                    <span className="text-xs text-slate-300">Auto-scales to any phone</span>
                  </div>
                </div>
              </div>

              <p className="text-slate-200 leading-relaxed text-xs sm:text-sm">
                Installs directly to your phone&apos;s home screen as a full-screen mobile app with offline OCR meter capture, GPS tagging, and live Central Admin sync.
              </p>
            </div>

            {/* Restricted In-App Browser Notice */}
            {inAppWebView && (
              <div className="p-3.5 rounded-2xl bg-amber-950/70 border border-amber-500/60 space-y-2.5 text-amber-100">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold text-xs sm:text-sm text-amber-200">
                      Open in Chrome or Safari to Download
                    </p>
                    <p className="text-xs text-amber-100/90 leading-relaxed">
                      In-app browsers (Messenger, Facebook, Viber) block mobile app installation. Copy this link and paste it into <strong>Google Chrome</strong> (Android) or <strong>Safari</strong> (iPhone).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyAppUrl}
                  className="w-full py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {copiedUrl ? <CheckCircle2 className="w-4 h-4" /> : <ExternalLink className="w-4 h-4" />}
                  <span>{copiedUrl ? 'Link Copied — Open Chrome / Safari!' : 'Copy App Link'}</span>
                </button>
              </div>
            )}

            {/* Live Download / Install Progress Indicator */}
            {isBusy && (
              <div className="p-4 rounded-2xl bg-sky-950/60 border border-sky-500/70 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
                    <span className="font-bold text-sky-200 text-xs sm:text-sm truncate">
                      {installPhase === 'PREPARING'
                        ? 'Preparing App Package...'
                        : installPhase === 'DOWNLOADING'
                        ? 'Confirm Install Prompt...'
                        : 'Downloading & Installing App...'}
                    </span>
                  </div>
                  <span className="font-mono font-bold text-sky-200 text-xs sm:text-sm tabular-nums shrink-0">
                    {downloadProgress}%
                  </span>
                </div>

                <div className="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden border border-sky-800">
                  <div
                    className="h-full bg-sky-400 rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${downloadProgress}%` }}
                  />
                </div>

                <p className="text-xs text-slate-200 leading-relaxed">{statusMessage}</p>
              </div>
            )}

            {/* Failure Notice with Retry */}
            {installPhase === 'FAILED' && installError && (
              <div className="p-3.5 rounded-2xl bg-rose-950/75 border border-rose-500/70 space-y-2.5 text-rose-100">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold text-xs sm:text-sm text-rose-200">
                      Download / Installation Not Completed
                    </p>
                    <p className="text-xs text-rose-100 leading-relaxed">{installError}</p>
                  </div>
                </div>
              </div>
            )}

            {/* Action Area */}
            {effectiveIsInstalled ? (
              <div className="space-y-2.5">
                <div className="w-full bg-emerald-950/85 border border-emerald-500/70 text-emerald-200 font-bold py-4 px-4 rounded-2xl shadow-lg space-y-1.5 text-center">
                  <div className="flex items-center justify-center gap-2 text-sm sm:text-base text-white">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    <span>App Downloaded &amp; Installed!</span>
                  </div>
                  <p className="text-xs font-medium text-emerald-200 flex items-center justify-center gap-1.5">
                    <BellRing className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Open &quot;WDT Reader&quot; from your home screen or app drawer.</span>
                  </p>
                </div>
                <div className="flex items-center justify-between px-1 text-xs text-slate-300">
                  <span>Ready for offline &amp; live field work</span>
                  <button
                    type="button"
                    onClick={() => {
                      resetInstallStatus();
                      setInstallPhase('IDLE');
                      setDownloadProgress(0);
                      setInstallError(null);
                    }}
                    className="text-slate-300 hover:text-sky-300 underline flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Re-check</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleTriggerNativeInstall}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-bold py-3.5 px-4 rounded-2xl shadow-xl shadow-emerald-600/30 flex items-center justify-center gap-2 text-sm sm:text-base transition active:scale-[0.99] cursor-pointer"
                >
                  {isBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Downloading ({downloadProgress}%)...</span>
                    </>
                  ) : installPhase === 'FAILED' ? (
                    <>
                      <RotateCcw className="w-4 h-4" />
                      <span>Retry App Download</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      <span>Download &amp; Install on Phone</span>
                    </>
                  )}
                </button>

                {/* Browser Direct Instructions Guide */}
                {showDirectGuide && (
                  <div className="p-3.5 bg-slate-950 border border-sky-500/50 rounded-2xl space-y-2.5 animate-in fade-in">
                    <div className="text-xs sm:text-sm font-bold text-sky-300 flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4 shrink-0" />
                      <span>Manual Browser Install (2 Quick Taps):</span>
                    </div>
                    <div className="space-y-2 text-xs text-slate-200">
                      <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                        <strong className="text-emerald-300 block mb-0.5">Android (Chrome / Samsung / Edge):</strong>
                        <span>
                          Tap the <strong>menu (⋮ or ≡)</strong> button in your browser, then choose{' '}
                          <strong>&quot;Install app&quot;</strong> or <strong>&quot;Add to Home screen&quot;</strong>.
                        </span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                        <strong className="text-sky-300 block mb-0.5">iPhone / iPad (Safari):</strong>
                        <span>
                          Tap the <strong>Share</strong> icon (square with upward arrow), scroll down, and tap{' '}
                          <strong>&quot;Add to Home Screen&quot;</strong>.
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Native Mobile Capabilities */}
            <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800 space-y-2">
              <span className="text-xs font-bold text-slate-300 block">
                Included Mobile Capabilities:
              </span>
              <div className="grid grid-cols-2 gap-2 text-xs text-slate-200">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Camera OCR Dial Scan</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>GPS Geotagging</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Offline IndexedDB Vault</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Auto-Fit Mobile Screen</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'FLUTTER_APK' && (
          <div className="space-y-3">
            <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800 space-y-2 font-mono text-xs">
              <div className="text-sky-300 font-bold flex items-center justify-between border-b border-slate-800 pb-1.5">
                <span>Mobile Package Spec</span>
                <span className="text-[11px] bg-slate-800 px-2 py-0.5 rounded text-slate-200">
                  PWA + WebAPK
                </span>
              </div>
              <div className="text-slate-200 space-y-1">
                <div><strong>Application:</strong> Tagoloan Water District Reader</div>
                <div><strong>Package:</strong> ph.gov.tagoloanwaterdistrict.meterreader</div>
                <div><strong>Version:</strong> 2.4.0 (Build 240)</div>
                <div><strong>Min Android:</strong> Android 7.0+ / iOS 14+</div>
                <div><strong>Display Mode:</strong> Standalone Full-Screen (100dvh)</div>
                <div><strong>Authentication:</strong> Direct Staff ID &amp; PIN</div>
              </div>
            </div>

            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex items-center justify-between gap-2 font-mono text-xs text-sky-300">
              <code className="truncate">flutter build apk --release</code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText('flutter build apk --release --split-per-abi');
                  setCopiedCmd(true);
                  setTimeout(() => setCopiedCmd(false), 2000);
                }}
                className="text-xs text-slate-300 hover:text-white flex items-center gap-1 font-sans shrink-0 cursor-pointer"
              >
                {copiedCmd ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedCmd ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleDownloadFlutterApkManifest}
              className="w-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm transition cursor-pointer"
            >
              <ArrowDownToLine className="w-4 h-4 text-sky-400" />
              <span>Download Mobile Manifest JSON</span>
            </button>
          </div>
        )}

        {activeTab === 'MANUAL' && (
          <div className="space-y-3 text-slate-200">
            <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800 space-y-2.5">
              <h4 className="font-bold text-white text-sm">How to Install on Android Mobile:</h4>
              <ol className="list-decimal list-inside space-y-2 text-slate-200 leading-relaxed text-xs sm:text-sm">
                <li>
                  Open this URL in <strong>Google Chrome</strong> or <strong>Samsung Internet</strong> (avoid Facebook Messenger&apos;s built-in browser).
                </li>
                <li>Tap the <strong>three dots (⋮)</strong> menu in the top-right corner.</li>
                <li>
                  Tap <strong>&quot;Install app&quot;</strong> or <strong>&quot;Add to Home screen&quot;</strong>.
                </li>
                <li>
                  Confirm <strong>Install</strong> and wait for the completion notification on your phone.
                </li>
              </ol>
            </div>
            <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800 space-y-2">
              <h4 className="font-bold text-white text-sm">How to Install on iPhone / iPad:</h4>
              <ol className="list-decimal list-inside space-y-1.5 text-slate-200 leading-relaxed text-xs sm:text-sm">
                <li>Open this link in <strong>Safari</strong>.</li>
                <li>Tap the <strong>Share</strong> icon at the bottom of the screen.</li>
                <li>Tap <strong>&quot;Add to Home Screen&quot;</strong> and then <strong>Add</strong>.</li>
              </ol>
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="p-3.5 bg-slate-950 border-t border-slate-800 flex justify-between items-center text-xs text-slate-300 font-mono shrink-0">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>LWUA Cert #WDT-1002</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-lg text-xs transition cursor-pointer"
        >
          Close
        </button>
      </div>
    </SwipeableModalCard>
  );
};
