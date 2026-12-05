import { Consumer, MeterReading, AuditLog, AppConfig, StaffUser, ReaderAccount, ReaderStatus, ConnectionStatus, WaterMeterStatus } from '../types';
import { universalApiFetch, getApiEndpoint } from './apiConfig';
import { INITIAL_CONSUMERS as FULL_SEED_CONSUMERS, INITIAL_READERS } from '../data/seedData';
import { SEED_HISTORICAL_READINGS } from '../data/seedReadings';
import { isConsumerInAssignedAreas, isValidatedForFieldReading, parseReadingTimestamp, extractReaderRoutes } from '../constants/routes';

const DB_NAME = 'WDT_MeterReader_DB_v2';
const DB_VERSION = 2;

export class DatabaseHelper {
  private static dbPromise: Promise<IDBDatabase> | null = null;

  private static getDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        // Consumers Store
        let consumerStore: IDBObjectStore;
        if (!db.objectStoreNames.contains('consumers')) {
          consumerStore = db.createObjectStore('consumers', { keyPath: 'id' });
          consumerStore.createIndex('accountNumber', 'accountNumber', { unique: false });
          consumerStore.createIndex('meterSerial', 'meterSerial', { unique: false });
          consumerStore.createIndex('barangay', 'barangay', { unique: false });
          consumerStore.createIndex('routeCode', 'routeCode', { unique: false });
        } else {
          consumerStore = (event.target as IDBOpenDBRequest).transaction!.objectStore('consumers');
          if (consumerStore.indexNames.contains('accountNumber')) {
            consumerStore.deleteIndex('accountNumber');
          }
          consumerStore.createIndex('accountNumber', 'accountNumber', { unique: false });
        }

        // Meter Readings Store
        if (!db.objectStoreNames.contains('readings')) {
          const readingStore = db.createObjectStore('readings', { keyPath: 'id' });
          readingStore.createIndex('consumerId', 'consumerId', { unique: false });
          readingStore.createIndex('accountNumber', 'accountNumber', { unique: false });
          readingStore.createIndex('status', 'status', { unique: false });
          readingStore.createIndex('readingDate', 'readingDate', { unique: false });
        }

        // Audit Logs Store
        if (!db.objectStoreNames.contains('audit_logs')) {
          const logStore = db.createObjectStore('audit_logs', { keyPath: 'id' });
          logStore.createIndex('timestamp', 'timestamp', { unique: false });
        }

        // Config & Key-Value Store
        if (!db.objectStoreNames.contains('keyval')) {
          db.createObjectStore('keyval', { keyPath: 'key' });
        }
      };

      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = () => {
        console.error('IndexedDB open error:', request.error);
        reject(request.error || new Error('Failed to open IndexedDB database'));
      };
    });

    return this.dbPromise;
  }

  // Consumers Operations
  static async saveConsumers(consumers: Consumer[]): Promise<void> {
    if (!consumers || consumers.length === 0) return;
    const db = await this.getDB();

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('consumers', 'readwrite');
        const store = tx.objectStore('consumers');

        // Deduplicate incoming batch by account number and id
        const deduplicatedMap = new Map<string, Consumer>();
        for (const c of consumers) {
          if (!c) continue;
          const acc = (c.accountNumber || '').trim();
          const key = acc ? `acc:${acc.toLowerCase()}` : `id:${c.id || Math.random()}`;
          const existing = deduplicatedMap.get(key);
          if (existing) {
            deduplicatedMap.set(key, { ...existing, ...c });
          } else {
            deduplicatedMap.set(key, c);
          }
        }
        const uniqueConsumers = Array.from(deduplicatedMap.values());

        // Read existing records to match existing IDs if account number already exists
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const existingList: Consumer[] = getAllReq.result || [];
          const accToExistingId = new Map<string, string>();
          existingList.forEach((ec) => {
            if (ec.accountNumber && ec.accountNumber.trim()) {
              accToExistingId.set(ec.accountNumber.trim().toLowerCase(), ec.id);
            }
          });

          uniqueConsumers.forEach((consumer, idx) => {
            const acc = (consumer.accountNumber || '').trim();
            const meter = (consumer.meterNumber || consumer.meterSerial || '').trim();
            const existingId = acc ? accToExistingId.get(acc.toLowerCase()) : undefined;
            const id = existingId || consumer.id || (acc ? `WDT-ACC-${acc.replace(/[^a-zA-Z0-9]/g, '')}` : `WDT-APP-${Date.now()}-${idx}`);

            const normalized: Consumer = {
              ...consumer,
              id,
              accountNumber: acc,
              meterSerial: meter,
              meterNumber: meter,
              category: consumer.category || (consumer as any).consumerType || 'Residential',
              consumerType: (consumer as any).consumerType || consumer.category || 'Residential',
              routeCode: consumer.routeCode || (consumer as any).sitioZone || consumer.barangay || 'Poblacion',
              previousReading: Number(consumer.previousReading || 0),
              previousReadingDate: consumer.previousReadingDate || (consumer as any).lastReadingDate || '2026-10-25',
              previousConsumption: consumer.previousConsumption !== undefined 
                ? Number(consumer.previousConsumption) 
                : (consumer.previousReading > 0 ? Math.min(25, Number(consumer.previousReading)) : 15),
              averageConsumption: Number(consumer.averageConsumption || 18),
              rateCode: consumer.rateCode || 'RES-01',
              status: consumer.status || 'Active',
              lastSyncDate: new Date().toISOString(),
            };

            try {
              store.put(normalized);
            } catch (putErr) {
              console.warn('Could not put consumer:', normalized.id, putErr);
            }
          });
        };

        getAllReq.onerror = () => {
          // Direct fallback if getAll fails
          uniqueConsumers.forEach((consumer, idx) => {
            const acc = (consumer.accountNumber || '').trim();
            const meter = (consumer.meterNumber || consumer.meterSerial || '').trim();
            const id = consumer.id || (acc ? `WDT-ACC-${acc.replace(/[^a-zA-Z0-9]/g, '')}` : `WDT-APP-${Date.now()}-${idx}`);
            const normalized: Consumer = {
              ...consumer,
              id,
              accountNumber: acc,
              meterSerial: meter,
              meterNumber: meter,
              category: consumer.category || 'Residential',
              previousReading: Number(consumer.previousReading || 0),
              lastSyncDate: new Date().toISOString(),
            };
            store.put(normalized);
          });
        };

        tx.oncomplete = () => resolve();
        tx.onerror = (e) => {
          console.warn('saveConsumers transaction completed with notice:', tx.error, e);
          resolve();
        };
        tx.onabort = () => {
          console.warn('saveConsumers transaction aborted gracefully:', tx.error);
          resolve();
        };
      } catch (err) {
        console.warn('saveConsumers caught exception:', err);
        resolve();
      }
    });
  }

  static async getAllConsumers(): Promise<Consumer[]> {
    const db = await this.getDB();
    const [rawConsumers, allReadings] = await Promise.all([
      new Promise<Consumer[]>((resolve, reject) => {
        const tx = db.transaction('consumers', 'readonly');
        const store = tx.objectStore('consumers');
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error || new Error('Failed to load consumers'));
      }),
      new Promise<MeterReading[]>((resolve, reject) => {
        const tx = db.transaction('readings', 'readonly');
        const store = tx.objectStore('readings');
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error || new Error('Failed to load readings'));
      }),
    ]);

    // Sort readings newest first using robust epoch timestamp parsing
    const sortedReadings = [...allReadings].sort((a, b) => {
      const timeA = parseReadingTimestamp(a);
      const timeB = parseReadingTimestamp(b);
      if (timeB !== timeA) return timeB - timeA;
      return (a.accountNumber || a.id || '').localeCompare(b.accountNumber || b.id || '');
    });

    // Deduplicate consumers by accountNumber to guarantee no duplicate name display in mobile
    const seenAccounts = new Set<string>();
    const uniqueConsumers: Consumer[] = [];
    rawConsumers.forEach((c) => {
      const accKey = (c.accountNumber || '').trim().toLowerCase() || (c.id || '').trim().toLowerCase();
      if (!seenAccounts.has(accKey)) {
        seenAccounts.add(accKey);
        uniqueConsumers.push(c);
      }
    });

    return uniqueConsumers.map((consumer) => {
      const accountReadings = sortedReadings.filter((r) => {
        const matchesId = Boolean(r.consumerId && consumer.id && r.consumerId === consumer.id);
        const matchesAcc = Boolean(
          r.accountNumber &&
            consumer.accountNumber &&
            r.accountNumber.trim().toLowerCase() === consumer.accountNumber.trim().toLowerCase()
        );
        return matchesId || matchesAcc;
      });

      const nonRejectedReadings = accountReadings.filter(
        (r) => r.approvalStatus !== 'rejected' && r.status !== 'REJECTED'
      );
      const latestReading = nonRejectedReadings[0] || accountReadings[0];

      // Determine whether this consumer has a reading for the active cycle:
      // 1. Any pending reading (pending_approval / PENDING_SYNC)
      // 2. Consumer explicitly marked isReadThisMonth with a matching reading
      // 3. A newer approved reading whose currentReading exceeds consumer.previousReading
      const currentReading = nonRejectedReadings.find((r) => {
        const isPending =
          r.approvalStatus === 'pending_approval' ||
          r.status === 'PENDING_SYNC';
        if (isPending) return true;

        if (consumer.isReadThisMonth && (r.status === 'APPROVED' || r.approvalStatus === 'approved')) {
          return true;
        }

        if (r.currentReading > Number(consumer.previousReading || 0) && (r.status === 'APPROVED' || r.approvalStatus === 'approved')) {
          return true;
        }

        return false;
      });

      if (currentReading) {
        const effectiveBaseline =
          currentReading.previousReading !== undefined
            ? currentReading.previousReading
            : Number(consumer.previousReading || 0);
        return {
          ...consumer,
          previousReading: Math.max(Number(consumer.previousReading || 0), effectiveBaseline),
          isReadThisMonth: true,
          currentMonthReading: currentReading,
        };
      }

      if (latestReading && latestReading.currentReading > Number(consumer.previousReading || 0)) {
        return {
          ...consumer,
          previousReading: latestReading.currentReading,
        };
      }

      return consumer;
    });
  }

  /**
   * Returns only active, officially validated consumers available for field meter readings.
   * Consumers that have been deactivated or whose water meter status is not active (e.g. damaged, maintenance)
   * are strictly excluded.
   */
  static async getConsumersForReader(routes?: string[] | string | null): Promise<Consumer[]> {
    const normalizedRoutes = Array.isArray(routes)
      ? routes.map((r) => String(r || '').trim()).filter(Boolean)
      : typeof routes === 'string'
      ? routes.split(/[,;|/]+/).map((r) => r.trim()).filter(Boolean)
      : [];

    if (normalizedRoutes.length === 0) {
      return [];
    }

    const all = await this.getAllConsumers();
    return all.filter((c) => isValidatedForFieldReading(c) && isConsumerInAssignedAreas(c, normalizedRoutes));
  }

  /**
   * Returns all consumer records on the assigned route (both active and deactivated/excluded).
   * Useful for viewing status breakdowns or understanding why certain meters are locked.
   */
  static async getAllConsumersForRoute(routes?: string[] | string | null): Promise<Consumer[]> {
    const normalizedRoutes = Array.isArray(routes)
      ? routes.map((r) => String(r || '').trim()).filter(Boolean)
      : typeof routes === 'string'
      ? routes.split(/[,;|/]+/).map((r) => r.trim()).filter(Boolean)
      : [];

    if (normalizedRoutes.length === 0) return [];

    const all = await this.getAllConsumers();
    return all.filter((c) => isConsumerInAssignedAreas(c, normalizedRoutes));
  }

  /**
   * Returns deactivated or disabled consumers on the assigned route.
   */
  static async getDeactivatedConsumersForReader(routes?: string[] | string | null): Promise<Consumer[]> {
    const normalizedRoutes = Array.isArray(routes)
      ? routes.map((r) => String(r || '').trim()).filter(Boolean)
      : typeof routes === 'string'
      ? routes.split(/[,;|/]+/).map((r) => r.trim()).filter(Boolean)
      : [];

    if (normalizedRoutes.length === 0) return [];

    const all = await this.getAllConsumers();
    return all.filter((c) => !isValidatedForFieldReading(c) && isConsumerInAssignedAreas(c, normalizedRoutes));
  }

  /**
   * Updates an individual consumer's account and/or meter status in local IndexedDB.
   */
  static async updateConsumerStatus(
    identifier: string, 
    status: ConnectionStatus, 
    meterStatus?: WaterMeterStatus,
    remarks?: string
  ): Promise<Consumer | null> {
    const db = await this.getDB();
    const cleanId = (identifier || '').toLowerCase().trim();

    return new Promise((resolve, reject) => {
      const tx = db.transaction('consumers', 'readwrite');
      const store = tx.objectStore('consumers');
      const req = store.getAll();

      req.onsuccess = () => {
        const all: Consumer[] = req.result || [];
        const consumer = all.find(
          c => (c.id && c.id.toLowerCase() === cleanId) || 
               (c.accountNumber && c.accountNumber.toLowerCase() === cleanId)
        );

        if (consumer) {
          const updated: Consumer = {
            ...consumer,
            status,
            meterStatus: meterStatus || consumer.meterStatus,
            meterStatusRemarks: remarks !== undefined ? remarks : consumer.meterStatusRemarks,
            lastSyncDate: new Date().toISOString(),
          };
          store.put(updated);
          resolve(updated);
        } else {
          resolve(null);
        }
      };

      req.onerror = () => reject(req.error || new Error('Failed to update consumer status'));
    });
  }

  /**
   * Updates a water meter's operational status across all matching consumer records in local IndexedDB.
   */
  static async updateMeterStatus(
    meterNumber: string, 
    status: WaterMeterStatus, 
    remarks?: string
  ): Promise<Consumer | null> {
    const db = await this.getDB();
    const cleanTag = (meterNumber || '').toUpperCase().trim();

    return new Promise((resolve, reject) => {
      const tx = db.transaction('consumers', 'readwrite');
      const store = tx.objectStore('consumers');
      const req = store.getAll();

      req.onsuccess = () => {
        const all: Consumer[] = req.result || [];
        let matchedConsumer: Consumer | null = null;

        all.forEach((consumer) => {
          const cTag = (consumer.meterNumber || '').toUpperCase().trim();
          const cSerial = (consumer.meterSerial || '').toUpperCase().trim();

          if (cTag === cleanTag || cSerial === cleanTag) {
            const updated: Consumer = {
              ...consumer,
              meterStatus: status,
              meterStatusRemarks: remarks !== undefined ? remarks : consumer.meterStatusRemarks,
              lastSyncDate: new Date().toISOString(),
            };
            store.put(updated);
            matchedConsumer = updated;
          }
        });

        resolve(matchedConsumer);
      };

      req.onerror = () => reject(req.error || new Error('Failed to update meter status'));
    });
  }

  static async getConsumerById(id: string, routes?: string[] | string | null): Promise<Consumer | null> {
    const all = await this.getAllConsumers();
    const consumer = all.find((c) => c.id === id);
    if (consumer && routes && !isConsumerInAssignedAreas(consumer, routes)) {
      return null;
    }
    return consumer || null;
  }

  static async getConsumerByAccountNumber(accNo: string, routes?: string[] | string | null): Promise<Consumer | null> {
    const all = await this.getAllConsumers();
    const consumer = all.find((c) => c.accountNumber === accNo);
    if (consumer && routes && !isConsumerInAssignedAreas(consumer, routes)) {
      return null;
    }
    return consumer || null;
  }

  static async getConsumerByMeterSerial(serial: string, routes?: string[] | string | null): Promise<Consumer | null> {
    const all = await this.getAllConsumers();
    const consumer = all.find((c) => c.meterSerial === serial || c.meterNumber === serial);
    if (consumer && routes && !isConsumerInAssignedAreas(consumer, routes)) {
      return null;
    }
    return consumer || null;
  }

  static async getConsumerByTagOrMeterNumber(tag: string, routes?: string[] | string | null): Promise<Consumer | null> {
    if (!tag) return null;
    const all = routes ? await this.getAllConsumersForRoute(routes) : await this.getAllConsumers();
    const rawClean = tag.trim().toLowerCase();
    const alphanumericOnly = rawClean.replace(/[^a-z0-9]/g, '');

    if (!alphanumericOnly) return null;

    // 1. Exact string match
    const exact = all.find(
      (c) =>
        (c.meterNumber && c.meterNumber.toLowerCase() === rawClean) ||
        (c.meterSerial && c.meterSerial.toLowerCase() === rawClean) ||
        (c.accountNumber && c.accountNumber.toLowerCase() === rawClean) ||
        (c.accountNumber && c.accountNumber.replace(/-/g, '').toLowerCase() === rawClean.replace(/-/g, ''))
    );
    if (exact) return exact;

    // 2. Normalized alphanumeric match
    const GENERIC_LABELS = new Set([
      'tag', 'twd', 'wdt', 'mtr', 'meter', 'water', 'district', 'philippines', 
      'class', 'classb', 'classc', 'iso', 'iso4064', 'lxsg', 'lxsg15', 'barangay', 
      'poblacion', 'baluarte', 'casinglot', 'mohon', 'natumolan', 'stacruz', 'staana', 
      'sugbongcogon', 'gracia', 'rosario', 'misamis', 'oriental', 'serial', 'model'
    ]);

    if (GENERIC_LABELS.has(alphanumericOnly) || GENERIC_LABELS.has(rawClean)) {
      return null;
    }

    const normalizedMatch = all.find((c) => {
      const cTag = (c.meterNumber || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const cSerial = (c.meterSerial || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const cAcc = (c.accountNumber || '').toLowerCase().replace(/[^a-z0-9]/g, '');

      return (
        (cTag && (cTag === alphanumericOnly || (cTag.length >= 4 && alphanumericOnly.includes(cTag)))) ||
        (cSerial && (cSerial === alphanumericOnly || (cSerial.length >= 4 && alphanumericOnly.includes(cSerial)))) ||
        (cAcc && (cAcc === alphanumericOnly || (cAcc.length >= 4 && alphanumericOnly.includes(cAcc))))
      );
    });

    if (normalizedMatch) return normalizedMatch;

    // 3. Numeric digits extraction match (e.g. "01042" matching "TAG-01042")
    const digitsOnly = rawClean.replace(/[^0-9]/g, '');
    if (digitsOnly.length >= 4) {
      const digitMatch = all.find((c) => {
        const cTagDigits = (c.meterNumber || '').replace(/[^0-9]/g, '');
        const cSerialDigits = (c.meterSerial || '').replace(/[^0-9]/g, '');
        const cAccDigits = (c.accountNumber || '').replace(/[^0-9]/g, '');

        return (
          (cTagDigits.length >= 4 && (cTagDigits === digitsOnly || cTagDigits.endsWith(digitsOnly) || digitsOnly.endsWith(cTagDigits))) ||
          (cSerialDigits.length >= 4 && (cSerialDigits === digitsOnly || cSerialDigits.endsWith(digitsOnly) || digitsOnly.endsWith(cSerialDigits))) ||
          (cAccDigits.length >= 4 && cAccDigits === digitsOnly)
        );
      });
      if (digitMatch) return digitMatch;
    }

    return null;
  }

  // Readings Operations
  static async saveReading(reading: MeterReading): Promise<MeterReading> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['readings', 'consumers'], 'readwrite');
      const readingStore = tx.objectStore('readings');
      const consumerStore = tx.objectStore('consumers');

      const getAllReq = readingStore.getAll();
      getAllReq.onsuccess = () => {
        const all: MeterReading[] = getAllReq.result || [];
        const cleanAcc = (reading.accountNumber || '').trim().toLowerCase();
        const cleanMeter = (reading.meterSerial || reading.meterNumber || '').trim().toLowerCase();

        // Check only for an exact ID match or an identical pending value (idempotent retry),
        // NEVER overwrite an older distinct reading (e.g. 10 cu.m.) when a newer reading (e.g. 20 cu.m.) arrives!
        const existingSameReading = all.find((r) => {
          if (r.id === reading.id) return true;
          const isPending =
            r.approvalStatus === 'pending_approval' ||
            r.status === 'PENDING_SYNC';
          if (!isPending) return false;
          const rAcc = (r.accountNumber || '').trim().toLowerCase();
          const rMeter = (r.meterSerial || r.meterNumber || '').trim().toLowerCase();
          const sameConsumer = (cleanAcc && rAcc === cleanAcc) || (cleanMeter && rMeter === cleanMeter);
          return sameConsumer && Number(r.currentReading) === Number(reading.currentReading);
        });

        // If consumer already has prior readings (approved or pending) with a different value,
        // ensure the latest non-rejected reading is treated as the baseline if caller didn't pass a higher baseline.
        const priorAccountReadings = all
          .filter((r) => {
            if (existingSameReading && r.id === existingSameReading.id) return false;
            if (r.id === reading.id) return false;
            if (r.approvalStatus === 'rejected' || r.status === 'REJECTED') return false;
            const rAcc = (r.accountNumber || '').trim().toLowerCase();
            const rMeter = (r.meterSerial || r.meterNumber || '').trim().toLowerCase();
            return (cleanAcc && rAcc === cleanAcc) || (cleanMeter && rMeter === cleanMeter);
          })
          .sort((a, b) => parseReadingTimestamp(b) - parseReadingTimestamp(a));

        const latestPrior = priorAccountReadings[0];
        let baselinePrev = Number(reading.previousReading || 0);
        let computedConsumption = Number(reading.consumption ?? 0);

        if (!existingSameReading && latestPrior && Number(latestPrior.currentReading) > baselinePrev) {
          const priorVal = Number(latestPrior.currentReading);
          if (Number(reading.currentReading) >= priorVal) {
            baselinePrev = priorVal;
            computedConsumption = Number(reading.currentReading) - priorVal;
          } else if (priorVal >= 90000 && Number(reading.currentReading) < 10000) {
            baselinePrev = priorVal;
            computedConsumption = (100000 - priorVal) + Number(reading.currentReading);
          }
        }

        const targetReading: MeterReading = existingSameReading
          ? { ...existingSameReading, ...reading, id: existingSameReading.id }
          : {
              ...reading,
              previousReading: baselinePrev,
              consumption: computedConsumption,
            };

        readingStore.put(targetReading);

        // Update consumer's status for this month with the new baseline -> present reading pair
        const consumerReq = consumerStore.get(targetReading.consumerId);
        consumerReq.onsuccess = () => {
          if (consumerReq.result) {
            const updatedConsumer: Consumer = {
              ...consumerReq.result,
              previousReading: targetReading.previousReading,
              isReadThisMonth: true,
              currentMonthReading: targetReading,
              lastSyncDate: new Date().toISOString(),
            };
            consumerStore.put(updatedConsumer);
          } else {
            // If not found by ID, search by accountNumber index
            try {
              const accIndex = consumerStore.index('accountNumber');
              const accReq = accIndex.get(targetReading.accountNumber);
              accReq.onsuccess = () => {
                if (accReq.result) {
                  const updatedConsumer: Consumer = {
                    ...accReq.result,
                    previousReading: targetReading.previousReading,
                    isReadThisMonth: true,
                    currentMonthReading: targetReading,
                    lastSyncDate: new Date().toISOString(),
                  };
                  consumerStore.put(updatedConsumer);
                }
              };
            } catch (e) {
              console.debug('Account lookup note:', e);
            }
          }
        };

        tx.oncomplete = () => resolve(targetReading);
      };

      getAllReq.onerror = () => {
        readingStore.put(reading);
        tx.oncomplete = () => resolve(reading);
      };

      tx.onerror = () => reject(tx.error || new Error('Transaction error while saving reading'));
    });
  }

  /**
   * Batch stores meter readings (e.g. historical seed readings or synchronized readings) into IndexedDB.
   */
  static async saveReadingsBatch(readings: MeterReading[]): Promise<void> {
    if (!readings || readings.length === 0) return;
    const db = await this.getDB();
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('readings', 'readwrite');
        const store = tx.objectStore('readings');
        readings.forEach((r) => {
          try {
            store.put(r);
          } catch {}
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  /**
   * Retrieves the latest APPROVED reading for a specific water meter identified by Account Number & Meter Number.
   * Its present reading will serve as the previous reading baseline for the next submission cycle.
   */
  static async getLatestApprovedReading(accountNumber: string, meterNumber?: string): Promise<MeterReading | null> {
    const db = await this.getDB();
    const cleanAcc = (accountNumber || '').trim().toLowerCase();
    const cleanMeter = (meterNumber || '').trim().toLowerCase();

    return new Promise((resolve, reject) => {
      const tx = db.transaction('readings', 'readonly');
      const store = tx.objectStore('readings');
      const request = store.getAll();

      request.onsuccess = () => {
        const all: MeterReading[] = request.result || [];
        const approved = all.filter((r) => {
          const isApp = r.approvalStatus === 'approved' || r.status === 'APPROVED';
          if (!isApp) return false;
          const rAcc = (r.accountNumber || '').trim().toLowerCase();
          const rMeter = (r.meterSerial || r.meterNumber || '').trim().toLowerCase();

          return (cleanAcc && rAcc === cleanAcc) || (cleanMeter && (rMeter === cleanMeter || rMeter.includes(cleanMeter) || cleanMeter.includes(rMeter)));
        });

        if (approved.length === 0) {
          resolve(null);
          return;
        }

        // Sort by approvedAt or readingDate descending using robust timestamp parser
        approved.sort((a, b) => {
          const timeA = parseReadingTimestamp(a);
          const timeB = parseReadingTimestamp(b);
          if (timeB !== timeA) return timeB - timeA;
          return (a.id || '').localeCompare(b.id || '');
        });

        resolve(approved[0]);
      };

      request.onerror = () => reject(request.error || new Error('Failed to retrieve approved reading'));
    });
  }

  /**
   * Retrieves the latest non-rejected reading recorded for a consumer/meter (approved OR pending).
   * Used so any existing reading (e.g. 10 cu.m.) immediately acts as the baseline for the next reading (e.g. 20 cu.m.).
   */
  static async getLatestRecordedReading(accountNumber: string, meterNumber?: string): Promise<MeterReading | null> {
    const db = await this.getDB();
    const cleanAcc = (accountNumber || '').trim().toLowerCase();
    const cleanMeter = (meterNumber || '').trim().toLowerCase();

    return new Promise((resolve, reject) => {
      const tx = db.transaction('readings', 'readonly');
      const store = tx.objectStore('readings');
      const request = store.getAll();

      request.onsuccess = () => {
        const all: MeterReading[] = request.result || [];
        const validReadings = all.filter((r) => {
          if (r.approvalStatus === 'rejected' || r.status === 'REJECTED') return false;
          const rAcc = (r.accountNumber || '').trim().toLowerCase();
          const rMeter = (r.meterSerial || r.meterNumber || '').trim().toLowerCase();

          return (
            (cleanAcc && rAcc === cleanAcc) ||
            (cleanMeter && (rMeter === cleanMeter || rMeter.includes(cleanMeter) || cleanMeter.includes(rMeter)))
          );
        });

        if (validReadings.length === 0) {
          resolve(null);
          return;
        }

        validReadings.sort((a, b) => {
          const timeB = parseReadingTimestamp(b);
          const timeA = parseReadingTimestamp(a);
          if (timeB !== timeA) return timeB - timeA;
          if (Number(b.currentReading) !== Number(a.currentReading)) {
            return Number(b.currentReading) - Number(a.currentReading);
          }
          return (b.id || '').localeCompare(a.id || '');
        });

        resolve(validReadings[0]);
      };

      request.onerror = () => reject(request.error || new Error('Failed to retrieve latest reading'));
    });
  }

  /**
   * Retrieves any existing pending reading awaiting admin approval for a specific water meter.
   */
  static async getPendingReadingForMeter(accountNumber: string, meterNumber?: string): Promise<MeterReading | null> {
    const db = await this.getDB();
    const cleanAcc = (accountNumber || '').trim().toLowerCase();
    const cleanMeter = (meterNumber || '').trim().toLowerCase();

    return new Promise((resolve, reject) => {
      const tx = db.transaction('readings', 'readonly');
      const store = tx.objectStore('readings');
      const request = store.getAll();

      request.onsuccess = () => {
        const all: MeterReading[] = request.result || [];
        const pending = all.filter((r) => {
          const isPending = r.approvalStatus === 'pending_approval' || (r.status as string) === 'PENDING_APPROVAL' || r.status === 'PENDING_SYNC';
          if (!isPending) return false;
          const rAcc = (r.accountNumber || '').trim().toLowerCase();
          const rMeter = (r.meterSerial || r.meterNumber || '').trim().toLowerCase();

          return (cleanAcc && rAcc === cleanAcc) || (cleanMeter && (rMeter === cleanMeter || rMeter.includes(cleanMeter) || cleanMeter.includes(rMeter)));
        });

        if (pending.length === 0) {
          resolve(null);
          return;
        }

        pending.sort((a, b) => {
          const timeA = parseReadingTimestamp(a);
          const timeB = parseReadingTimestamp(b);
          if (timeB !== timeA) return timeB - timeA;
          return (a.id || '').localeCompare(b.id || '');
        });

        resolve(pending[0]);
      };

      request.onerror = () => reject(request.error || new Error('Failed to retrieve pending reading'));
    });
  }

  static async getAllReadings(): Promise<MeterReading[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('readings', 'readonly');
      const store = tx.objectStore('readings');
      const request = store.getAll();
      request.onsuccess = () => {
        const rawList: MeterReading[] = request.result || [];

        // Sort in strict chronological order: newest first using parseReadingTimestamp
        const sorted = [...rawList].sort((a, b) => {
          const timeA = parseReadingTimestamp(a);
          const timeB = parseReadingTimestamp(b);
          if (timeB !== timeA) return timeB - timeA;
          return (a.accountNumber || a.id || '').localeCompare(b.accountNumber || b.id || '');
        });

        // Return complete historical reading ledger (sorted newest first) so consumers' past cycles are fully available
        resolve(sorted);
      };
      request.onerror = () => reject(request.error || new Error('Failed to fetch readings'));
    });
  }

  /**
   * Returns only readings that belong to the meter reader's assigned barangays/routes.
   */
  static async getReadingsForReader(routes?: string[] | string | null): Promise<MeterReading[]> {
    const normalizedRoutes = Array.isArray(routes)
      ? routes.map((r) => String(r || '').trim()).filter(Boolean)
      : typeof routes === 'string'
      ? routes.split(/[,;|/]+/).map((r) => r.trim()).filter(Boolean)
      : [];

    if (normalizedRoutes.length === 0) {
      return [];
    }

    const [allReadings, routeConsumers] = await Promise.all([
      this.getAllReadings(),
      this.getAllConsumersForRoute(normalizedRoutes),
    ]);

    const routeAccounts = new Set<string>();
    const routeConsumerIds = new Set<string>();
    const routeMeters = new Set<string>();

    for (const c of routeConsumers) {
      if (c.accountNumber) routeAccounts.add(c.accountNumber.trim().toLowerCase());
      if (c.id) routeConsumerIds.add(c.id.trim().toLowerCase());
      if (c.meterNumber) routeMeters.add(c.meterNumber.trim().toLowerCase());
      if (c.meterSerial) routeMeters.add(c.meterSerial.trim().toLowerCase());
    }

    return allReadings.filter((r) => {
      const hasAreaTag = Boolean(r.barangay || (r as any).route || r.routeCode);
      if (hasAreaTag) {
        return isConsumerInAssignedAreas(
          { barangay: r.barangay || (r as any).route, routeCode: r.routeCode },
          normalizedRoutes
        );
      }

      const acc = (r.accountNumber || '').trim().toLowerCase();
      const cid = (r.consumerId || '').trim().toLowerCase();
      const meter = (r.meterSerial || r.meterNumber || '').trim().toLowerCase();
      return (
        (acc && routeAccounts.has(acc)) ||
        (cid && routeConsumerIds.has(cid)) ||
        (meter && routeMeters.has(meter))
      );
    });
  }

  /**
   * Checks whether a consumer has a reading currently awaiting Admin approval.
   * If true, mobile cannot read or send another reading until admin approves this reading.
   */
  static async hasPendingApprovalReading(accountNumber: string, meterNumber?: string): Promise<{ hasPending: boolean; reading: MeterReading | null }> {
    const pending = await this.getPendingReadingForMeter(accountNumber, meterNumber);
    if (!pending) return { hasPending: false, reading: null };
    const isApproved = pending.approvalStatus === 'approved' || pending.status === 'APPROVED';
    return { hasPending: !isApproved, reading: isApproved ? null : pending };
  }

  static async getPendingReadings(): Promise<MeterReading[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('readings', 'readonly');
      const store = tx.objectStore('readings');
      const index = store.index('status');
      const request = index.getAll('PENDING_SYNC');
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error('Failed to fetch pending sync readings'));
    });
  }

  static async updateReadingsStatus(
    ids: string[],
    status: 'SYNCED' | 'FAILED',
    batchId: string,
    syncTimestamp: string
  ): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('readings', 'readwrite');
      const store = tx.objectStore('readings');

      ids.forEach((id) => {
        const req = store.get(id);
        req.onsuccess = () => {
          if (req.result) {
            const updated: MeterReading = {
              ...req.result,
              status,
              batchId,
              syncTimestamp,
            };
            store.put(updated);
          }
        };
      });

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Updates a meter reading's approval status (approved / rejected) in local IndexedDB.
   * When approved by Admin:
   * 1. The reading's status changes from 'pending_approval' to 'approved' and status to 'APPROVED'.
   * 2. The reading's approved data (approvedAt, approvedBy, billNumber) is persisted.
   * 3. The linked consumer's baseline is saved: previousReading advances to the approved currentReading,
   *    isReadThisMonth is set to true, and currentMonthReading is updated.
   */
  static async updateReadingApprovalStatus(
    readingIdOrAccountNumber: string,
    approvalStatus: 'approved' | 'rejected',
    details?: {
      accountNumber?: string;
      approvedBy?: string;
      approvedAt?: string;
      rejectionReason?: string;
      currentReading?: number;
      previousReading?: number;
      consumption?: number;
    }
  ): Promise<{ reading: MeterReading | null; consumer: Consumer | null }> {
    const db = await this.getDB();
    const cleanKey = (readingIdOrAccountNumber || '').trim().toLowerCase();
    const cleanAccount = (details?.accountNumber || '').trim().toLowerCase();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(['readings', 'consumers'], 'readwrite');
      const readingStore = tx.objectStore('readings');
      const consumerStore = tx.objectStore('consumers');

      const readingReq = readingStore.getAll();
      let matchedReading: MeterReading | null = null;
      let matchedConsumer: Consumer | null = null;

      readingReq.onsuccess = () => {
        const allReadings: MeterReading[] = readingReq.result || [];
        
        // Match ONLY the target reading — NEVER overwrite past cycle history rows!
        const exactIdMatch = cleanKey
          ? allReadings.find((r) => r.id && r.id.toLowerCase() === cleanKey)
          : undefined;

        const accountCandidates = allReadings
          .filter(
            (r) =>
              (cleanKey && (
                (r.accountNumber && r.accountNumber.toLowerCase() === cleanKey) ||
                (r.consumerId && r.consumerId.toLowerCase() === cleanKey)
              )) ||
              (cleanAccount && r.accountNumber && r.accountNumber.toLowerCase() === cleanAccount)
          )
          .sort((a, b) => parseReadingTimestamp(b) - parseReadingTimestamp(a));

        const targetReading =
          exactIdMatch ||
          accountCandidates.find(
            (r) =>
              r.approvalStatus === 'pending_approval' ||
              r.status === 'PENDING_SYNC' ||
              (r.status as string) === 'PENDING_APPROVAL'
          ) ||
          (details?.currentReading !== undefined
            ? accountCandidates.find((r) => Number(r.currentReading) === Number(details.currentReading))
            : accountCandidates[0]);

        const nowIso = details?.approvedAt || new Date().toISOString();
        const adminName = details?.approvedBy || 'Admin Supervisor';

        if (targetReading) {
          const updatedReading: MeterReading = {
            ...targetReading,
            approvalStatus,
            status: approvalStatus === 'approved' ? 'APPROVED' : 'REJECTED',
            approvedAt: approvalStatus === 'approved' ? nowIso : targetReading.approvedAt,
            approvedBy: approvalStatus === 'approved' ? adminName : targetReading.approvedBy,
            remarks: details?.rejectionReason || targetReading.remarks,
            currentReading: details?.currentReading !== undefined ? details.currentReading : targetReading.currentReading,
            previousReading: details?.previousReading !== undefined ? details.previousReading : targetReading.previousReading,
            consumption: details?.consumption !== undefined ? details.consumption : targetReading.consumption,
          };

          readingStore.put(updatedReading);
          matchedReading = updatedReading;

          // Find linked consumer to save approved data & advance baseline
          const consumerReq = consumerStore.getAll();
          consumerReq.onsuccess = () => {
            const allConsumers: Consumer[] = consumerReq.result || [];
            matchedConsumer = allConsumers.find(
              (c) =>
                (matchedReading && (c.id === matchedReading.consumerId || c.accountNumber === matchedReading.accountNumber)) ||
                (cleanAccount && c.accountNumber && c.accountNumber.toLowerCase() === cleanAccount) ||
                (cleanKey && ((c.id && c.id.toLowerCase() === cleanKey) || (c.accountNumber && c.accountNumber.toLowerCase() === cleanKey)))
            ) || null;

            if (matchedConsumer && matchedReading) {
              const updatedConsumer: Consumer = {
                ...matchedConsumer,
                // Advance consumer baseline so next reading cycle uses this approved reading
                previousReading: approvalStatus === 'approved' 
                  ? matchedReading.currentReading 
                  : matchedConsumer.previousReading,
                previousConsumption: approvalStatus === 'approved' 
                  ? matchedReading.consumption 
                  : matchedConsumer.previousConsumption,
                previousReadingDate: approvalStatus === 'approved' 
                  ? (matchedReading.readingDate || nowIso.split('T')[0]) 
                  : matchedConsumer.previousReadingDate,
                isReadThisMonth: approvalStatus === 'approved',
                currentMonthReading: matchedReading,
                lastSyncDate: nowIso,
              };

              consumerStore.put(updatedConsumer);
              matchedConsumer = updatedConsumer;
            }
          };
        } else {
          // If reading was not found directly in reading store, still check if consumer exists to update baseline
          const consumerReq = consumerStore.getAll();
          consumerReq.onsuccess = () => {
            const allConsumers: Consumer[] = consumerReq.result || [];
            matchedConsumer = allConsumers.find(
              (c) =>
                (cleanAccount && c.accountNumber && c.accountNumber.toLowerCase() === cleanAccount) ||
                (cleanKey && ((c.id && c.id.toLowerCase() === cleanKey) || (c.accountNumber && c.accountNumber.toLowerCase() === cleanKey)))
            ) || null;

            if (matchedConsumer && approvalStatus === 'approved' && details?.currentReading !== undefined) {
              const prev = details.previousReading !== undefined ? details.previousReading : matchedConsumer.previousReading;
              const curr = details.currentReading;
              const cons = details.consumption !== undefined ? details.consumption : Math.max(0, curr - prev);
              
              const syntheticId =
                readingIdOrAccountNumber && cleanKey !== cleanAccount
                  ? readingIdOrAccountNumber
                  : `RDG-APP-${matchedConsumer.accountNumber.replace(/[^a-zA-Z0-9]/g, '')}-${curr}`;

              const syntheticReading: MeterReading = {
                id: syntheticId,
                consumerId: matchedConsumer.id,
                accountNumber: matchedConsumer.accountNumber,
                consumerName: matchedConsumer.name,
                meterSerial: matchedConsumer.meterSerial,
                category: matchedConsumer.category,
                barangay: matchedConsumer.barangay,
                routeCode: matchedConsumer.routeCode,
                previousReading: prev,
                currentReading: curr,
                consumption: cons,
                readingDate: nowIso.split('T')[0],
                readingTime: new Date(nowIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                readerId: 'ADMIN_APPROVED',
                readerName: adminName,
                gpsCoordinates: matchedConsumer.gpsCoordinates || { lat: 8.5398, lng: 124.7523 },
                meterCondition: 'NORMAL',
                approvalStatus: 'approved',
                status: 'APPROVED',
                approvedAt: nowIso,
                approvedBy: adminName,
                billCalculation: {
                  consumption: cons,
                  minimumCharge: 0,
                  commodityCharge: 0,
                  breakdown: [],
                  subTotal: 0,
                  environmentalFee: 0,
                  franchiseTax: 0,
                  maintenanceFee: 10,
                  seniorDiscount: 0,
                  totalAmountDue: 0,
                  penaltyAfterDue: 0,
                  grossAmountAfterDue: 0,
                  billingPeriod: nowIso.slice(0, 7),
                  dueDate: '',
                  disconnectionDate: '',
                },
              };

              readingStore.put(syntheticReading);
              matchedReading = syntheticReading;

              const updatedConsumer: Consumer = {
                ...matchedConsumer,
                previousReading: curr,
                previousConsumption: cons,
                previousReadingDate: nowIso.split('T')[0],
                isReadThisMonth: true,
                currentMonthReading: syntheticReading,
                lastSyncDate: nowIso,
              };

              consumerStore.put(updatedConsumer);
              matchedConsumer = updatedConsumer;
            }
          };
        }
      };

      tx.oncomplete = () => resolve({ reading: matchedReading, consumer: matchedConsumer });
      tx.onerror = () => reject(tx.error || new Error('Transaction error while updating reading approval status'));
    });
  }

  // Audit Logs
  static async addAuditLog(log: AuditLog): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('audit_logs', 'readwrite');
      const store = tx.objectStore('audit_logs');
      store.put(log);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to add audit log'));
    });
  }

  static async getAllAuditLogs(): Promise<AuditLog[]> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('audit_logs', 'readonly');
      const store = tx.objectStore('audit_logs');
      const request = store.getAll();
      request.onsuccess = () => {
        const logs = request.result || [];
        logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        resolve(logs);
      };
      request.onerror = () => reject(request.error || new Error('Failed to get audit logs'));
    });
  }

  // Key-Value Session / Config Storage
  static async setItem(key: string, value: any): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('keyval', 'readwrite');
      const store = tx.objectStore('keyval');
      store.put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to save session item'));
    });
  }

  static async getItem<T>(key: string, defaultValue: T): Promise<T> {
    try {
      const db = await this.getDB();
      return new Promise((resolve) => {
        const tx = db.transaction('keyval', 'readonly');
        const store = tx.objectStore('keyval');
        const req = store.get(key);
        req.onsuccess = () => {
          if (req.result && req.result.value !== undefined) {
            resolve(req.result.value as T);
          } else {
            resolve(defaultValue);
          }
        };
        req.onerror = () => resolve(defaultValue);
      });
    } catch {
      return defaultValue;
    }
  }

  private static LEGACY_SEED_IDS = new Set((INITIAL_READERS as any[]).map(r => String(r.id || '').toLowerCase()));

  // Local Registered Readers (only real synced or pending offline registrations; never force-injects fake all-occupied seed readers)
  static async getLocalReaders(): Promise<ReaderAccount[]> {
    try {
      const fromDB = await this.getItem<ReaderAccount[]>('twd_registered_readers', []);
      let fromLS: ReaderAccount[] = [];
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem('twd_registered_readers');
        if (raw) {
          try { fromLS = JSON.parse(raw); } catch { /* ignore */ }
        }
      }

      const map = new Map<string, ReaderAccount>();
      [...(fromDB || []), ...(fromLS || [])].forEach((r) => {
        if (!r) return;
        const rId = String(r.id || '').toLowerCase();
        // Drop legacy fake seed readers unless explicitly flagged as synced from live server or pending local
        if (this.LEGACY_SEED_IDS.has(rId) && !(r as any).mobileSynced && !(r as any).pendingCentralSync) {
          return;
        }
        const key = (r.username || r.id || '').toLowerCase();
        if (key) map.set(key, r);
      });
      return Array.from(map.values());
    } catch {
      return [];
    }
  }

  // Authoritatively replace cached reader list from Central Server (preserving only unsynced pending offline registrations)
  static async replaceLocalReaders(serverReaders: ReaderAccount[]): Promise<ReaderAccount[]> {
    try {
      const existing = await this.getLocalReaders();
      const pendingOffline = existing.filter((r: any) => Boolean(r?.pendingCentralSync));

      const map = new Map<string, ReaderAccount>();
      for (const sr of serverReaders || []) {
        if (!sr) continue;
        const key = (sr.username || sr.id || '').toLowerCase();
        if (key) {
          const normalizedRoutes = extractReaderRoutes(sr);
          map.set(key, {
            ...sr,
            assignedRoutes: normalizedRoutes,
            zone: normalizedRoutes.join(', '),
            mobileSynced: true,
          } as any);
        }
      }
      for (const pr of pendingOffline) {
        const key = (pr.username || pr.id || '').toLowerCase();
        if (key && !map.has(key)) {
          map.set(key, pr);
        }
      }

      const nextList = Array.from(map.values());
      await this.setItem('twd_registered_readers', nextList);
      if (typeof window !== 'undefined') {
        localStorage.setItem('twd_registered_readers', JSON.stringify(nextList));
      }
      return nextList;
    } catch (err) {
      console.warn('Error replacing local readers:', err);
      return serverReaders || [];
    }
  }

  static async saveLocalReader(reader: ReaderAccount): Promise<void> {
    try {
      const existing = await this.getLocalReaders();
      const updated = existing.filter(
        r => ((r.username && reader.username) ? r.username.toLowerCase() !== reader.username.toLowerCase() : true) && 
             ((r.id && reader.id) ? r.id.toLowerCase() !== reader.id.toLowerCase() : true)
      );
      updated.push(reader);

      await this.setItem('twd_registered_readers', updated);
      if (typeof window !== 'undefined') {
        localStorage.setItem('twd_registered_readers', JSON.stringify(updated));
        localStorage.setItem('twd_reader_id', reader.id);
        localStorage.setItem('twd_reader_status', reader.status);
      }
    } catch (err) {
      console.warn('Error saving local reader:', err);
    }
  }

  static async updateLocalReaderStatus(
    identifier: string, 
    status: ReaderStatus, 
    assignedRoutes?: string[],
    approvedBy?: string
  ): Promise<ReaderAccount | null> {
    try {
      const readers = await this.getLocalReaders();
      let updatedReader: ReaderAccount | null = null;
      const cleanId = (identifier || '').toLowerCase();
      const updated = readers.map((r) => {
        if (
          (r.id && r.id.toLowerCase() === cleanId) ||
          (r.username && r.username.toLowerCase() === cleanId) ||
          (r.employeeId && r.employeeId.toLowerCase() === cleanId)
        ) {
          const isDeactivating = status === 'terminated' || status === 'rejected';
          const updatedRoutes = isDeactivating
            ? (assignedRoutes !== undefined ? assignedRoutes : [])
            : (assignedRoutes && assignedRoutes.length > 0 ? assignedRoutes : r.assignedRoutes);

          const mod = {
            ...r,
            status,
            assignedRoutes: updatedRoutes,
            previousAssignedRoutes: isDeactivating && r.assignedRoutes && r.assignedRoutes.length > 0
              ? r.assignedRoutes
              : (r as any).previousAssignedRoutes,
            approvedAt: status === 'active' ? new Date().toISOString() : r.approvedAt,
            approvedBy: approvedBy || 'Admin Supervisor',
          };
          updatedReader = mod;
          return mod;
        }
        return r;
      });

      await this.setItem('twd_registered_readers', updated);
      if (typeof window !== 'undefined') {
        localStorage.setItem('twd_registered_readers', JSON.stringify(updated));
        if (updatedReader) {
          localStorage.setItem('twd_reader_status', status);
        }
      }
      return updatedReader;
    } catch {
      return null;
    }
  }

  // Initial Seed Consumers for Tagoloan Water District (WDT), Misamis Oriental (All Barangays)
  private static DEFAULT_SEED_CONSUMERS: Consumer[] = [...(FULL_SEED_CONSUMERS as unknown as Consumer[])];

  // Initialize Database Helper and synchronize real consumers strictly for active reader routes
  static async init(
    routes?: string[] | string | null,
    reader?: { id?: string; username?: string } | null
  ): Promise<void> {
    try {
      const existing = await this.getAllConsumers();
      const needsFullSync = !existing || existing.length < 30;

      if (needsFullSync) {
        await this.saveConsumers(this.DEFAULT_SEED_CONSUMERS);
      } else {
        const missing = this.DEFAULT_SEED_CONSUMERS.filter(
          (sc) => !existing.some((ec) => ec.id === sc.id || ec.accountNumber === sc.accountNumber)
        );
        if (missing.length > 0) {
          await this.saveConsumers(missing);
        }
      }

      const existingReadings = await this.getAllReadings();
      if (!existingReadings || existingReadings.length === 0) {
        await this.saveReadingsBatch(SEED_HISTORICAL_READINGS);
      }

      const normalizedRoutes = Array.isArray(routes)
        ? routes.map((r) => String(r || '').trim()).filter(Boolean)
        : typeof routes === 'string'
        ? routes.split(/[,;|/]+/).map((r) => r.trim()).filter(Boolean)
        : [];

      // Only pull consumer updates from the server when a logged-in reader's assigned routes are known
      if (normalizedRoutes.length > 0) {
        try {
          const params = new URLSearchParams();
          params.append('zones', normalizedRoutes.join(','));
          params.append('includeInactive', 'true');
          if (reader?.id) params.append('readerId', reader.id);
          if (reader?.username) params.append('username', reader.username);

          const res = await universalApiFetch(`/api/consumers?${params.toString()}`, {
            headers: {
              'Accept': 'application/json',
              ...(reader?.id ? { 'x-reader-id': reader.id } : {}),
              'x-assigned-routes': normalizedRoutes.join(','),
            },
          });
          if (res.ok) {
            const data = await res.json();
            const serverConsumers = data?.consumers || data?.data;
            if (Array.isArray(serverConsumers) && serverConsumers.length > 0) {
              const scoped = serverConsumers.filter((c) => isConsumerInAssignedAreas(c, normalizedRoutes));
              if (scoped.length > 0) {
                await this.saveConsumers(scoped);
              }
            }
          }
        } catch {
          // Offline fallback is already loaded
        }
      }
    } catch (err) {
      console.warn('DatabaseHelper init error:', err);
    }
  }

  // Database Reset & Clear
  static async clearAllData(): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['consumers', 'readings', 'audit_logs', 'keyval'], 'readwrite');
      tx.objectStore('consumers').clear();
      tx.objectStore('readings').clear();
      tx.objectStore('audit_logs').clear();
      tx.objectStore('keyval').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to clear database'));
    });
  }
}
