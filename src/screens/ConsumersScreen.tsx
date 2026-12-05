import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { List, useDynamicRowHeight, type RowComponentProps } from 'react-window';
import {
  Search,
  MapPin,
  CheckCircle2,
  Clock,
  AlertCircle,
  ChevronRight,
  ArrowLeft,
  Droplet,
  ShieldAlert,
  Lock,
  X
} from 'lucide-react';
import { Consumer, ActiveScreen, StaffUser, MeterReading } from '../types';
import {
  extractReaderRoutes,
  isConsumerInAssignedAreas,
  areLocationsEqual,
  isValidatedForFieldReading,
  getConsumerDeactivationReason,
  isConsumerDisconnected,
  formatOdometerReading,
  parseReadingTimestamp,
} from '../constants/routes';
import { DatabaseHelper } from '../services/databaseHelper';

interface ConsumerCardProps {
  consumer: Consumer;
  readingCount: number;
  latestReading?: MeterReading;
  onSelectConsumer: (consumer: Consumer) => void;
  onStartReading: (consumer: Consumer) => void;
}

const ConsumerDirectoryCard: React.FC<ConsumerCardProps> = React.memo(
  ({ consumer, readingCount, latestReading, onSelectConsumer, onStartReading }) => {
    const isReadyForReading = isValidatedForFieldReading(consumer);
    const isDisconnected = isConsumerDisconnected(consumer);
    const deactivationReason = getConsumerDeactivationReason(consumer);

    const activeReading = latestReading || consumer.currentMonthReading;
    const hasRecordedReading = Boolean(activeReading || consumer.isReadThisMonth);

    const displayedPreviousReading =
      activeReading?.previousReading !== undefined
        ? activeReading.previousReading
        : consumer.previousReading;

    const isApproved =
      activeReading?.approvalStatus === 'approved' ||
      activeReading?.status === 'APPROVED';
    const isRejected =
      activeReading?.approvalStatus === 'rejected' ||
      activeReading?.status === 'REJECTED';
    const isPendingApproval = hasRecordedReading && !isApproved && !isRejected;

    return (
      <div
        role="button"
        tabIndex={0}
        className={`consumer-card bg-slate-900 border rounded-2xl p-4 space-y-3 transition cursor-pointer active:scale-[0.99] ${
          !isReadyForReading
            ? 'border-rose-900/60 bg-slate-900/70 hover:border-rose-700/70'
            : 'border-slate-800/90 hover:border-sky-500/70'
        }`}
        onClick={() => onSelectConsumer(consumer)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectConsumer(consumer);
          }
        }}
      >
        {/* Row 1: Consumer Name + Clean Unboxed Status */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <h3 className="font-semibold text-base text-white leading-snug truncate tracking-[0.005em]">
              {consumer.name}
            </h3>
            <div className="flex items-center gap-1.5 text-xs text-slate-300 flex-wrap">
              <span className="font-mono font-bold text-sky-200">{consumer.accountNumber}</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="font-mono">Seq #{consumer.sequenceNo}</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="truncate">{consumer.category}</span>
              {readingCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <span className="font-mono text-sky-300 tabular-nums">
                    {readingCount} {readingCount === 1 ? 'reading' : 'readings'}
                  </span>
                </>
              )}
            </div>
          </div>

          {!isReadyForReading ? (
            <span className="text-xs font-semibold text-rose-300 flex items-center gap-1 shrink-0 whitespace-nowrap pt-0.5">
              <Lock className="w-3.5 h-3.5" />
              <span>{isDisconnected ? 'Blocked / Disconnected' : 'Blocked'}</span>
            </span>
          ) : isApproved ? (
            <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1 shrink-0 whitespace-nowrap pt-0.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Approved</span>
            </span>
          ) : isRejected ? (
            <span className="text-xs font-semibold text-rose-300 flex items-center gap-1 shrink-0 whitespace-nowrap pt-0.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
              <span>Flagged</span>
            </span>
          ) : isPendingApproval ? (
            <span className="text-xs font-semibold text-amber-300 flex items-center gap-1 shrink-0 whitespace-nowrap pt-0.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Pending</span>
            </span>
          ) : (
            <span className="text-xs font-medium text-slate-300 shrink-0 whitespace-nowrap pt-0.5">
              Unread
            </span>
          )}
        </div>

        {/* Row 2: Address & Quiet Inactive Notice */}
        <div className="space-y-1">
          <div className="text-xs text-slate-300 flex items-center gap-1.5 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">{consumer.address}</span>
          </div>

          {!isReadyForReading && (
            <div className="text-xs text-rose-200 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span className="truncate">
                {deactivationReason || 'Blocked from field reading until reactivated by Admin.'}
              </span>
            </div>
          )}
        </div>

        {/* Row 3: Hairline 3-Column Odometer Metrics (No Nested Box) */}
        <div className="grid grid-cols-3 divide-x divide-slate-800/80 border-t border-slate-800/70 pt-3 text-center font-mono">
          <div className="min-w-0 px-1.5 flex flex-col items-center">
            <span className="text-xs font-sans font-medium text-slate-300">
              Previous
            </span>
            <span className="text-[15px] sm:text-base font-semibold text-slate-100 tabular-nums mt-0.5">
              {formatOdometerReading(displayedPreviousReading)}
            </span>
          </div>

          <div className="min-w-0 px-1.5 flex flex-col items-center">
            <span className="text-xs font-sans font-medium text-sky-300">
              Present
            </span>
            <span
              className={`text-[15px] sm:text-base tabular-nums mt-0.5 ${
                hasRecordedReading ? 'font-extrabold text-sky-200' : 'text-slate-400 font-medium'
              }`}
            >
              {activeReading
                ? formatOdometerReading(activeReading.currentReading)
                : '—'}
            </span>
          </div>

          <div className="min-w-0 px-1.5 flex flex-col items-center">
            <span className="text-xs font-sans font-medium text-emerald-300">
              Consumed
            </span>
            <span
              className={`text-[15px] sm:text-base font-bold tabular-nums mt-0.5 ${
                activeReading ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              {activeReading
                ? (
                  <>
                    +{activeReading.consumption} <span className="text-xs font-sans font-normal text-slate-300">cu.m.</span>
                  </>
                )
                : '—'}
            </span>
          </div>
        </div>

        {/* Row 4: Quiet Footer & Single Primary Action */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/50">
          <div className="text-xs text-slate-300 font-mono truncate min-w-0">
            <span>Tag {consumer.meterNumber || consumer.meterSerial}</span>
          </div>

          {!isReadyForReading ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectConsumer(consumer);
              }}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800/80 hover:bg-slate-800 text-slate-300 flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3 h-3 text-rose-400" />
              <span>{readingCount > 0 ? 'History' : 'Locked'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (hasRecordedReading) {
                  onSelectConsumer(consumer);
                } else {
                  onStartReading(consumer);
                }
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap ${
                hasRecordedReading
                  ? 'bg-slate-800 hover:bg-slate-700 text-sky-300'
                  : 'bg-sky-600 hover:bg-sky-500 text-white'
              }`}
            >
              <span>{hasRecordedReading ? 'View History' : 'Enter Reading'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }
);

ConsumerDirectoryCard.displayName = 'ConsumerDirectoryCard';

interface ConsumerRowCustomProps {
  consumers: Consumer[];
  readingSummaryMap: Map<string, { count: number; latest?: MeterReading }>;
  onSelectConsumer: (consumer: Consumer) => void;
  onStartReading: (consumer: Consumer) => void;
}

const ConsumerDirectoryRow = ({
  ariaAttributes,
  index,
  style,
  consumers,
  readingSummaryMap,
  onSelectConsumer,
  onStartReading,
}: RowComponentProps<ConsumerRowCustomProps>) => {
  const consumer = consumers[index];
  if (!consumer) return null;

  const accKey = (consumer.accountNumber || '').trim().toLowerCase();
  const idKey = (consumer.id || '').trim().toLowerCase();
  const summary = readingSummaryMap.get(accKey) || readingSummaryMap.get(idKey);

  return (
    <div {...ariaAttributes} style={style} className="pb-3">
      <ConsumerDirectoryCard
        consumer={consumer}
        readingCount={summary?.count || 0}
        latestReading={summary?.latest}
        onSelectConsumer={onSelectConsumer}
        onStartReading={onStartReading}
      />
    </div>
  );
};

interface ConsumersScreenProps {
  consumers: Consumer[];
  allRouteConsumers?: Consumer[];
  readings?: MeterReading[];
  currentUser?: StaffUser | null;
  onSelectConsumer: (consumer: Consumer) => void;
  onNavigate: (screen: ActiveScreen) => void;
  onStartReading: (consumer: Consumer) => void;
}

export const ConsumersScreen: React.FC<ConsumersScreenProps> = ({
  consumers,
  allRouteConsumers: allRouteConsumersProp,
  readings = [],
  currentUser,
  onSelectConsumer,
  onNavigate,
  onStartReading,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBarangay, setSelectedBarangay] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState<'READY' | 'UNREAD' | 'READ'>('READY');
  const [fallbackAllConsumers, setFallbackAllConsumers] = useState<Consumer[]>([]);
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

  const readerRoutes = useMemo(() => extractReaderRoutes(currentUser), [currentUser]);

  useEffect(() => {
    if (allRouteConsumersProp !== undefined) return;
    DatabaseHelper.getAllConsumersForRoute(readerRoutes).then((list) => {
      setFallbackAllConsumers(list);
    });
  }, [allRouteConsumersProp, consumers, readerRoutes]);

  const effectiveAllRouteConsumers =
    allRouteConsumersProp !== undefined
      ? allRouteConsumersProp
      : fallbackAllConsumers.length > 0
      ? fallbackAllConsumers
      : consumers;

  const readingSummaryMap = useMemo(() => {
    const map = new Map<string, { count: number; latest?: MeterReading }>();
    const sorted = [...readings].sort((a, b) => parseReadingTimestamp(b) - parseReadingTimestamp(a));
    const seenIds = new Set<string>();

    for (const r of sorted) {
      if (r.id && seenIds.has(r.id)) continue;
      if (r.id) seenIds.add(r.id);

      const keys = [
        (r.accountNumber || '').trim().toLowerCase(),
        (r.consumerId || '').trim().toLowerCase(),
      ].filter(Boolean);

      for (const k of keys) {
        const existing = map.get(k);
        if (!existing) {
          map.set(k, {
            count: 1,
            latest: r.approvalStatus !== 'rejected' && r.status !== 'REJECTED' ? r : undefined,
          });
        } else {
          existing.count += 1;
          if (!existing.latest && r.approvalStatus !== 'rejected' && r.status !== 'REJECTED') {
            existing.latest = r;
          }
        }
      }
    }
    return map;
  }, [readings]);

  const { activeConsumers, searchableAllConsumers } = useMemo(() => {
    const dedupeAndSort = (raw: Consumer[]) => {
      const seen = new Set<string>();
      const unique: Consumer[] = [];
      for (const c of raw) {
        const key = (c.accountNumber || '').trim().toLowerCase() || c.id;
        if (!seen.has(key)) {
          seen.add(key);
          unique.push(c);
        }
      }
      return unique.sort((a, b) => {
        const seqA = a.sequenceNo ?? 99999;
        const seqB = b.sequenceNo ?? 99999;
        if (seqA !== seqB) return seqA - seqB;
        return (a.accountNumber || '').localeCompare(b.accountNumber || '');
      });
    };

    const routeFiltered = (raw: Consumer[]) =>
      readerRoutes.length > 0 ? raw.filter((c) => isConsumerInAssignedAreas(c, readerRoutes)) : [];

    const allSorted = dedupeAndSort(
      routeFiltered(effectiveAllRouteConsumers.length > 0 ? effectiveAllRouteConsumers : consumers)
    );
    const activeSorted = dedupeAndSort(
      routeFiltered(consumers.length > 0 ? consumers : allSorted).filter(isValidatedForFieldReading)
    );
    return {
      activeConsumers: activeSorted,
      searchableAllConsumers: allSorted,
    };
  }, [consumers, effectiveAllRouteConsumers, readerRoutes]);

  const assignedAreaOptions = useMemo(() => {
    if (readerRoutes.length > 0) {
      return [...readerRoutes].sort((a, b) => a.localeCompare(b));
    }
    return Array.from(new Set(searchableAllConsumers.map((c) => c.barangay).filter(Boolean))).sort();
  }, [readerRoutes, searchableAllConsumers]);

  useEffect(() => {
    if (assignedAreaOptions.length <= 1) {
      if (selectedBarangay !== 'ALL') setSelectedBarangay('ALL');
      return;
    }
    if (
      selectedBarangay !== 'ALL' &&
      !assignedAreaOptions.some((b) => areLocationsEqual(b, selectedBarangay))
    ) {
      setSelectedBarangay('ALL');
    }
  }, [assignedAreaOptions, selectedBarangay]);

  const trimmedQuery = searchTerm.trim();

  const filteredConsumers = useMemo(() => {
    const query = trimmedQuery.toLowerCase();
    // Blocked/unreadable consumers do NOT display in Consumers by default,
    // but remain searchable when user enters a search term.
    const pool = query ? searchableAllConsumers : activeConsumers;

    return pool.filter((c) => {
      const matchSearch =
        !query ||
        (c.name || '').toLowerCase().includes(query) ||
        (c.accountNumber || '').toLowerCase().includes(query) ||
        (c.meterSerial || '').toLowerCase().includes(query) ||
        (c.meterNumber && c.meterNumber.toLowerCase().includes(query)) ||
        (c.address || '').toLowerCase().includes(query) ||
        (c.barangay || '').toLowerCase().includes(query);

      if (!matchSearch) return false;

      const matchBarangay =
        selectedBarangay === 'ALL' || areLocationsEqual(c.barangay || '', selectedBarangay);
      if (!matchBarangay) return false;

      const isReady = isValidatedForFieldReading(c);
      if (!isReady) {
        // Blocked/unreadable accounts only appear when actively searching and always surface clearly as Locked.
        return Boolean(query);
      }

      if (filterStatus === 'READ') return Boolean(c.isReadThisMonth);
      if (filterStatus === 'UNREAD') return !c.isReadThisMonth;
      return true;
    });
  }, [activeConsumers, searchableAllConsumers, trimmedQuery, selectedBarangay, filterStatus]);

  const blockedSearchMatchCount = useMemo(() => {
    if (!trimmedQuery) return 0;
    return filteredConsumers.filter((c) => !isValidatedForFieldReading(c)).length;
  }, [filteredConsumers, trimmedQuery]);

  // Keep a stable measurement key so changing filters or search terms doesn't discard row heights
  const dynamicRowHeight = useDynamicRowHeight({
    defaultRowHeight: 210,
    key: 'consumers-directory-v2',
  });

  const getConsumerRowKey = useCallback(
    (index: number, data: ConsumerRowCustomProps) => data.consumers[index]?.id ?? index,
    []
  );

  const consumerRowProps = useMemo<ConsumerRowCustomProps>(
    () => ({
      consumers: filteredConsumers,
      readingSummaryMap,
      onSelectConsumer,
      onStartReading,
    }),
    [filteredConsumers, readingSummaryMap, onSelectConsumer, onStartReading]
  );

  return (
    <div className="h-full min-h-0 flex flex-col max-w-4xl mx-auto w-full px-3.5 sm:px-5 pt-3.5">
      {/* Pinned Search & Filter Controls (never reflows or overlaps list) */}
      <div className="shrink-0 space-y-2.5 pb-3 border-b border-slate-800/80 bg-slate-950">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="flex items-center gap-1.5 text-xs font-bold text-sky-400 hover:text-sky-300 transition active:scale-95 py-1 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Dashboard</span>
          </button>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            Showing <strong className="text-white">{filteredConsumers.length}</strong> of {activeConsumers.length}
          </span>
        </div>

        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-sky-400">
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
            placeholder="Search name, account, or meter tag..."
            className="w-full h-11 bg-slate-900 border border-slate-700/80 focus:border-sky-500 rounded-xl pl-10 pr-10 text-[16px] sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 transition shadow-inner font-sans"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute inset-y-0 right-0 w-10 flex items-center justify-center text-slate-400 hover:text-white transition cursor-pointer"
              title="Clear search"
              aria-label="Clear search query"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Directory Title */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white tracking-[0.005em] leading-tight">
              Consumer Directory
            </h2>
            <p className="text-xs text-slate-300 mt-0.5 truncate">
              Active field meter reading sequence
            </p>
          </div>
          {currentUser && (
            <span className="text-xs font-mono text-sky-300 font-semibold shrink-0 truncate max-w-[45%]">
              {readerRoutes.length > 0
                ? readerRoutes.join(', ')
                : currentUser.zone || 'Assigned Area'}
            </span>
          )}
        </div>

        {/* Status Tabs & Barangay Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setFilterStatus('READY')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                filterStatus === 'READY'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <Droplet className="w-3.5 h-3.5" />
              <span>Active ({activeConsumers.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setFilterStatus('UNREAD')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                filterStatus === 'UNREAD'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Unread</span>
            </button>

            <button
              type="button"
              onClick={() => setFilterStatus('READ')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                filterStatus === 'READ'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Completed</span>
            </button>
          </div>

          {assignedAreaOptions.length > 1 ? (
            <select
              value={selectedBarangay}
              onChange={(e) => setSelectedBarangay(e.target.value)}
              aria-label="Filter by Assigned Barangay"
              className="w-full sm:w-auto sm:ml-auto bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-sky-500"
            >
              <option value="ALL">All Assigned Areas ({assignedAreaOptions.length})</option>
              {assignedAreaOptions.map((b) => (
                <option key={b} value={b}>
                  Brgy. {b}
                </option>
              ))}
            </select>
          ) : assignedAreaOptions.length === 1 ? (
            <div className="sm:ml-auto flex items-center gap-1.5 text-xs font-semibold text-sky-300 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 shrink-0">
              <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Brgy. {assignedAreaOptions[0]}</span>
            </div>
          ) : null}
        </div>

        {blockedSearchMatchCount > 0 && (
          <div className="bg-rose-950/40 border border-rose-900/60 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs text-rose-200">
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span className="truncate">
                Includes {blockedSearchMatchCount} blocked/unavailable {blockedSearchMatchCount === 1 ? 'account' : 'accounts'} (Locked)
              </span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('debug')}
              className="text-rose-300 hover:text-white font-semibold underline shrink-0 cursor-pointer"
            >
              Updates
            </button>
          </div>
        )}
      </div>

      {/* Virtualized Scroll Viewport (locked height avoids container resize shifts) */}
      <div ref={listViewportRef} className="flex-1 min-h-0 pt-3">
        {filteredConsumers.length === 0 ? (
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-8 text-center text-slate-400 space-y-3">
            <AlertCircle className="w-8 h-8 mx-auto text-slate-500" />
            <div className="font-bold text-sm text-slate-300">No Consumers Found</div>
            <p className="text-xs text-slate-500">
              {trimmedQuery
                ? `No matching records found for "${trimmedQuery}".`
                : selectedBarangay !== 'ALL'
                ? `No active consumers in Brgy. ${selectedBarangay} match the active filters.`
                : 'No active consumers match the current filter.'}
            </p>
            {trimmedQuery && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition shadow-sm cursor-pointer active:scale-95"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear Search Filter</span>
              </button>
            )}
          </div>
        ) : (
          <List
            rowComponent={ConsumerDirectoryRow}
            rowCount={filteredConsumers.length}
            rowHeight={dynamicRowHeight}
            rowProps={consumerRowProps}
            rowKey={getConsumerRowKey}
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

export default ConsumersScreen;
