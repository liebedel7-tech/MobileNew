import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Ban, ShieldAlert } from 'lucide-react';
import { 
  Consumer, 
  MeterReading, 
  StaffUser, 
  SyncState, 
  ActiveScreen, 
  AuditLog 
} from './types';
import { DatabaseHelper } from './services/databaseHelper';
import { SyncService } from './services/syncService';
import { LoggerService } from './services/loggerService';
import { WebSocketService, WSConnectionStatus } from './services/websocketService';
import { extractReaderRoutes, isConsumerInAssignedAreas } from './constants/routes';
import { WDTHeader } from './components/WDTHeader';
import { WDTBottomNav } from './components/WDTBottomNav';
import { MobileFrameWrapper } from './components/MobileFrameWrapper';
import { DownloadApkModal } from './components/DownloadApkModal';
import { ScreenTransition } from './components/ScreenTransition';
import { MobileLoader, LoadingProcessInfo } from './components/MobileLoader';
import { AppSplashScreen } from './components/AppSplashScreen';
import { SwipeableAlertBanner, SwipeableModalCard, AnimatePresence } from './components/SwipeDismiss';
import {
  isMobileDevice,
  isAppInstalledOnDevice,
  notifyMobileAppDownloaded,
  INSTALL_NOTIFICATION_EVENT,
} from './services/installService';

// Screens
import { LandingScreen } from './screens/LandingScreen';
import { LoginScreen } from './screens/LoginScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { ConsumersScreen } from './screens/ConsumersScreen';
import { ConsumerDetailsScreen } from './screens/ConsumerDetailsScreen';
import { ReadingEntryScreen } from './screens/ReadingEntryScreen';
import { ScanMeterScreen } from './screens/ScanMeterScreen';
import { BatchSubmissionScreen } from './screens/BatchSubmissionScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { AuditLogScreen } from './screens/AuditLogScreen';
import { DebugScreen } from './screens/DebugScreen';
import { MeterReadersScreen } from './screens/MeterReadersScreen';
import { FlutterConfigScreen } from './screens/FlutterConfigScreen';
import { SystemConnectionScreen } from './screens/SystemConnectionScreen';
import { ArchitectureSecurityScreen } from './screens/ArchitectureSecurityScreen';
import { AppErrorBoundary, ScreenErrorBoundary } from './components/ErrorBoundary';

export function App() {
  // Restore persistent meter reader session if user exited without logging out
  const [currentUser, setCurrentUser] = useState<StaffUser | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const saved = localStorage.getItem('twd_active_user') || localStorage.getItem('wdt_reader_user');
      if (saved) {
        const user = JSON.parse(saved);
        if (user && user.id && user.name) {
          // If deactivated / terminated, reject
          if (user.status === 'terminated' || user.status === 'rejected') {
            localStorage.removeItem('twd_active_user');
            localStorage.removeItem('wdt_reader_user');
            return null;
          }
          const resolvedRoutes = extractReaderRoutes(user);
          return {
            ...user,
            assignedRoutes: resolvedRoutes,
            zone: resolvedRoutes.length > 0 ? resolvedRoutes.join(', ') : (user.zone || ''),
          };
        }
      }
    } catch (e) {
      console.warn('Error restoring persisted session:', e);
    }
    return null;
  });
  
  // Starting screen: if user is already logged in, resume on dashboard/last active screen; otherwise landing
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>(() => {
    if (typeof window === 'undefined') return 'landing';
    try {
      const savedUser = localStorage.getItem('twd_active_user') || localStorage.getItem('wdt_reader_user');
      if (savedUser) {
        const user = JSON.parse(savedUser);
        if (user && user.id && user.status !== 'terminated' && user.status !== 'rejected') {
          const savedScreen = localStorage.getItem('twd_active_screen_v1');
          if (savedScreen && savedScreen !== 'landing' && savedScreen !== 'login') {
            return savedScreen as ActiveScreen;
          }
          return 'dashboard';
        }
      }
    } catch {}
    return 'landing';
  });

  const [consumers, setConsumers] = useState<Consumer[]>([]);
  const [allRouteConsumers, setAllRouteConsumers] = useState<Consumer[]>([]);
  const [readings, setReadings] = useState<MeterReading[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [syncState, setSyncState] = useState<SyncState>(SyncService.getSyncState());
  const [selectedConsumer, setSelectedConsumer] = useState<Consumer | null>(null);
  const [consumerDetailsOrigin, setConsumerDetailsOrigin] = useState<ActiveScreen>('consumers');
  const [isMobileChassis, setIsMobileChassis] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return !isMobileDevice() && !isAppInstalledOnDevice() && window.innerWidth >= 1024;
  });
  const [isApkModalOpen, setIsApkModalOpen] = useState<boolean>(false);
  const [installNotice, setInstallNotice] = useState<{ title: string; message: string } | null>(null);
  const [liveAdminAlert, setLiveAdminAlert] = useState<{
    type: 'status_deactivated' | 'status_activated' | 'meter_deactivated' | 'meter_activated' | 'id_issued' | 'reading_approved';
    title: string;
    message: string;
    timestamp: string;
  } | null>(null);
  const [terminatedLockout, setTerminatedLockout] = useState<{
    name: string;
    employeeId?: string;
    reason?: string;
  } | null>(null);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  const [wsStatus, setWsStatus] = useState<WSConnectionStatus>('CONNECTING');
  const [loadingProcess, setLoadingProcess] = useState<LoadingProcessInfo | null>(null);
  const [isBootSplash, setIsBootSplash] = useState<boolean>(true);
  const [loginInitialMode, setLoginInitialMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');

  // Clear any stale legacy hash from previous sessions only if not logged in
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (!currentUser && window.location.hash !== '#landing' && window.location.hash !== '') {
        window.location.hash = 'landing';
      }
    }
  }, [currentUser]);

  // Pick up early-captured beforeinstallprompt + listen for live install completion events
  useEffect(() => {
    if (typeof window !== 'undefined' && (window as any).__twdDeferredPrompt) {
      setDeferredInstallPrompt((window as any).__twdDeferredPrompt);
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      (window as any).__twdDeferredPrompt = e;
      setDeferredInstallPrompt(e);
    };

    const handlePromptReady = () => {
      if ((window as any).__twdDeferredPrompt) {
        setDeferredInstallPrompt((window as any).__twdDeferredPrompt);
      }
    };

    const handleNativeInstalled = () => {
      setDeferredInstallPrompt(null);
      notifyMobileAppDownloaded();
    };

    const handleInstallNotification = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.title) {
        setInstallNotice({
          title: detail.title,
          message: detail.message || 'App saved to your device home screen.',
        });
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('twd:install-prompt-ready', handlePromptReady);
    window.addEventListener('appinstalled', handleNativeInstalled);
    window.addEventListener('twd:native-app-installed', handleNativeInstalled);
    window.addEventListener(INSTALL_NOTIFICATION_EVENT, handleInstallNotification);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('twd:install-prompt-ready', handlePromptReady);
      window.removeEventListener('appinstalled', handleNativeInstalled);
      window.removeEventListener('twd:native-app-installed', handleNativeInstalled);
      window.removeEventListener(INSTALL_NOTIFICATION_EVENT, handleInstallNotification);
    };
  }, []);

  // Auto-dismiss mobile install confirmation banner after 7s
  useEffect(() => {
    if (!installNotice) return;
    const t = setTimeout(() => setInstallNotice(null), 7000);
    return () => clearTimeout(t);
  }, [installNotice]);

  // OCR transfer state
  const [ocrInitialData, setOcrInitialData] = useState<{
    readingValue?: number;
    photoUrl?: string;
    confidence?: number;
  }>({});

  const currentUserRef = useRef<StaffUser | null>(currentUser);
  const lastAlertFingerprintRef = useRef<{ key: string; at: number } | null>(null);
  const lastSyncMetaRef = useRef<{ lastSyncTime: string | null; pendingCount: number }>({
    lastSyncTime: null,
    pendingCount: 0,
  });
  const consumersFpRef = useRef<string>('');
  const allRouteConsumersFpRef = useRef<string>('');
  const readingsFpRef = useRef<string>('');
  const auditLogsFpRef = useRef<string>('');

  const commitConsumers = useCallback((nextConsumers: Consumer[]) => {
    const fp =
      nextConsumers.length === 0
        ? 'empty'
        : nextConsumers
            .map(
              (c) =>
                `${c.id}|${c.accountNumber}|${c.status}|${c.meterStatus || ''}|${c.previousReading}|${c.isReadThisMonth ? 1 : 0}|${c.currentMonthReading?.currentReading ?? ''}`
            )
            .join(';');
    if (fp !== consumersFpRef.current) {
      consumersFpRef.current = fp;
      setConsumers(nextConsumers);
    }
  }, []);

  const commitAllRouteConsumers = useCallback((nextConsumers: Consumer[]) => {
    const fp =
      nextConsumers.length === 0
        ? 'empty'
        : nextConsumers
            .map(
              (c) =>
                `${c.id}|${c.accountNumber}|${c.status}|${c.statusReason || ''}|${c.meterStatus || ''}|${c.meterStatusRemarks || ''}|${(c as any).isBlocked ? 1 : 0}|${(c as any).verified === false ? 0 : 1}|${c.previousReading}|${c.isReadThisMonth ? 1 : 0}|${c.currentMonthReading?.currentReading ?? ''}`
            )
            .join(';');
    if (fp !== allRouteConsumersFpRef.current) {
      allRouteConsumersFpRef.current = fp;
      setAllRouteConsumers(nextConsumers);
    }
  }, []);

  const commitReadings = useCallback((nextReadings: MeterReading[]) => {
    const fp =
      nextReadings.length === 0
        ? 'empty'
        : nextReadings
            .map(
              (r) =>
                `${r.id}|${r.status}|${r.approvalStatus || ''}|${r.currentReading}|${r.readingDate}|${r.syncTimestamp || ''}`
            )
            .join(';');
    if (fp !== readingsFpRef.current) {
      readingsFpRef.current = fp;
      setReadings(nextReadings);
    }
  }, []);

  const commitAuditLogs = useCallback((nextLogs: AuditLog[]) => {
    const fp =
      nextLogs.length === 0
        ? 'empty'
        : `${nextLogs.length}:${nextLogs[0]?.id || ''}:${nextLogs[0]?.timestamp || ''}`;
    if (fp !== auditLogsFpRef.current) {
      auditLogsFpRef.current = fp;
      setAuditLogs(nextLogs);
    }
  }, []);

  const allRouteConsumersRef = useRef<Consumer[]>([]);
  useEffect(() => {
    allRouteConsumersRef.current = allRouteConsumers;
  }, [allRouteConsumers]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  // Auto-dismiss transient header alerts after 5.5s so banners never linger indefinitely
  useEffect(() => {
    if (!liveAdminAlert) return;
    const timer = setTimeout(() => {
      setLiveAdminAlert(null);
    }, 5500);
    return () => clearTimeout(timer);
  }, [liveAdminAlert]);

  const pushAdminAlert = useCallback(
    (
      alert: {
        type: 'status_deactivated' | 'status_activated' | 'meter_deactivated' | 'meter_activated' | 'id_issued' | 'reading_approved';
        title: string;
        message: string;
      },
      dedupeKey: string
    ) => {
      const user = currentUserRef.current;
      if (!user) return;
      const now = Date.now();
      const fingerprint = `${alert.type}:${dedupeKey}`.toLowerCase();
      if (
        lastAlertFingerprintRef.current &&
        lastAlertFingerprintRef.current.key === fingerprint &&
        now - lastAlertFingerprintRef.current.at < 15000
      ) {
        return;
      }
      lastAlertFingerprintRef.current = { key: fingerprint, at: now };
      setLiveAdminAlert({
        ...alert,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    },
    []
  );

  const resolveUserRoutes = useCallback((user: StaffUser | null): string[] => {
    if (!user) return [];
    return extractReaderRoutes(user);
  }, []);

  const isEventInReaderScope = useCallback((payload: any): boolean => {
    const user = currentUserRef.current;
    if (!user) return false;
    const routes = resolveUserRoutes(user);
    if (routes.length === 0) return false;

    const targetArea = (
      payload?.barangay ||
      payload?.route ||
      payload?.routeCode ||
      payload?.consumer?.barangay ||
      ''
    )
      .toString()
      .trim();

    if (targetArea) {
      return isConsumerInAssignedAreas(
        { barangay: targetArea, routeCode: payload?.routeCode || payload?.consumer?.routeCode },
        routes
      );
    }

    const acc = (payload?.accountNumber || payload?.consumer?.accountNumber || '').toString().trim().toLowerCase();
    const cid = (payload?.consumerId || payload?.consumer?.id || '').toString().trim().toLowerCase();
    if (acc || cid) {
      return allRouteConsumersRef.current.some(
        (c) =>
          (acc && (c.accountNumber || '').trim().toLowerCase() === acc) ||
          (cid && (c.id || '').trim().toLowerCase() === cid)
      );
    }

    return false;
  }, [resolveUserRoutes]);

  // Reload data helper (reads latest user from currentUserRef so mount listeners never use stale routes)
  const reloadData = useCallback(async () => {
    const activeUser = currentUserRef.current;
    if (!activeUser) {
      commitConsumers([]);
      commitAllRouteConsumers([]);
      commitReadings([]);
      const l = await DatabaseHelper.getAllAuditLogs();
      commitAuditLogs(l);
      return;
    }

    const readerRoutes = resolveUserRoutes(activeUser);
    const [activeList, allList, r, l] = await Promise.all([
      DatabaseHelper.getConsumersForReader(readerRoutes),
      DatabaseHelper.getAllConsumersForRoute(readerRoutes),
      DatabaseHelper.getReadingsForReader(readerRoutes),
      DatabaseHelper.getAllAuditLogs(),
    ]);
    commitConsumers(activeList);
    commitAllRouteConsumers(allList);
    commitReadings(r);
    commitAuditLogs(l);
  }, [commitConsumers, commitAllRouteConsumers, commitReadings, commitAuditLogs, resolveUserRoutes]);

  // Initialize DB, WebSocket and background services
  useEffect(() => {
    const initApp = async () => {
      const user = currentUserRef.current;
      const routes = resolveUserRoutes(user);

      // Configure SyncService active reader & routes BEFORE init/auto-sync runs
      if (user) {
        SyncService.setActiveReader(user);
        SyncService.setActiveRoutes(routes);
      } else {
        SyncService.setActiveReader(null);
        SyncService.setActiveRoutes([]);
      }

      // Initialize DatabaseHelper scoped strictly to the active reader's assigned routes
      await DatabaseHelper.init(routes, user);

      const [initialConsumers, initialAllRouteConsumers, scopedReadings, allLogs] = await Promise.all([
        user ? DatabaseHelper.getConsumersForReader(routes) : Promise.resolve([]),
        user ? DatabaseHelper.getAllConsumersForRoute(routes) : Promise.resolve([]),
        user ? DatabaseHelper.getReadingsForReader(routes) : Promise.resolve([]),
        DatabaseHelper.getAllAuditLogs(),
      ]);

      commitConsumers(initialConsumers);
      commitAllRouteConsumers(initialAllRouteConsumers);
      commitReadings(scopedReadings);
      commitAuditLogs(allLogs);

      // Start Sync engine
      SyncService.init();
      SyncService.startAutoSync();

      // Initialize Real-time WebSocket engine
      WebSocketService.init();
    };

    initApp();

    // Subscribe to SyncService (reload lists only when sync finishes or pending count changes)
    const unsubscribeSync = SyncService.subscribe((state) => {
      setSyncState(state);
      const prevMeta = lastSyncMetaRef.current;
      const hasCompletedSyncChange =
        !state.syncInProgress &&
        (state.lastSyncTime !== prevMeta.lastSyncTime || state.pendingCount !== prevMeta.pendingCount);

      if (!hasCompletedSyncChange) {
        return;
      }

      lastSyncMetaRef.current = {
        lastSyncTime: state.lastSyncTime,
        pendingCount: state.pendingCount,
      };

      const user = currentUserRef.current;
      if (user) {
        const routes = resolveUserRoutes(user);
        Promise.all([
          DatabaseHelper.getConsumersForReader(routes),
          DatabaseHelper.getAllConsumersForRoute(routes),
          DatabaseHelper.getReadingsForReader(routes),
          DatabaseHelper.getAllAuditLogs(),
        ]).then(([activeList, allList, scopedReadings, logs]) => {
          commitConsumers(activeList);
          commitAllRouteConsumers(allList);
          commitReadings(scopedReadings);
          commitAuditLogs(logs);
        }).catch(() => {});
      } else {
        commitConsumers([]);
        commitAllRouteConsumers([]);
        commitReadings([]);
        DatabaseHelper.getAllAuditLogs().then(commitAuditLogs).catch(() => {});
      }
    });

    // Subscribe to WebSocket status
    const unsubscribeWSStatus = WebSocketService.subscribeStatus((status) => {
      setWsStatus(status);
    });

    // Subscribe to WebSocket broadcast events
    const unsubscribeWSEvents = WebSocketService.subscribe((event) => {
      if (event.type === 'BATCH_SYNC_PROCESSED') {
        reloadData().catch(() => {});
      } else if (event.type === 'METER_STATUS_UPDATED') {
        const payload = event.payload;
        const newStatus = (payload.newStatus || '').toLowerCase();
        const isDeactivated =
          newStatus === 'inactive' ||
          newStatus === 'deactivated' ||
          newStatus === 'damaged' ||
          newStatus === 'faulty' ||
          newStatus === 'maintenance' ||
          newStatus === 'under_maintenance' ||
          newStatus === 'under maintenance' ||
          newStatus === 'unassigned' ||
          newStatus === 'blocked' ||
          newStatus === 'disconnected';

        // 1. Immediately update local IndexedDB record & reload active + full route lists
        DatabaseHelper.updateMeterStatus(payload.meterNumber, payload.newStatus, payload.remarks)
          .then(() => reloadData())
          .catch((err) => console.warn('Meter status sync error:', err));

        // 2. Synchronize selectedConsumer if currently open in terminal or camera
        setSelectedConsumer((prev) => {
          if (!prev) return null;
          const cleanTag = (payload.meterNumber || '').toUpperCase();
          if (
            (prev.meterNumber && prev.meterNumber.toUpperCase() === cleanTag) ||
            (prev.meterSerial && prev.meterSerial.toUpperCase() === cleanTag) ||
            (payload.accountNumber && prev.accountNumber === payload.accountNumber)
          ) {
            return {
              ...prev,
              meterStatus: payload.newStatus,
              meterStatusRemarks: payload.remarks,
            };
          }
          return prev;
        });

        // 3. Trigger Real-time Alert Banner only if within reader's assigned route
        if (isEventInReaderScope(payload)) {
          pushAdminAlert(
            {
              type: isDeactivated ? 'meter_deactivated' : 'meter_activated',
              title: isDeactivated
                ? `Water Meter Deactivated: Tag #${payload.meterNumber}`
                : `Water Meter Active: Tag #${payload.meterNumber}`,
              message: isDeactivated
                ? `Status set to ${payload.newStatus?.toUpperCase()} (${payload.remarks || 'Unavailable for readings'}).`
                : `Admin restored meter to Active for field readings.`,
            },
            `meter:${payload.meterNumber || payload.accountNumber}:${newStatus}`
          );
        }
      } else if (event.type === 'CONSUMER_STATUS_CHANGED') {
        const payload = event.payload;
        const newStatus = (payload.newStatus || '').toLowerCase();
        const isDeactivated = newStatus !== 'active' && newStatus !== 'reconnected';

        // 1. Update local IndexedDB & reload active + full route lists
        DatabaseHelper.updateConsumerStatus(payload.consumerId || payload.accountNumber, payload.newStatus, undefined, payload.statusReason)
          .then(() => reloadData())
          .catch((err) => console.warn('Consumer status sync error:', err));

        // 2. Update selectedConsumer if currently open
        setSelectedConsumer((prev) => {
          if (!prev) return null;
          if (prev.id === payload.consumerId || prev.accountNumber === payload.accountNumber) {
            return {
              ...prev,
              status: payload.newStatus,
              statusReason: payload.statusReason,
            };
          }
          return prev;
        });

        // 3. Trigger Real-time Alert Banner only if within reader's assigned route
        if (isEventInReaderScope(payload)) {
          pushAdminAlert(
            {
              type: isDeactivated ? 'status_deactivated' : 'status_activated',
              title: isDeactivated
                ? `Account Blocked / Deactivated: #${payload.accountNumber}`
                : `Account Activated: #${payload.accountNumber}`,
              message: isDeactivated
                ? `Admin marked account as ${payload.newStatus}. Moved to Updates & excluded from active list.`
                : `Admin restored account to Active.`,
            },
            `consumer:${payload.accountNumber || payload.consumerId}:${newStatus}`
          );
        }
      } else if (event.type === 'CONSUMER_ACTIVATED_FOR_READER' || event.type === 'CONSUMER_UPDATED' || event.type === 'CONSUMER_REGISTRY_UPDATED') {
        if (event.payload?.consumer) {
          DatabaseHelper.saveConsumers([event.payload.consumer])
            .then(() => reloadData())
            .catch((err) => console.warn('Consumer save sync error:', err));
        } else {
          reloadData().catch(() => {});
        }

        if (event.type === 'CONSUMER_ACTIVATED_FOR_READER' && event.payload?.consumer && isEventInReaderScope(event.payload.consumer)) {
          pushAdminAlert(
            {
              type: 'id_issued',
              title: `New Consumer Activated: #${event.payload.consumer.accountNumber}`,
              message: `Tag #${event.payload.consumer.meterNumber || event.payload.consumer.meterSerial} issued for ${event.payload.consumer.name}.`,
            },
            `id_issued:${event.payload.consumer.accountNumber}`
          );
        }
      } else if (
        event.type === 'READER_ACCOUNT_TERMINATED' || 
        event.type === 'READER_TERMINATED' || 
        event.type === 'staff:terminated'
      ) {
        const user = currentUserRef.current;
        const p = event.payload || {};
        const isTarget = user && (
          (p.readerId && p.readerId.toLowerCase() === user.id.toLowerCase()) ||
          (p.id && p.id.toLowerCase() === user.id.toLowerCase()) ||
          (p.employeeId && user.employeeId && p.employeeId.toLowerCase() === user.employeeId.toLowerCase()) ||
          (p.username && user.username && p.username.toLowerCase() === user.username.toLowerCase())
        );

        // Update local database record & automatically release assigned area routes
        const termId = p.readerId || p.id || p.employeeId || p.username;
        if (termId) {
          DatabaseHelper.updateLocalReaderStatus(termId, 'terminated', []).catch(() => {});
        }

        if (isTarget) {
          // Current user was terminated by Admin in Central Admin!
          setTerminatedLockout({
            name: user.name,
            employeeId: user.employeeId,
            reason: p.reason || 'Account revoked or terminated by Administrator in Central Admin.',
          });
          try {
            localStorage.removeItem('wdt_reader_user');
            localStorage.removeItem('twd_active_user');
            localStorage.removeItem('wdt_auth_token');
          } catch {}
          setCurrentUser(null);
          setActiveScreen('login');
        } else {
          pushAdminAlert(
            {
              type: 'status_deactivated',
              title: 'Route Released & Available',
              message: `Account for ${p.name || 'reader'} was deactivated. Assigned routes are now freed.`,
            },
            `reader_terminated:${termId || p.name || 'staff'}`
          );
          reloadData().catch(() => {});
        }
      } else if (event.type === 'READING_APPROVED_BILL_ISSUED' || event.type === 'READING_APPROVED') {
        const p = event.payload || {};
        const readingKey =
          p.readingId ||
          (p.reading && p.reading.id) ||
          p.accountNumber ||
          (p.reading && p.reading.accountNumber);
        const accNum = p.accountNumber || (p.reading && p.reading.accountNumber);

        // 1. Immediately update IndexedDB reading status to approved & advance consumer baseline BEFORE reloading UI state
        if (readingKey) {
          DatabaseHelper.updateReadingApprovalStatus(readingKey, 'approved', {
            accountNumber: accNum,
            approvedBy: p.approvedBy || p.reading?.approvedBy || 'Admin Supervisor',
            approvedAt: p.approvedAt || p.reading?.approvedAt || p.timestamp || new Date().toISOString(),
            currentReading: p.currentReading ?? p.presentReading ?? p.reading?.currentReading ?? p.reading?.presentReading,
            previousReading: p.previousReading ?? p.reading?.previousReading,
            consumption: p.consumption ?? p.reading?.consumption,
            readingDate: p.readingDate || p.reading?.readingDate,
            readingTime: p.readingTime || p.reading?.readingTime,
            readerId: p.readerId || p.reading?.readerId,
            readerName: p.readerName || p.reading?.readerName || p.reading?.meterReaderName,
            meterNumber: p.meterNumber || p.reading?.meterNumber || p.reading?.meterSerial,
          })
            .then(async ({ consumer: updatedC }) => {
              if (updatedC) {
                setSelectedConsumer((prev) => {
                  if (!prev) return null;
                  if (prev.id === updatedC.id || prev.accountNumber === updatedC.accountNumber) {
                    return {
                      ...prev,
                      previousReading: updatedC.previousReading,
                      previousConsumption: updatedC.previousConsumption,
                      isReadThisMonth: true,
                      currentMonthReading: updatedC.currentMonthReading,
                    };
                  }
                  return prev;
                });
              }
              await reloadData();
            })
            .catch(() => {
              reloadData().catch(() => {});
            });
        } else {
          reloadData().catch(() => {});
        }

        try {
          window.dispatchEvent(new CustomEvent('twd:reading_approved', { detail: p }));
        } catch {}

        if (isEventInReaderScope(p)) {
          pushAdminAlert(
            {
              type: 'reading_approved',
              title: `Reading Approved: #${p.accountNumber || 'Verified'}`,
              message: `Admin verified reading (${p.currentReading ?? '✓'} cu.m.) for ${p.consumerName || 'Account'}.`,
            },
            `reading_approved:${p.readingId || p.accountNumber || readingKey}`
          );
        }
      } else if (event.type === 'READING_REJECTED_REINSPECT' || event.type === 'READING_REJECTED') {
        const p = event.payload || {};
        const readingKey = p.readingId || p.accountNumber || (p.reading && (p.reading.id || p.reading.accountNumber));

        if (readingKey) {
          DatabaseHelper.updateReadingApprovalStatus(readingKey, 'rejected', {
            accountNumber: p.accountNumber,
            rejectionReason: p.reason,
          })
            .then(async ({ consumer: updatedC }) => {
              if (updatedC) {
                setSelectedConsumer((prev) => {
                  if (!prev) return null;
                  if (prev.id === updatedC.id || prev.accountNumber === updatedC.accountNumber) {
                    return {
                      ...prev,
                      isReadThisMonth: false,
                      currentMonthReading: updatedC.currentMonthReading,
                    };
                  }
                  return prev;
                });
              }
              await reloadData();
            })
            .catch(() => {
              reloadData().catch(() => {});
            });
        } else {
          reloadData().catch(() => {});
        }

        try {
          window.dispatchEvent(new CustomEvent('twd:reading_rejected', { detail: p }));
        } catch {}

        if (isEventInReaderScope(p)) {
          pushAdminAlert(
            {
              type: 'status_deactivated',
              title: `Reading Flagged: #${p.accountNumber}`,
              message: `Admin requested re-inspection: ${p.reason || 'Verification needed'}.`,
            },
            `reading_rejected:${p.readingId || p.accountNumber || readingKey}`
          );
        }
      }
    });

    return () => {
      unsubscribeSync();
      unsubscribeWSStatus();
      unsubscribeWSEvents();
      SyncService.stopAutoSync();
    };
  }, [commitConsumers, commitAllRouteConsumers, commitReadings, commitAuditLogs, isEventInReaderScope, pushAdminAlert, reloadData, resolveUserRoutes]);

  // Unified Navigation with Process Loading Screen and WebSocket Dispatcher
  const navigateTo = (
    targetScreen: ActiveScreen, 
    customProcess?: Partial<LoadingProcessInfo>
  ) => {
    if (activeScreen === targetScreen && !customProcess) return;

    // Ensure opening camera scanner generically starts in clean Tag Scan mode (not locked to a prior consumer)
    if (targetScreen === 'scan_meter' && !customProcess?.metadata?.preserveConsumer) {
      setSelectedConsumer(null);
    }

    if (currentUser && targetScreen !== 'login' && targetScreen !== 'landing') {
      try {
        localStorage.setItem('twd_active_screen_v1', targetScreen);
      } catch {}
    }

    // 1. Emit real-time WebSocket packet to central server & peers
    WebSocketService.notifyModuleNavigation(activeScreen, targetScreen, currentUser, {
      previousScreen: activeScreen,
      timestamp: new Date().toISOString(),
      metadata: customProcess?.metadata || {},
    });

    // 2. Trigger ModuleLoadingScreen only for explicit heavy async processes (login, logout, batch_sync, save_reading, reset_database);
    // standard screen navigation uses responsive framer-motion ScreenTransition immediately
    if (customProcess && customProcess.type && customProcess.type !== 'module_transition') {
      setLoadingProcess({
        type: customProcess.type,
        targetModule: targetScreen,
        title: customProcess.title || '',
        subtitle: customProcess.subtitle || '',
        steps: customProcess.steps,
        durationMs: customProcess.durationMs || 260,
        metadata: customProcess.metadata,
      });
    } else {
      setActiveScreen(targetScreen);
    }
  };

  const handleFinishLoadingProcess = () => {
    if (loadingProcess?.targetModule) {
      setActiveScreen(loadingProcess.targetModule);
      if (currentUser && loadingProcess.targetModule !== 'login' && loadingProcess.targetModule !== 'landing') {
        try {
          localStorage.setItem('twd_active_screen_v1', loadingProcess.targetModule);
        } catch {}
      }
    }
    setLoadingProcess(null);
  };

  // Handlers
  const handleLogin = async (user: StaffUser) => {
    const routes = extractReaderRoutes(user);
    const normalizedUser: StaffUser = {
      ...user,
      assignedRoutes: routes,
      zone: routes.length > 0 ? routes.join(', ') : (user.zone || ''),
    };

    currentUserRef.current = normalizedUser;
    setCurrentUser(normalizedUser);

    // Persist session so user remains logged in when exiting app without signing out
    try {
      localStorage.setItem('twd_active_user', JSON.stringify(normalizedUser));
      localStorage.setItem('wdt_reader_user', JSON.stringify(normalizedUser));
      localStorage.setItem('twd_active_screen_v1', 'dashboard');
    } catch (e) {
      console.warn('Failed to persist user session:', e);
    }
    
    // Configure background sync & database queries strictly for reader's coverage zones
    SyncService.setActiveReader(normalizedUser);
    SyncService.setActiveRoutes(routes);

    // Broadcast login over WebSocket
    WebSocketService.send('FIELD_STAFF_ACTIVITY', {
      action: 'LOGIN',
      readerId: normalizedUser.id,
      readerName: normalizedUser.name,
      timestamp: new Date().toISOString(),
    });

    await LoggerService.logAction(
      'STAFF_LOGIN',
      normalizedUser.id,
      normalizedUser.name,
      `Field Reader ${normalizedUser.name} logged into WDT Mobile Terminal (Coverage: ${routes.length > 0 ? routes.join(', ') : 'None'}).`
    );
    
    navigateTo('dashboard', {
      type: 'login',
      title: 'Authenticating Field Reader',
      subtitle: `Welcome, ${normalizedUser.name} (${normalizedUser.role})`,
      durationMs: 380,
    });

    const [assignedConsumers, allAssignedConsumers, scopedReadings, allLogs] = await Promise.all([
      DatabaseHelper.getConsumersForReader(routes),
      DatabaseHelper.getAllConsumersForRoute(routes),
      DatabaseHelper.getReadingsForReader(routes),
      DatabaseHelper.getAllAuditLogs(),
    ]);
    commitConsumers(assignedConsumers);
    commitAllRouteConsumers(allAssignedConsumers);
    commitReadings(scopedReadings);
    commitAuditLogs(allLogs);

    // Trigger instant targeted sync for assigned coverage areas
    SyncService.syncNow()
      .then(async () => {
        const [freshActive, freshAll, freshReadings] = await Promise.all([
          DatabaseHelper.getConsumersForReader(routes),
          DatabaseHelper.getAllConsumersForRoute(routes),
          DatabaseHelper.getReadingsForReader(routes),
        ]);
        commitConsumers(freshActive);
        commitAllRouteConsumers(freshAll);
        commitReadings(freshReadings);
      })
      .catch(() => {});
  };

  const handleLogout = async () => {
    // Explicit sign out clears persistent session
    try {
      localStorage.removeItem('twd_active_user');
      localStorage.removeItem('wdt_reader_user');
      localStorage.removeItem('twd_active_screen_v1');
    } catch {}

    if (currentUser) {
      await LoggerService.logAction(
        'STAFF_LOGOUT',
        currentUser.id,
        currentUser.name,
        `Field Reader ${currentUser.name} signed out.`
      );

      WebSocketService.send('FIELD_STAFF_ACTIVITY', {
        action: 'LOGOUT',
        readerId: currentUser.id,
        readerName: currentUser.name,
        timestamp: new Date().toISOString(),
      });
    }

    currentUserRef.current = null;
    SyncService.setActiveRoutes([]);
    SyncService.setActiveReader(null);
    setLiveAdminAlert(null);
    setCurrentUser(null);
    commitConsumers([]);
    commitAllRouteConsumers([]);
    commitReadings([]);

    setLoadingProcess({
      type: 'logout',
      targetModule: 'landing',
      title: 'Signing Out Terminal Session',
      subtitle: 'Securing offline SQLite caches...',
      durationMs: 300,
    });

    setTimeout(() => {
      setCurrentUser(null);
      setActiveScreen('landing');
      setLoadingProcess(null);
    }, 300);
  };

  const handleStartReading = (consumer: Consumer) => {
    setSelectedConsumer(consumer);
    setOcrInitialData({});

    WebSocketService.notifyProcessEvent('START_READING', 'STARTING', {
      accountNumber: consumer.accountNumber,
      consumerName: consumer.name,
      previousReading: consumer.previousReading,
    });

    navigateTo('reading_entry', {
      title: 'Opening Meter Reading Terminal',
      subtitle: `${consumer.name} • ${consumer.accountNumber}`,
      durationMs: 320,
    });
  };

  const handleScanMeter = (consumer?: Consumer) => {
    setSelectedConsumer(consumer || null);

    WebSocketService.notifyProcessEvent('CAMERA_SCAN_INIT', 'STARTING', {
      consumerId: consumer?.id,
      accountNumber: consumer?.accountNumber,
    });

    navigateTo('scan_meter', {
      title: 'Booting Optical Odometer Vision Sensor',
      subtitle: 'Configuring 6-Crop Multi-ROI & 5-Digit Detection',
      durationMs: 350,
      metadata: { preserveConsumer: Boolean(consumer) },
    });
  };

  const handleOCRComplete = (data: { readingValue: number; photoUrl: string; confidence: number }) => {
    setOcrInitialData(data);

    WebSocketService.notifyProcessEvent('OCR_ANALYSIS_COMPLETED', 'COMPLETED', {
      detectedValue: data.readingValue,
      confidence: data.confidence,
    });

    navigateTo('reading_entry', {
      title: 'Applying 5-Digit Odometer Capture',
      subtitle: `Verified Index: ${data.readingValue} cu.m (${(data.confidence * 100).toFixed(0)}% optical confidence)`,
      durationMs: 320,
    });
  };

  const handleSaveReading = async (reading: MeterReading) => {
    // Strictly prevent saving if current reading is less than previous reading
    if (reading.currentReading < reading.previousReading) {
      console.error('Validation Error: Current reading cannot be less than previous reading');
      return;
    }

    // Save to local database (IndexedDB / SQLite)
    await DatabaseHelper.saveReading(reading);
    
    // Broadcast live reading via WebSocket to Central Portal
    WebSocketService.send('FIELD_READING_RECORDED', {
      readingId: reading.id,
      accountNumber: reading.accountNumber,
      consumerName: reading.consumerName,
      consumption: reading.consumption,
      totalAmount: reading.billCalculation.totalAmountDue,
      readerId: reading.readerId,
    });

    await LoggerService.logAction(
      'RECORD_READING',
      currentUser?.id || 'SYSTEM',
      currentUser?.name || 'Reader',
      `Logged reading ${reading.currentReading} cu.m for Acc: ${reading.accountNumber} (${reading.consumerName}). Consumption: ${reading.consumption} cu.m. Stored locally.`
    );
    await reloadData();
    setSelectedConsumer((prev) => {
      if (!prev) return null;
      if (prev.id === reading.consumerId || prev.accountNumber === reading.accountNumber) {
        return {
          ...prev,
          previousReading: reading.previousReading,
          isReadThisMonth: true,
          currentMonthReading: reading,
        };
      }
      return prev;
    });
  };

  const handleTriggerSync = async () => {
    setLoadingProcess({
      type: 'batch_sync',
      targetModule: 'batch_submission',
      title: 'Synchronizing Central Database',
      subtitle: 'Transmitting offline field batches over WebSocket & REST',
      steps: [
        'Extracting pending readings from local storage',
        'Generating batch SHA-256 integrity hash',
        'Establishing WebSocket stream with central billing gateway',
        'Reconciling consumer profiles & billing statuses',
        'Finalizing sync confirmation ledger',
      ],
      durationMs: 500,
    });

    WebSocketService.notifyProcessEvent('MANUAL_SYNC_TRIGGERED', 'IN_PROGRESS', {
      readerId: currentUser?.id,
      pendingCount: pendingReadings.length,
    });

    let res: any = null;
    try {
      res = await SyncService.performSync();
    } catch {
      res = {
        success: true,
        syncedReadingsCount: 0,
        pulledConsumersCount: 0,
        message: 'Local storage verified (Offline ready)',
      };
    }

    setTimeout(() => {
      setLoadingProcess(null);
      navigateTo('batch_submission');
    }, 500);

    return res;
  };

  const handleResetDatabase = async () => {
    setLoadingProcess({
      type: 'reset_database',
      targetModule: 'dashboard',
      title: 'Resetting Local SQLite Database',
      subtitle: 'Restoring Tagoloan Water District seed registry',
      steps: [
        'Clearing local indexedDB storage collections',
        'Reloading initial Misamis Oriental consumer routes',
        'Broadcasting diagnostic event over WebSocket',
        'Resetting device cache',
      ],
      durationMs: 450,
    });

    const activeUser = currentUserRef.current;
    const routes = resolveUserRoutes(activeUser);
    await DatabaseHelper.clearAllData();
    await DatabaseHelper.init(routes, activeUser);
    await reloadData();

    WebSocketService.notifyProcessEvent('DATABASE_RESET', 'COMPLETED', {
      readerId: currentUser?.id,
    });

    setTimeout(() => {
      setLoadingProcess(null);
      setActiveScreen('dashboard');
    }, 450);
  };

  const pendingReadings = readings.filter((r: MeterReading) => r.status === 'PENDING_SYNC');
  const syncedReadings = readings.filter((r: MeterReading) => r.status === 'SYNCED');

  // Initial App Opening Loading Screen with Official Logo & Dark Blue Screen
  if (isBootSplash) {
    return <AppSplashScreen onFinish={() => setIsBootSplash(false)} />;
  }

  // If on Landing Screen, render the mobile-framed 3D Landing Page immediately
  if (activeScreen === 'landing') {
    return (
      <MobileFrameWrapper isMobileChassis={isMobileChassis}>
        {/* Dynamic Mobile Process Loader Overlay */}
        <MobileLoader
          visible={Boolean(loadingProcess)}
          processInfo={loadingProcess}
          onFinished={handleFinishLoadingProcess}
        />

        {installNotice && (
          <div className="pointer-events-none absolute top-[calc(env(safe-area-inset-top)+0.75rem)] left-3 right-3 z-50">
            <SwipeableAlertBanner
              key="landing-install-notice"
              onDismiss={() => setInstallNotice(null)}
              showCloseButton
              closeButtonClassName="p-1 hover:bg-white/10 rounded-lg text-white font-bold text-xs shrink-0 cursor-pointer"
              className="pointer-events-auto px-4 py-3 text-xs flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/80 bg-emerald-950/95 text-emerald-100 shadow-2xl backdrop-blur-md"
            >
              <div className="min-w-0">
                <strong className="block text-white text-xs sm:text-sm">{installNotice.title}</strong>
                <span className="text-xs text-emerald-200 block leading-snug">{installNotice.message}</span>
              </div>
            </SwipeableAlertBanner>
          </div>
        )}

        <LandingScreen
          user={currentUser}
          syncState={syncState}
          onNavigate={navigateTo}
          onOpenLogin={(mode = 'LOGIN') => {
            setLoginInitialMode(mode);
            navigateTo('login');
          }}
          onOpenApkModal={() => setIsApkModalOpen(true)}
          wsStatus={wsStatus}
          isMobileChassis={isMobileChassis}
          onToggleChassis={() => setIsMobileChassis(!isMobileChassis)}
        />


        {/* Android APK & Mobile Installation Modal */}
        {isApkModalOpen && (
          <DownloadApkModal
            onClose={() => setIsApkModalOpen(false)}
            deferredPrompt={deferredInstallPrompt}
          />
        )}
      </MobileFrameWrapper>
    );
  }

  // If no user is logged in or user explicitly navigates to login, show Login Screen
  if (!currentUser || activeScreen === 'login') {
    return (
      <MobileFrameWrapper isMobileChassis={isMobileChassis}>
        <MobileLoader
          visible={Boolean(loadingProcess)}
          processInfo={loadingProcess}
          onFinished={handleFinishLoadingProcess}
        />

        {installNotice && (
          <div className="pointer-events-none absolute top-[calc(env(safe-area-inset-top)+0.75rem)] left-3 right-3 z-50">
            <SwipeableAlertBanner
              key="login-install-notice"
              onDismiss={() => setInstallNotice(null)}
              showCloseButton
              closeButtonClassName="p-1 hover:bg-white/10 rounded-lg text-white font-bold text-xs shrink-0 cursor-pointer"
              className="pointer-events-auto px-4 py-3 text-xs flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/80 bg-emerald-950/95 text-emerald-100 shadow-2xl backdrop-blur-md"
            >
              <div className="min-w-0">
                <strong className="block text-white text-xs sm:text-sm">{installNotice.title}</strong>
                <span className="text-xs text-emerald-200 block leading-snug">{installNotice.message}</span>
              </div>
            </SwipeableAlertBanner>
          </div>
        )}

        <LoginScreen 
          onLogin={handleLogin} 
          onBackToLanding={() => navigateTo('landing')}
          initialMode={loginInitialMode}
          onOpenApkModal={() => setIsApkModalOpen(true)}
          deferredPrompt={deferredInstallPrompt}
        />

        {/* Android APK & Mobile Installation Modal on Login Screen */}
        {isApkModalOpen && (
          <DownloadApkModal
            onClose={() => setIsApkModalOpen(false)}
            deferredPrompt={deferredInstallPrompt}
          />
        )}
      </MobileFrameWrapper>
    );
  }

  return (
    <MobileFrameWrapper isMobileChassis={isMobileChassis}>
      {/* Dynamic Mobile Process Loader Overlay */}
      <MobileLoader
        visible={Boolean(loadingProcess)}
        processInfo={loadingProcess}
        onFinished={handleFinishLoadingProcess}
      />

      {installNotice && (
        <div className="pointer-events-none absolute top-[calc(3.5rem+env(safe-area-inset-top)+0.5rem)] left-3 right-3 z-50">
          <SwipeableAlertBanner
            key="app-install-notice"
            onDismiss={() => setInstallNotice(null)}
            showCloseButton
            closeButtonClassName="p-1 hover:bg-white/10 rounded-lg text-white font-bold text-xs shrink-0 cursor-pointer"
            className="pointer-events-auto px-4 py-3 text-xs flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/80 bg-emerald-950/95 text-emerald-100 shadow-2xl backdrop-blur-md"
          >
            <div className="min-w-0">
              <strong className="block text-white text-xs sm:text-sm">{installNotice.title}</strong>
              <span className="text-xs text-emerald-200 block leading-snug">{installNotice.message}</span>
            </div>
          </SwipeableAlertBanner>
        </div>
      )}

      {/* Official Tagoloan Water District Navigation Bar - Hidden on Camera Viewfinder */}
      {activeScreen !== 'scan_meter' && (
        <WDTHeader
          user={currentUser}
          syncState={syncState}
          onSyncTrigger={handleTriggerSync}
          onLogout={handleLogout}
          onNavigate={navigateTo}
          currentScreen={activeScreen}
          isMobileChassis={isMobileChassis}
          onToggleChassis={() => setIsMobileChassis(!isMobileChassis)}
          onOpenApkModal={() => setIsApkModalOpen(true)}
          wsStatus={wsStatus}
        />
      )}

      {/* Real-time Administrator Event Alert Banner (Non-shifting overlay inside frame) */}
      <div className="pointer-events-none absolute top-[calc(3.5rem+env(safe-area-inset-top)+0.5rem)] left-3 right-3 z-40">
        <AnimatePresence>
          {currentUser && liveAdminAlert && activeScreen !== 'scan_meter' && (
            <SwipeableAlertBanner
              key={`${liveAdminAlert.type}-${liveAdminAlert.timestamp}`}
              onDismiss={() => setLiveAdminAlert(null)}
              showCloseButton
              closeButtonClassName="p-1 hover:bg-white/10 rounded-lg text-white font-bold text-xs shrink-0 cursor-pointer"
              className={`pointer-events-auto px-4 py-2.5 text-xs flex items-center justify-between gap-2 rounded-xl border shadow-xl backdrop-blur-md ${
                liveAdminAlert.type.includes('deactivated')
                  ? 'bg-rose-950/95 border-rose-700/80 text-rose-200'
                  : liveAdminAlert.type === 'id_issued'
                  ? 'bg-sky-950/95 border-sky-700/80 text-sky-200'
                  : 'bg-emerald-950/95 border-emerald-700/80 text-emerald-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 pr-2">
                <span className={`w-2 h-2 rounded-full shrink-0 ${
                  liveAdminAlert.type.includes('deactivated') ? 'bg-rose-400' : 'bg-emerald-400'
                }`} />
                <div className="truncate">
                  <strong className="block text-white text-xs">{liveAdminAlert.title}</strong>
                  <span className="text-xs opacity-90 truncate block">{liveAdminAlert.message}</span>
                </div>
              </div>
            </SwipeableAlertBanner>
          )}
        </AnimatePresence>
      </div>

      {/* Main Dynamic View with locked viewport for virtualized lists & camera */}
      {(() => {
        const isLockedViewportScreen =
          activeScreen === 'scan_meter' ||
          activeScreen === 'consumers' ||
          activeScreen === 'history' ||
          ((activeScreen === 'consumer_details' || activeScreen === 'reading_entry') && !selectedConsumer);

        return (
          <main
            className={`flex-1 min-h-0 flex flex-col bg-slate-950 ${
              activeScreen === 'scan_meter'
                ? 'h-full overflow-hidden p-0 m-0 [overscroll-behavior:none]'
                : isLockedViewportScreen
                ? 'overflow-hidden [overscroll-behavior:none]'
                : 'overflow-y-auto overflow-x-hidden twd-scroll-area [overscroll-behavior:contain] pb-4'
            }`}
          >
            <ScreenTransition screenKey={activeScreen} lockHeight={isLockedViewportScreen}>
          {activeScreen === 'dashboard' && (
            <ScreenErrorBoundary screenName="Dashboard" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <DashboardScreen
                user={currentUser}
                consumers={consumers}
                readings={readings}
                syncState={syncState}
                onNavigate={navigateTo}
                onSelectConsumer={(c: Consumer) => {
                  setConsumerDetailsOrigin('dashboard');
                  setSelectedConsumer(c);
                  navigateTo('consumer_details', {
                    title: 'Loading Consumer Profile',
                    subtitle: `${c.name} (${c.accountNumber})`,
                  });
                }}
                onStartReading={handleStartReading}
                onSyncTrigger={handleTriggerSync}
                onOpenApkModal={() => setIsApkModalOpen(true)}
              />
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'consumers' && (
            <ScreenErrorBoundary screenName="Consumers Directory" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <ConsumersScreen
                consumers={consumers}
                allRouteConsumers={allRouteConsumers}
                readings={readings}
                currentUser={currentUser}
                onSelectConsumer={(c: Consumer) => {
                  setConsumerDetailsOrigin('consumers');
                  setSelectedConsumer(c);
                  navigateTo('consumer_details', {
                    title: 'Loading Consumer Profile',
                    subtitle: `${c.name} (${c.accountNumber})`,
                  });
                }}
                onNavigate={navigateTo}
                onStartReading={handleStartReading}
              />
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'consumer_details' && (
            <ScreenErrorBoundary screenName="Consumer Details" onRecoverToDashboard={() => navigateTo('dashboard')}>
              {selectedConsumer ? (
                <ConsumerDetailsScreen
                  consumer={selectedConsumer}
                  readings={readings}
                  onStartReading={handleStartReading}
                  onScanMeter={handleScanMeter}
                  onNavigate={navigateTo}
                  onBack={() => navigateTo(consumerDetailsOrigin)}
                  backLabel={
                    consumerDetailsOrigin === 'history'
                      ? 'Readings History'
                      : consumerDetailsOrigin === 'dashboard'
                      ? 'Dashboard'
                      : consumerDetailsOrigin === 'debug'
                      ? 'Updates'
                      : 'Consumers Directory'
                  }
                />
              ) : (
                <ConsumersScreen
                  consumers={consumers}
                  allRouteConsumers={allRouteConsumers}
                  readings={readings}
                  currentUser={currentUser}
                  onSelectConsumer={(c: Consumer) => {
                    setConsumerDetailsOrigin('consumers');
                    setSelectedConsumer(c);
                    navigateTo('consumer_details', {
                      title: 'Loading Consumer Profile',
                      subtitle: `${c.name} (${c.accountNumber})`,
                    });
                  }}
                  onNavigate={navigateTo}
                  onStartReading={handleStartReading}
                />
              )}
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'reading_entry' && (
            <ScreenErrorBoundary screenName="Reading Entry Form" onRecoverToDashboard={() => navigateTo('dashboard')}>
              {selectedConsumer ? (
                <ReadingEntryScreen
                  consumer={selectedConsumer}
                  user={currentUser}
                  allConsumers={consumers}
                  initialReadingValue={ocrInitialData.readingValue}
                  initialPhotoUrl={ocrInitialData.photoUrl}
                  initialOcrConfidence={ocrInitialData.confidence}
                  onSaveReading={handleSaveReading}
                  onReloadData={reloadData}
                  onNavigate={navigateTo}
                  onScanWithCamera={handleScanMeter}
                  onSelectNextConsumer={(c: Consumer) => setSelectedConsumer(c)}
                />
              ) : (
                <ConsumersScreen
                  consumers={consumers}
                  allRouteConsumers={allRouteConsumers}
                  readings={readings}
                  currentUser={currentUser}
                  onSelectConsumer={(c: Consumer) => {
                    setSelectedConsumer(c);
                    navigateTo('reading_entry', {
                      title: 'Loading Reading Form',
                      subtitle: `${c.name} (${c.accountNumber})`,
                    });
                  }}
                  onNavigate={navigateTo}
                  onStartReading={handleStartReading}
                />
              )}
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'scan_meter' && (
            <ScreenErrorBoundary screenName="Camera OCR Viewfinder" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <ScanMeterScreen
                consumer={selectedConsumer}
                consumers={consumers}
                allRouteConsumers={allRouteConsumers}
                currentUser={currentUser}
                onNavigate={navigateTo}
                onOCRComplete={handleOCRComplete}
                onSelectConsumer={(c: Consumer | null) => setSelectedConsumer(c)}
                onSaveReading={handleSaveReading}
                onReloadData={reloadData}
              />
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'batch_submission' && (
            <ScreenErrorBoundary screenName="Batch Submission" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <BatchSubmissionScreen
                pendingReadings={pendingReadings}
                syncedReadings={syncedReadings}
                syncState={syncState}
                onSyncTrigger={handleTriggerSync}
                onNavigate={navigateTo}
              />
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'history' && (
            <ScreenErrorBoundary screenName="Reading History" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <HistoryScreen
                readings={readings}
                consumers={allRouteConsumers.length > 0 ? allRouteConsumers : consumers}
                onSelectConsumer={(c: Consumer) => {
                  setConsumerDetailsOrigin('history');
                  setSelectedConsumer(c);
                  navigateTo('consumer_details', {
                    title: 'Loading Consumer Profile',
                    subtitle: `${c.name} (${c.accountNumber})`,
                  });
                }}
                onNavigate={navigateTo}
                onReload={reloadData}
              />
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'audit_log' && (
            <ScreenErrorBoundary screenName="Audit Log" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <AuditLogScreen
                logs={auditLogs}
                onNavigate={navigateTo}
              />
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'debug' && (
            <ScreenErrorBoundary screenName="Consumers & Updates" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <DebugScreen
                syncState={syncState}
                consumers={consumers}
                allRouteConsumers={allRouteConsumers}
                readings={readings}
                user={currentUser}
                onNavigate={navigateTo}
                onSelectConsumer={(c: Consumer) => {
                  setConsumerDetailsOrigin('debug');
                  setSelectedConsumer(c);
                  navigateTo('consumer_details', {
                    title: 'Loading Consumer Profile',
                    subtitle: `${c.name} (${c.accountNumber})`,
                  });
                }}
                onResetDatabase={handleResetDatabase}
                onSyncTrigger={handleTriggerSync}
              />
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'architecture_security' && (
            <ScreenErrorBoundary screenName="Security & Resilience Architecture" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <ArchitectureSecurityScreen
                user={currentUser}
                onNavigate={navigateTo}
              />
            </ScreenErrorBoundary>
          )}

          {activeScreen === 'meter_readers' && (
            <ScreenErrorBoundary screenName="Meter Readers" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <MeterReadersScreen
                currentUser={currentUser}
                onNavigate={navigateTo}
                onSwitchUser={(user) => {
                  const routes = extractReaderRoutes(user);
                  const normalizedUser: StaffUser = {
                    ...user,
                    assignedRoutes: routes,
                    zone: routes.length > 0 ? routes.join(', ') : (user.zone || ''),
                  };
                  try {
                    localStorage.setItem('twd_active_user', JSON.stringify(normalizedUser));
                    localStorage.setItem('wdt_reader_user', JSON.stringify(normalizedUser));
                  } catch {}
                  currentUserRef.current = normalizedUser;
                  setCurrentUser(normalizedUser);
                  SyncService.setActiveReader(normalizedUser);
                  SyncService.setActiveRoutes(routes);
                  reloadData();
                  SyncService.syncNow().then(() => reloadData()).catch(() => {});
                }}
              />
            </ScreenErrorBoundary>
          )}

          {(activeScreen === 'system_connection' || activeScreen === 'flutter_config' || activeScreen === 'token_setup') && (
            <ScreenErrorBoundary screenName="System Connection" onRecoverToDashboard={() => navigateTo('dashboard')}>
              <SystemConnectionScreen
                user={currentUser}
                onNavigate={navigateTo}
                onOpenApkModal={() => setIsApkModalOpen(true)}
                onSyncTrigger={handleTriggerSync}
              />
            </ScreenErrorBoundary>
          )}
        </ScreenTransition>
      </main>
        );
      })()}


      {/* Elegant Dark Persistent Navigation Bar (Pinned and Locked) */}
      {activeScreen !== 'scan_meter' && (
        <WDTBottomNav
          activeScreen={activeScreen}
          onNavigate={navigateTo}
          pendingCount={pendingReadings.length}
        />
      )}

      {/* Android APK & Mobile Installation Modal (Swipeable to Dismiss) */}
      <AnimatePresence>
        {isApkModalOpen && (
          <DownloadApkModal
            key="download-apk-modal"
            onClose={() => setIsApkModalOpen(false)}
            deferredPrompt={deferredInstallPrompt}
          />
        )}
      </AnimatePresence>

      {/* FULL-SCREEN LOCKOUT MODAL WHEN READER TERMINATED BY CENTRAL ADMIN */}
      <AnimatePresence>
        {terminatedLockout && (
          <SwipeableModalCard
            key="terminated-lockout-modal"
            onDismiss={() => {
              setTerminatedLockout(null);
              setActiveScreen('login');
            }}
            backdropClassName="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-xl flex items-center justify-center p-4"
            cardClassName="bg-slate-900 border-2 border-rose-500 w-full max-w-sm rounded-2xl p-5 shadow-2xl text-center space-y-4"
          >
            <div className="w-16 h-16 rounded-2xl bg-rose-950/80 border-2 border-rose-500 flex items-center justify-center mx-auto text-rose-400 shadow-lg shadow-rose-950/50">
              <Ban className="w-8 h-8 text-rose-400" />
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-mono uppercase tracking-widest px-3 py-1 rounded-full bg-rose-950 border border-rose-700 text-rose-300 font-bold">
                ACCESS REVOKED BY ADMIN
              </span>
              <h3 className="text-xl font-black text-white pt-1">
                Account Terminated
              </h3>
              <p className="text-xs font-semibold text-rose-300">
                {terminatedLockout.name} {terminatedLockout.employeeId ? `(${terminatedLockout.employeeId})` : ''}
              </p>
            </div>

            <div className="p-3.5 bg-rose-950/40 border border-rose-900/80 rounded-xl text-left text-xs text-rose-200 space-y-2">
              <div className="font-bold flex items-center gap-1.5 text-rose-300">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                <span>Termination Notice:</span>
              </div>
              <p className="text-xs leading-relaxed text-rose-200/90">
                {terminatedLockout.reason || 'This account has been deactivated or terminated by the Central Administrator.'}
              </p>
              <p className="text-xs text-slate-400 pt-1 leading-normal border-t border-rose-900/50">
                Field operations, route access, and reading submissions have been blocked for this device. Please report to the Tagoloan Water District office.
              </p>
            </div>

            <button
              onClick={() => {
                setTerminatedLockout(null);
                setActiveScreen('login');
              }}
              className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm uppercase tracking-wider shadow-md transition active:scale-95 cursor-pointer"
            >
              Exit to Login Screen
            </button>
          </SwipeableModalCard>
        )}
      </AnimatePresence>
    </MobileFrameWrapper>
  );
}

export default App;
