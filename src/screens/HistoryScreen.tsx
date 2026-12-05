import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { List, useDynamicRowHeight, type RowComponentProps } from 'react-window';
import {
  ArrowLeft,
  Search,
  History,
  CheckCircle2,
  Clock,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
  ChevronRight,
  Lock,
  X
} from 'lucide-react';
import { MeterReading, ActiveScreen, Consumer } from '../types';
import {
  formatOdometerReading,
  parseReadingTimestamp,
  isValidatedForFieldReading,
  isConsumerDisconnected,
  isConsumerUnverified
} from '../constants/routes';
import { SyncService } from '../services/syncService';
import { SwipeableAlertBanner, AnimatePresence } from '../components/SwipeDismiss';

export const isReadingApproved = (r: MeterReading) => r.approvalStatus === 'approved' || r.status === 'APPROVED';
export const isReadingRejected = (r: MeterReading) => r.approvalStatus === 'rejected' || r.status === 'REJECTED';
export const isReadingPending = (r: MeterReading) => !isReadingApproved(r) && !isReadingRejected(r);

export interface ReadingHistoryRowProps {
  reading: MeterReading;
  consumer?: Consumer;
  accountReadingCount: number;
  onSelectConsumer?: (consumer: Consumer) => void;
}

const buildFallbackConsumerFromReading = (reading: MeterReading): Consumer => ({
  id: reading.consumerId || `CON-${reading.accountNumber}`,
  accountNumber: reading.accountNumber,
  name: reading.consumerName || 'Water Consumer',
  address: reading.barangay ? `Brgy. ${reading.barangay}, Tagoloan` : 'Tagoloan, Misamis Oriental',
  barangay: reading.barangay || 'Poblacion',
  routeCode: reading.routeCode || 'R-01',
  sequenceNo: 0,
  category: 'Residential',
  rateCode: 'RES-01',
  meterSerial: reading.meterSerial || 'TAG-N/A',
  meterNumber: reading.meterSerial || 'TAG-N/A',
  meterSize: '1/2"',
  meterStatus: 'active',
  status: 'Active',
  previousReading: reading.previousReading ?? 0,
  previousReadingDate: reading.readingDate,
  averageConsumption: reading.consumption ?? 0,
  gpsCoordinates: reading.gpsCoordinates || { lat: 8.5382, lng: 124.7568 },
  isReadThisMonth: true,
  currentMonthReading: reading,
  lastSyncDate: new Date().toISOString(),
});

/**
 * Memoized single reading row component.
 * Displays the latest reading summary per consumer account so the list never duplicates accounts,
 * while tapping the row or consumer name opens that account's complete reading history.
 */
export const ReadingHistoryRow: React.FC<ReadingHistoryRowProps> = React.memo(
  ({ reading, consumer, accountReadingCount, onSelectConsumer }) => {
    const isApproved = isReadingApproved(reading);
    const isRejected = isReadingRejected(reading);
    const isPending = isReadingPending(reading);

    const isAccountDisconnected = Boolean(consumer && isConsumerDisconnected(consumer));
    const isAccountUnverified = Boolean(consumer && isConsumerUnverified(consumer));

    const handleRowClick = () => {
      if (!onSelectConsumer) return;
      onSelectConsumer(consumer || buildFallbackConsumerFromReading(reading));
    };

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={handleRowClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleRowClick();
          }
        }}
        title={`Click to view ${reading.consumerName}'s complete reading history (${accountReadingCount} record${accountReadingCount === 1 ? '' : 's'})`}
        className={`reading-card bg-slate-900 border rounded-2xl p-4 space-y-3 transition cursor-pointer active:scale-[0.99] ${
          isAccountDisconnected || isAccountUnverified
            ? 'border-slate-800/80 hover:border-amber-500/60'
            : 'border-slate-800/90 hover:border-sky-500/70 hover:bg-slate-900/95'
        }`}
      >
        {/* Row 1: Consumer Name + Clean Unboxed Status */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <h4 className="font-semibold text-base text-white tracking-[0.005em] leading-snug truncate">
              {reading.consumerName}
            </h4>
            <div className="flex items-center gap-1.5 text-xs text-slate-300 flex-wrap">
              <span className="font-mono font-bold text-sky-200">{reading.accountNumber}</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="font-mono text-slate-200">{reading.meterSerial}</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="tabular-nums text-slate-300">
                {accountReadingCount} {accountReadingCount === 1 ? 'reading' : 'readings'}
              </span>
            </div>
          </div>

          {isPending && (
            <span className="text-xs font-semibold text-amber-300 flex items-center gap-1 shrink-0 whitespace-nowrap pt-0.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Pending</span>
            </span>
          )}

          {isApproved && (
            <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1 shrink-0 whitespace-nowrap pt-0.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Approved</span>
            </span>
          )}

          {isRejected && (
            <span className="text-xs font-semibold text-rose-300 flex items-center gap-1 shrink-0 whitespace-nowrap pt-0.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
              <span>Flagged</span>
            </span>
          )}
        </div>

        {/* Row 2: Clean Hairline 3-Column Odometer Metrics (No Nested Box) */}
        <div className="grid grid-cols-3 divide-x divide-slate-800/80 border-t border-slate-800/70 pt-3 text-center font-mono">
          <div className="min-w-0 px-1.5 flex flex-col items-center">
            <span className="text-xs font-sans font-medium text-slate-300">
              Previous
            </span>
            <span className="text-[15px] sm:text-base font-semibold text-slate-100 tabular-nums mt-0.5">
              {formatOdometerReading(reading.previousReading)}
            </span>
          </div>

          <div className="min-w-0 px-1.5 flex flex-col items-center">
            <span className="text-xs font-sans font-medium text-sky-300">
              Present
            </span>
            <span className="text-[15px] sm:text-base font-extrabold text-sky-200 tabular-nums mt-0.5">
              {formatOdometerReading(reading.currentReading)}
            </span>
          </div>

          <div className="min-w-0 px-1.5 flex flex-col items-center">
            <span className="text-xs font-sans font-medium text-emerald-300">
              Consumed
            </span>
            <span className="text-[15px] sm:text-base font-bold text-emerald-400 tabular-nums mt-0.5">
              +{reading.consumption} <span className="text-xs font-sans font-normal text-slate-300">cu.m.</span>
            </span>
          </div>
        </div>

        {/* Row 3: Quiet Footer Metadata & History Cue */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/50 text-xs text-slate-300">
          <div className="flex items-center gap-1.5 min-w-0 truncate text-xs">
            <span className="font-mono shrink-0">{reading.readingDate}</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="truncate">{reading.readerName || reading.readerId}</span>
            {isApproved && (
              <>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="text-emerald-300 font-medium inline-flex items-center gap-1 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verified</span>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(isAccountDisconnected || isAccountUnverified) && (
              <span className="text-rose-300 font-medium text-xs inline-flex items-center gap-1 whitespace-nowrap">
                <Lock className="w-3.5 h-3.5" />
                <span>{isAccountDisconnected ? 'Disconnected' : 'Unverified'}</span>
              </span>
            )}
            <span className="text-sky-300 font-semibold text-xs inline-flex items-center gap-0.5 whitespace-nowrap">
              <span>History</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>
      </div>
    );
  },
  (prevProps, nextProps) => {
    const r1 = prevProps.reading;
    const r2 = nextProps.reading;
    const c1 = prevProps.consumer;
    const c2 = nextProps.consumer;

    if (r1.id !== r2.id) return false;
    if (r1.approvalStatus !== r2.approvalStatus) return false;
    if (r1.status !== r2.status) return false;
    if (r1.currentReading !== r2.currentReading) return false;
    if (r1.previousReading !== r2.previousReading) return false;
    if (r1.consumption !== r2.consumption) return false;
    if (r1.approvedBy !== r2.approvedBy) return false;
    if (r1.approvedAt !== r2.approvedAt) return false;
    if (r1.remarks !== r2.remarks) return false;
    if (r1.readingDate !== r2.readingDate) return false;
    if (r1.readingTime !== r2.readingTime) return false;
    if (prevProps.accountReadingCount !== nextProps.accountReadingCount) return false;

    if (c1?.id !== c2?.id) return false;
    if (c1?.meterStatus !== c2?.meterStatus) return false;
    if (c1?.status !== c2?.status) return false;
    if (Boolean(c1 && isConsumerDisconnected(c1)) !== Boolean(c2 && isConsumerDisconnected(c2))) return false;
    if (Boolean(c1 && isConsumerUnverified(c1)) !== Boolean(c2 && isConsumerUnverified(c2))) return false;
    if (Boolean(c1 && isValidatedForFieldReading(c1)) !== Boolean(c2 && isValidatedForFieldReading(c2))) return false;

    if (prevProps.onSelectConsumer !== nextProps.onSelectConsumer) return false;

    return true;
  }
);

ReadingHistoryRow.displayName = 'ReadingHistoryRow';

interface HistoryRowCustomProps {
  readings: MeterReading[];
  consumerMap: Map<string, Consumer>;
  readingsCountMap: Map<string, number>;
  onSelectConsumer?: (consumer: Consumer) => void;
}

const VirtualizedReadingRow = ({
  ariaAttributes,
  index,
  style,
  readings,
  consumerMap,
  readingsCountMap,
  onSelectConsumer,
}: RowComponentProps<HistoryRowCustomProps>) => {
  const reading = readings[index];
  if (!reading) return null;

  const accKey = (reading.accountNumber || '').trim().toLowerCase();
  const idKey = (reading.consumerId || '').toLowerCase();
  const tagKey = (reading.meterSerial || '').trim().toLowerCase();
  const consumer = consumerMap.get(accKey) || consumerMap.get(idKey) || consumerMap.get(tagKey);
  const countKey = accKey || idKey || reading.id;
  const accountReadingCount = readingsCountMap.get(countKey) || 1;

  return (
    <div {...ariaAttributes} style={style} className="pb-3">
      <ReadingHistoryRow
        reading={reading}
        consumer={consumer}
        accountReadingCount={accountReadingCount}
        onSelectConsumer={onSelectConsumer}
      />
    </div>
  );
};

interface HistoryScreenProps {
  readings: MeterReading[];
  consumers?: Consumer[];
  onNavigate: (screen: ActiveScreen) => void;
  onSelectConsumer?: (consumer: Consumer) => void;
  onReload?: () => void;
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  readings,
  consumers = [],
  onNavigate,
  onSelectConsumer,
  onReload,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterApproval, setFilterApproval] = useState<'ALL' | 'pending' | 'approved' | 'rejected'>('ALL');
  const [isCheckingApprovals, setIsCheckingApprovals] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const listViewportRef = React.useRef<HTMLDivElement | null>(null);
  const [listHeight, setListHeight] = useState<number>(460);

  useEffect(() => {
    const el = listViewportRef.current;
    if (!el) return;

    const updateHeight = () => {
      const next = Math.floor(el.clientHeight);
      if (next > 80) {
        setListHeight((prev) => (prev !== next ? next : prev));
      }
    };

    updateHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, []);

  const handleManualCheckApprovals = async () => {
    if (isCheckingApprovals) return;
    setIsCheckingApprovals(true);
    setSyncFeedback(null);
    try {
      const res = await SyncService.syncNow(false);
      if (onReload) await onReload();
      setSyncFeedback(res.message || 'Approvals synchronized from Central Admin.');
      setTimeout(() => setSyncFeedback(null), 3500);
    } catch {
      setSyncFeedback('Unable to reach Central Server. Queue safely stored locally.');
      setTimeout(() => setSyncFeedback(null), 3500);
    } finally {
      setIsCheckingApprovals(false);
    }
  };

  const consumerMap = useMemo(() => {
    const map = new Map<string, Consumer>();
    for (const c of consumers) {
      if (c.accountNumber) map.set(c.accountNumber.trim().toLowerCase(), c);
      if (c.id) map.set(c.id.toLowerCase(), c);
      if (c.meterSerial) map.set(c.meterSerial.trim().toLowerCase(), c);
    }
    return map;
  }, [consumers]);

  const { deduplicatedReadings, readingsCountMap } = useMemo(() => {
    const sorted = [...readings].sort((a, b) => {
      const timeA = parseReadingTimestamp(a);
      const timeB = parseReadingTimestamp(b);
      if (timeB !== timeA) {
        return timeB - timeA;
      }
      const accA = a.accountNumber || a.consumerName || a.id;
      const accB = b.accountNumber || b.consumerName || b.id;
      return accA.localeCompare(accB);
    });

    const seenAccounts = new Set<string>();
    const seenReadingIds = new Set<string>();
    const counts = new Map<string, number>();
    const list: MeterReading[] = [];

    for (const r of sorted) {
      if (r.id && seenReadingIds.has(r.id)) continue;
      if (r.id) seenReadingIds.add(r.id);

      const key =
        (r.accountNumber || '').trim().toLowerCase() ||
        (r.consumerId || '').trim().toLowerCase() ||
        r.id;

      counts.set(key, (counts.get(key) || 0) + 1);

      if (!seenAccounts.has(key)) {
        seenAccounts.add(key);
        list.push(r);
      }
    }

    return { deduplicatedReadings: list, readingsCountMap: counts };
  }, [readings]);

  const pendingCount = deduplicatedReadings.filter(isReadingPending).length;
  const approvedCount = deduplicatedReadings.filter(isReadingApproved).length;
  const rejectedCount = deduplicatedReadings.filter(isReadingRejected).length;

  const filteredReadings = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return deduplicatedReadings.filter((r) => {
      const matchSearch =
        !query ||
        (r.consumerName || '').toLowerCase().includes(query) ||
        (r.accountNumber || '').toLowerCase().includes(query) ||
        (r.meterSerial || '').toLowerCase().includes(query);

      const isApproved = isReadingApproved(r);
      const isRejected = isReadingRejected(r);
      const isPending = isReadingPending(r);

      const matchApproval =
        filterApproval === 'ALL' ||
        (filterApproval === 'pending' && isPending) ||
        (filterApproval === 'approved' && isApproved) ||
        (filterApproval === 'rejected' && isRejected);

      return matchSearch && matchApproval;
    });
  }, [deduplicatedReadings, searchTerm, filterApproval]);

  const dynamicRowHeight = useDynamicRowHeight({
    defaultRowHeight: 185,
    key: 'reading-history-v2',
  });

  const getReadingRowKey = useCallback(
    (index: number, data: HistoryRowCustomProps) => data.readings[index]?.id ?? index,
    []
  );

  const historyRowProps = useMemo<HistoryRowCustomProps>(
    () => ({
      readings: filteredReadings,
      consumerMap,
      readingsCountMap,
      onSelectConsumer,
    }),
    [filteredReadings, consumerMap, readingsCountMap, onSelectConsumer]
  );

  return (
    <div className="h-full min-h-0 flex flex-col max-w-4xl mx-auto w-full px-3.5 sm:px-5 pt-3.5">
      {/* Pinned Top Controls */}
      <div className="shrink-0 space-y-2.5 pb-3 border-b border-slate-800/80 bg-slate-950">
        {/* Top Header & Screen Breadcrumb */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300 transition active:scale-95 py-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Dashboard</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleManualCheckApprovals}
              disabled={isCheckingApprovals}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-950/80 hover:bg-sky-900 border border-sky-800/80 text-sky-300 text-xs font-semibold transition disabled:opacity-50 active:scale-95 cursor-pointer shadow-sm whitespace-nowrap"
              title="Check Central Admin for newly approved readings"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingApprovals ? 'animate-spin text-sky-400' : ''}`} />
              <span>{isCheckingApprovals ? 'Syncing...' : 'Sync Approvals'}</span>
            </button>

            <span className="text-xs font-mono text-slate-400 tabular-nums">
              Total: <strong className="text-white">{deduplicatedReadings.length}</strong>
            </span>
          </div>
        </div>

        {/* Sync Feedback Toast (Swipeable to Dismiss) */}
        <AnimatePresence>
          {syncFeedback && (
            <SwipeableAlertBanner
              key="history-sync-feedback"
              onDismiss={() => setSyncFeedback(null)}
              showCloseButton
              className="p-2.5 rounded-xl bg-emerald-950/80 border border-emerald-800 text-emerald-300 text-xs flex items-center justify-between gap-2 shadow-sm"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="break-words">{syncFeedback}</span>
              </div>
            </SwipeableAlertBanner>
          )}
        </AnimatePresence>

        {/* Title Section */}
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white tracking-[0.005em] leading-tight">
            Readings History
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            One row per account · tap any account to view its full reading history
          </p>
        </div>

        {/* Segmented Filter Control (Single-Line Tabs Without Clipping) */}
        <div className="grid grid-cols-4 gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl select-none">
          <button
            type="button"
            onClick={() => setFilterApproval('ALL')}
            className={`py-2 px-1 rounded-lg text-xs font-semibold transition text-center whitespace-nowrap truncate cursor-pointer ${
              filterApproval === 'ALL'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            All ({deduplicatedReadings.length})
          </button>

          <button
            type="button"
            onClick={() => setFilterApproval('pending')}
            className={`py-2 px-1 rounded-lg text-xs font-semibold transition text-center whitespace-nowrap truncate cursor-pointer ${
              filterApproval === 'pending'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                : 'text-slate-300 hover:text-amber-300'
            }`}
          >
            Pending ({pendingCount})
          </button>

          <button
            type="button"
            onClick={() => setFilterApproval('approved')}
            className={`py-2 px-1 rounded-lg text-xs font-semibold transition text-center whitespace-nowrap truncate cursor-pointer ${
              filterApproval === 'approved'
                ? 'bg-emerald-600 text-white font-bold shadow-sm'
                : 'text-slate-300 hover:text-emerald-300'
            }`}
          >
            Approved ({approvedCount})
          </button>

          <button
            type="button"
            onClick={() => setFilterApproval('rejected')}
            className={`py-2 px-1 rounded-lg text-xs font-semibold transition text-center whitespace-nowrap truncate cursor-pointer ${
              filterApproval === 'rejected'
                ? 'bg-rose-600 text-white font-bold shadow-sm'
                : 'text-slate-300 hover:text-rose-300'
            }`}
          >
            Flagged ({rejectedCount})
          </button>
        </div>

        {/* Search Input */}
        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" />
          </div>
          <input
            type="search"
            inputMode="search"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search Account No, Name, or Meter Tag..."
            className="w-full h-11 bg-slate-900 border border-slate-700/80 rounded-xl pl-10 pr-10 text-[16px] sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 transition shadow-inner font-sans"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute inset-y-0 right-0 w-10 flex items-center justify-center text-slate-400 hover:text-white transition cursor-pointer"
              aria-label="Clear search query"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Virtualized Readings Scroll Viewport */}
      <div ref={listViewportRef} className="flex-1 min-h-0 pt-3">
        {filteredReadings.length === 0 ? (
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-8 text-center text-slate-400 space-y-2">
            <History className="w-8 h-8 mx-auto text-slate-500" />
            <div className="font-bold text-sm text-slate-300">No Readings Found</div>
            <p className="text-xs text-slate-500">
              No matching field readings under the selected filter criteria.
            </p>
          </div>
        ) : (
          <List
            rowComponent={VirtualizedReadingRow}
            rowCount={filteredReadings.length}
            rowHeight={dynamicRowHeight}
            rowProps={historyRowProps}
            rowKey={getReadingRowKey}
            overscanCount={5}
            defaultHeight={460}
            style={{ height: listHeight, width: '100%' }}
            className="twd-scroll-area overscroll-contain pb-4"
          />
        )}
      </div>
    </div>
  );
};

export default HistoryScreen;
