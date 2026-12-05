import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Users,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Search,
  ChevronRight,
  MapPin,
  Droplets,
  Wifi,
  WifiOff,
  Lock,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  SyncState,
  ActiveScreen,
  Consumer,
  MeterReading,
  StaffUser,
} from '../types';
import {
  formatOdometerReading,
  isValidatedForFieldReading,
  isConsumerDisconnected,
  getConsumerDeactivationReason,
  parseReadingTimestamp,
} from '../constants/routes';

interface DebugScreenProps {
  syncState: SyncState;
  consumers?: Consumer[];
  allRouteConsumers?: Consumer[];
  readings?: MeterReading[];
  user?: StaffUser | null;
  onNavigate: (screen: ActiveScreen) => void;
  onSelectConsumer?: (consumer: Consumer) => void;
  onResetDatabase?: () => void;
  onSyncTrigger: () => void;
}

type ViewTab = 'updates' | 'consumers';
type ConsumerFilter = 'all' | 'unread' | 'read';

export const DebugScreen: React.FC<DebugScreenProps> = ({
  syncState,
  consumers = [],
  allRouteConsumers = [],
  readings = [],
  user,
  onNavigate,
  onSelectConsumer,
  onSyncTrigger,
}) => {
  const [activeTab, setActiveTab] = useState<ViewTab>('updates');
  const [consumerFilter, setConsumerFilter] = useState<ConsumerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const { activeConsumers, blockedConsumers, allRouteDeduplicated } = useMemo(() => {
    const rawSource = allRouteConsumers.length > 0 ? allRouteConsumers : consumers;
    const seen = new Set<string>();
    const list: Consumer[] = [];
    for (const c of rawSource) {
      const key = (c.accountNumber || '').trim().toLowerCase() || c.id;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(c);
      }
    }
    const sorted = list.sort((a, b) => {
      const seqA = a.sequenceNo ?? 99999;
      const seqB = b.sequenceNo ?? 99999;
      if (seqA !== seqB) return seqA - seqB;
      return (a.accountNumber || '').localeCompare(b.accountNumber || '');
    });

    const active: Consumer[] = [];
    const blocked: Consumer[] = [];
    for (const c of sorted) {
      if (isValidatedForFieldReading(c)) {
        active.push(c);
      } else {
        blocked.push(c);
      }
    }

    return {
      activeConsumers: active,
      blockedConsumers: blocked,
      allRouteDeduplicated: sorted,
    };
  }, [consumers, allRouteConsumers]);

  const readCount = useMemo(
    () => activeConsumers.filter((c) => c.isReadThisMonth).length,
    [activeConsumers]
  );
  const unreadCount = Math.max(0, activeConsumers.length - readCount);

  const filteredConsumers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    // Only display active consumers when not searching; when searching include blocked/unavailable accounts too.
    const pool = q ? allRouteDeduplicated : activeConsumers;
    return pool.filter((c) => {
      const matchSearch =
        !q ||
        (c.name || '').toLowerCase().includes(q) ||
        (c.accountNumber || '').toLowerCase().includes(q) ||
        (c.meterNumber || c.meterSerial || '').toLowerCase().includes(q) ||
        (c.barangay || '').toLowerCase().includes(q);
      if (!matchSearch) return false;

      if (!isValidatedForFieldReading(c)) {
        return Boolean(q);
      }

      if (consumerFilter === 'unread' && c.isReadThisMonth) return false;
      if (consumerFilter === 'read' && !c.isReadThisMonth) return false;
      return true;
    });
  }, [activeConsumers, allRouteDeduplicated, consumerFilter, searchQuery]);

  // Latest reading updates (approvals, flags, pending submissions)
  const readingUpdates = useMemo(() => {
    const consumerByAcc = new Map<string, Consumer>();
    for (const c of allRouteDeduplicated) {
      if (c.accountNumber) {
        consumerByAcc.set(c.accountNumber.trim().toLowerCase(), c);
      }
    }

    const sortedReadings = [...readings]
      .sort((a, b) => parseReadingTimestamp(b) - parseReadingTimestamp(a))
      .slice(0, 25);

    return sortedReadings.map((r) => {
      const accKey = (r.accountNumber || '').trim().toLowerCase();
      const matchedConsumer = consumerByAcc.get(accKey);
      const isApproved = r.approvalStatus === 'approved' || r.status === 'APPROVED';
      const isRejected = r.approvalStatus === 'rejected' || r.status === 'REJECTED';
      const formattedReading = formatOdometerReading(r.currentReading);

      return {
        id: `rdg-${r.id}`,
        kind: (isApproved ? 'approved' : isRejected ? 'flagged' : 'pending') as 'approved' | 'flagged' | 'pending',
        title: `${r.consumerName || matchedConsumer?.name || 'Consumer'}`,
        subtitle: `Acc #${r.accountNumber} • ${r.barangay || matchedConsumer?.barangay || 'Assigned Route'}`,
        metric: `${formattedReading} m³ (+${r.consumption || 0} m³)`,
        timeLabel: r.readingDate || 'Recent',
        consumer: matchedConsumer,
      };
    });
  }, [allRouteDeduplicated, readings]);

  const totalUpdatesCount = blockedConsumers.length + readingUpdates.length;

  const handleRefreshUpdates = async () => {
    setIsRefreshing(true);
    try {
      await Promise.resolve(onSyncTrigger());
    } finally {
      setTimeout(() => setIsRefreshing(false), 450);
    }
  };

  const handleOpenConsumer = (c?: Consumer) => {
    if (!c) return;
    if (onSelectConsumer) {
      onSelectConsumer(c);
    } else {
      onNavigate('consumers');
    }
  };

  const routeLabel =
    user?.assignedRoutes && user.assignedRoutes.length > 0
      ? user.assignedRoutes.join(', ')
      : user?.zone || 'Assigned Area';

  return (
    <div className="p-3.5 sm:p-5 max-w-4xl mx-auto w-full space-y-4 pb-20 text-slate-200">
      {/* Header Navigation */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="flex items-center gap-1.5 text-xs font-bold text-sky-400 hover:text-sky-300 transition cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Home</span>
        </button>

        <span className="text-[11px] font-semibold text-sky-200 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800 truncate max-w-[60%]">
          {routeLabel}
        </span>
      </div>

      {/* Screen Title & Refresh Button */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Bell className="w-5 h-5 text-sky-400 shrink-0" />
            <span>Consumers &amp; Updates</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
            Blocked / unavailable accounts, reading updates, and route consumers
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefreshUpdates}
          disabled={isRefreshing || syncState.syncInProgress}
          className="px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow transition active:scale-95 cursor-pointer shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${
              isRefreshing || syncState.syncInProgress ? 'animate-spin' : ''
            }`}
          />
          <span>{isRefreshing || syncState.syncInProgress ? 'Updating...' : 'Refresh'}</span>
        </button>
      </div>

      {/* Simple Connection & Sync Summary Strip */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {syncState.isOnline ? (
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
              <Wifi className="w-4 h-4" />
            </div>
          ) : (
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-center shrink-0">
              <WifiOff className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-white truncate">
              {syncState.isOnline ? 'Up to Date with Central Office' : 'Offline Mode Active'}
            </p>
            <p className="text-xs text-slate-300 truncate">
              {syncState.lastSyncTime
                ? `Last updated: ${syncState.lastSyncTime}`
                : 'Tap Refresh to pull latest consumer updates'}
            </p>
          </div>
        </div>

        {syncState.pendingCount > 0 && (
          <button
            type="button"
            onClick={() => onNavigate('batch_submission')}
            className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold shrink-0 cursor-pointer"
          >
            {syncState.pendingCount} Pending
          </button>
        )}
      </div>

      {/* 3-Metric Consumer Summary Strip (Active Readable Route Consumers) */}
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 text-center">
          <span className="text-[11px] font-medium text-slate-300 block">Consumers</span>
          <span className="text-lg font-bold font-mono text-white tabular-nums">
            {activeConsumers.length}
          </span>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 text-center">
          <span className="text-[11px] font-medium text-slate-300 block">Unread</span>
          <span className="text-lg font-bold font-mono text-sky-300 tabular-nums">
            {unreadCount}
          </span>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 text-center">
          <span className="text-[11px] font-medium text-slate-300 block">Read</span>
          <span className="text-lg font-bold font-mono text-emerald-400 tabular-nums">
            {readCount}
          </span>
        </div>
      </div>

      {/* Section Switcher: Updates vs Consumers */}
      <div className="grid grid-cols-2 gap-2 bg-slate-900 p-1.5 rounded-2xl border border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('updates')}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            activeTab === 'updates'
              ? 'bg-sky-500 text-slate-950 shadow'
              : 'text-slate-200 hover:text-white'
          }`}
        >
          <Bell className="w-4 h-4" />
          <span>Updates ({totalUpdatesCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('consumers')}
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            activeTab === 'consumers'
              ? 'bg-sky-500 text-slate-950 shadow'
              : 'text-slate-200 hover:text-white'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Consumers ({activeConsumers.length})</span>
        </button>
      </div>

      {/* TAB 1: UPDATES */}
      {activeTab === 'updates' && (
        <div className="space-y-4">
          {/* Guaranteed Blocked & Unavailable Accounts Section */}
          {blockedConsumers.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>Blocked &amp; Unavailable Accounts ({blockedConsumers.length})</span>
                </h3>
                <span className="text-[11px] text-slate-400">Hidden from Consumers list</span>
              </div>

              {blockedConsumers.map((c) => {
                const reason =
                  getConsumerDeactivationReason(c) ||
                  'Blocked or unavailable for field readings by Central Admin.';
                const disconnected = isConsumerDisconnected(c);

                return (
                  <button
                    key={`blocked-${c.id || c.accountNumber}`}
                    type="button"
                    onClick={() => handleOpenConsumer(c)}
                    className="w-full text-left bg-slate-900 hover:bg-slate-800/80 border border-rose-900/70 hover:border-rose-500/70 rounded-2xl p-3.5 flex items-center justify-between gap-3 transition active:scale-[0.99] cursor-pointer"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-400 flex items-center justify-center shrink-0">
                        <Lock className="w-4 h-4" />
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-bold text-white truncate">
                            {c.name}
                          </h4>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border bg-rose-950 text-rose-200 border-rose-700">
                            {disconnected ? 'Blocked / Disconnected' : 'Blocked / Unavailable'}
                          </span>
                        </div>

                        <p className="text-xs font-mono font-bold text-slate-200 truncate">
                          Acc #{c.accountNumber} • Tag #{c.meterNumber || c.meterSerial || '—'} • {c.barangay || 'Assigned Route'}
                        </p>

                        <p className="text-xs text-rose-200/95 leading-snug">
                          {reason}
                        </p>
                      </div>
                    </div>

                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                );
              })}
            </div>
          )}

          {/* Reading Approvals & Submission Updates */}
          {readingUpdates.length > 0 && (
            <div className="space-y-2.5">
              {blockedConsumers.length > 0 && (
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300 px-0.5">
                  Recent Reading Updates ({readingUpdates.length})
                </h3>
              )}

              {readingUpdates.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleOpenConsumer(item.consumer)}
                  className={`bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3 transition ${
                    item.consumer ? 'hover:border-sky-500/50 cursor-pointer active:scale-[0.99]' : ''
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                        item.kind === 'approved'
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                          : item.kind === 'flagged'
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                          : 'bg-sky-500/15 border-sky-500/40 text-sky-400'
                      }`}
                    >
                      {item.kind === 'approved' ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : item.kind === 'flagged' ? (
                        <AlertTriangle className="w-4 h-4" />
                      ) : (
                        <Clock className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-white truncate">
                          {item.title}
                        </h3>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                            item.kind === 'approved'
                              ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                              : item.kind === 'flagged'
                              ? 'bg-rose-950 text-rose-300 border-rose-700'
                              : 'bg-sky-950 text-sky-300 border-sky-700'
                          }`}
                        >
                          {item.kind === 'approved'
                            ? 'Approved'
                            : item.kind === 'flagged'
                            ? 'Re-inspection'
                            : 'Pending Approval'}
                        </span>
                      </div>

                      <p className="text-xs font-mono font-bold text-slate-200 truncate">
                        {item.subtitle}
                      </p>

                      {item.metric && (
                        <p className="text-xs font-mono font-bold text-sky-300 tabular-nums">
                          {item.metric}
                          <span className="text-slate-400 font-sans font-normal ml-2">
                            • {item.timeLabel}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>

                  {item.consumer && (
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </div>
              ))}
            </div>
          )}

          {totalUpdatesCount === 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-2">
              <Bell className="w-7 h-7 text-slate-500 mx-auto" />
              <p className="text-sm font-semibold text-white">No recent updates yet</p>
              <p className="text-xs text-slate-300">
                Blocked accounts, reading approvals, and route updates will appear here.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CONSUMERS */}
      {activeTab === 'consumers' && (
        <div className="space-y-3">
          {/* Search & Status Filter */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2">
              <Search className="w-4 h-4 text-sky-400 shrink-0" />
              <input
                type="search"
                inputMode="search"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck="false"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search consumer name, account #, or meter tag..."
                className="w-full bg-transparent text-[16px] sm:text-sm text-white placeholder:text-slate-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {(['all', 'unread', 'read'] as ConsumerFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setConsumerFilter(f)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize transition cursor-pointer ${
                    consumerFilter === f
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
                  }`}
                >
                  {f === 'all'
                    ? `All (${activeConsumers.length})`
                    : f === 'unread'
                    ? `Unread (${unreadCount})`
                    : `Read (${readCount})`}
                </button>
              ))}
            </div>
          </div>

          {filteredConsumers.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-1.5">
              <Users className="w-7 h-7 text-slate-500 mx-auto" />
              <p className="text-sm font-semibold text-white">No matching consumers</p>
              <p className="text-xs text-slate-300">
                Try clearing the search box or switching the filter above.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredConsumers.slice(0, 80).map((c) => {
                const canRead = isValidatedForFieldReading(c);
                const disconnected = isConsumerDisconnected(c);
                const reason = !canRead ? getConsumerDeactivationReason(c) : null;
                const latestReadingVal =
                  c.currentMonthReading?.currentReading ?? c.previousReading ?? 0;

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleOpenConsumer(c)}
                    className={`w-full text-left bg-slate-900 hover:bg-slate-800/80 border rounded-2xl p-3.5 flex items-center justify-between gap-3 transition active:scale-[0.99] cursor-pointer ${
                      !canRead
                        ? 'border-rose-900/60 hover:border-rose-500/60'
                        : 'border-slate-800 hover:border-sky-500/50'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-white truncate">
                          {c.name}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                            !canRead
                              ? 'bg-rose-950 text-rose-200 border-rose-700'
                              : c.isReadThisMonth
                              ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                              : 'bg-sky-950 text-sky-300 border-sky-700'
                          }`}
                        >
                          {!canRead
                            ? disconnected
                              ? 'Blocked / Disconnected'
                              : 'Blocked'
                            : c.isReadThisMonth
                            ? 'Read'
                            : 'Unread'}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 text-xs font-mono text-slate-200 flex-wrap">
                        <span>
                          Acc: <strong className="font-bold text-sky-200">#{c.accountNumber}</strong>
                        </span>
                        <span>
                          Tag: <strong className="font-bold text-slate-100">{c.meterNumber || c.meterSerial || '—'}</strong>
                        </span>
                      </div>

                      {reason && (
                        <p className="text-xs text-rose-200/90 truncate">{reason}</p>
                      )}

                      <div className="flex items-center gap-3 text-xs text-slate-300">
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          {c.barangay || 'Assigned Route'}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-white shrink-0 tabular-nums">
                          <Droplets className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          {formatOdometerReading(latestReadingVal)} m³
                        </span>
                      </div>
                    </div>

                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
