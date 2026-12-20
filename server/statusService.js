import { SERVICE_CATALOG } from './catalog.js';
import {
  decodeTextBuffer,
  parseAppleStatus,
  parseAwsHealth,
  parseAzureDevOps,
  parseAzureRss,
  parseBetterStack,
  parseGitLabStatusIo,
  parseGoogleIncidents,
  parseHerokuStatus,
  parseMetaOrgs,
  parsePlayStationStatus,
  parseSlackStatus,
  parseStatuspageV2,
  parseStripeStatus,
  parseXboxXml,
  worstStatus,
} from './parsers.js';
import { buildVerificationLinks } from './social.js';

const CACHE_TTL_MS = 40 * 1000;
const STALE_MAX_MS = 5 * 60 * 1000;
const AUTO_SYNC_INTERVAL_MS = 45 * 1000;
const FETCH_CONCURRENCY = 36;

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let idx = 0;
  async function next() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, next));
  return results;
}

async function fetchLiveServiceStatus(def) {
  const started = performance.now();
  try {
    if (def.productsUrl) {
      // Optionally fetched below in parallel inside fetchLiveServiceStatus
    }
    const reqUa = def.feedType === 'http-probe'
      ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      : 'Outage365/2.0 (+https://outage365.local)';
    const [res, prodData] = await Promise.all([
      fetch(def.feedUrl, {
        headers: {
          'User-Agent': reqUa,
          Accept: def.feedType === 'http-probe'
            ? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
            : 'application/json, application/xml, text/xml, text/plain, */*',
        },
        signal: AbortSignal.timeout(8500),
      }),
      def.productsUrl
        ? fetch(def.productsUrl, {
            headers: { 'User-Agent': 'Outage365/2.0 (+https://outage365.local)' },
            signal: AbortSignal.timeout(6000),
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const latencyMs = Math.round(performance.now() - started);
    const isOkHttp = res.ok || (Array.isArray(def.okStatuses) && def.okStatuses.includes(res.status));
    if (!isOkHttp) {
      return {
        status: def.feedType === 'http-probe' ? (res.status >= 500 ? 'outage' : 'degraded') : 'unknown',
        latencyMs,
        sourceState: 'unreachable',
        httpStatus: res.status,
        subServices: def.baselineSubServices.map((s) => ({ ...s, status: 'unknown', updatedAt: null })),
        activeIncidents: [],
        recentIncidents: [],
        maintenances: [],
        error: `HTTP ${res.status}`,
      };
    }

    if (def.feedType === 'http-probe') {
      return {
        status: 'operational',
        latencyMs,
        sourceState: 'live-probe',
        httpStatus: res.status,
        subServices: def.baselineSubServices.map((s) => ({
          ...s,
          status: 'operational',
          updatedAt: new Date().toISOString(),
        })),
        activeIncidents: [],
        recentIncidents: [],
        maintenances: [],
      };
    }

    const buf = await res.arrayBuffer();
    const rawText = decodeTextBuffer(buf);

    let parsed;
    if (def.feedType === 'azure-rss') {
      parsed = parseAzureRss(rawText, def.baselineSubServices);
    } else if (def.feedType === 'xbox-xml') {
      parsed = parseXboxXml(rawText, def.baselineSubServices);
    } else {
      const json = JSON.parse(rawText);
      switch (def.feedType) {
        case 'statuspage':
          parsed = parseStatuspageV2(json, def.baselineSubServices);
          break;
        case 'google-incidents':
          parsed = parseGoogleIncidents(json, def.baselineSubServices, {
            isSeoFeed: def.id === 'google-search',
            products: prodData?.products || [],
          });
          break;
        case 'aws-health':
          parsed = parseAwsHealth(json, def.baselineSubServices);
          break;
        case 'meta-orgs':
          parsed = parseMetaOrgs(json);
          break;
        case 'stripe':
          parsed = parseStripeStatus(json, def.baselineSubServices);
          break;
        case 'slack':
          parsed = parseSlackStatus(json, def.baselineSubServices);
          break;
        case 'azure-devops':
          parsed = parseAzureDevOps(json);
          break;
        case 'apple-status':
          parsed = parseAppleStatus(json);
          break;
        case 'gitlab-statusio':
          parsed = parseGitLabStatusIo(json);
          break;
        case 'heroku':
          parsed = parseHerokuStatus(json);
          break;
        case 'psn-json':
          parsed = parsePlayStationStatus(json, def.baselineSubServices);
          break;
        case 'betterstack':
          parsed = parseBetterStack(json, def.baselineSubServices);
          break;
        default:
          parsed = {
            status: 'operational',
            subServices: def.baselineSubServices.map((s) => ({ ...s, status: 'operational', updatedAt: null })),
            activeIncidents: [],
            recentIncidents: [],
            maintenances: [],
          };
      }
    }

    return {
      ...parsed,
      latencyMs,
      sourceState: 'live-api',
      httpStatus: res.status,
    };
  } catch (err) {
    return {
      status: def.feedType === 'http-probe' ? 'outage' : 'unknown',
      latencyMs: Math.round(performance.now() - started),
      sourceState: 'unreachable',
      httpStatus: 0,
      subServices: def.baselineSubServices.map((s) => ({ ...s, status: 'unknown', updatedAt: null })),
      activeIncidents: [],
      recentIncidents: [],
      maintenances: [],
      error: err.name === 'TimeoutError' ? 'Feed timed out' : err.message,
    };
  }
}

export function createStatusService(store) {
  let cache = { fetchedAt: 0, services: null };
  let inflight = null;
  let syncTimer = null;
  let cycleCount = 0;
  let lastCycleDurationMs = 0;
  let nextSyncAt = null;
  const automationLog = [];
  const listeners = new Set();

  function pushLog(entry) {
    automationLog.unshift({
      id: `auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    if (automationLog.length > 40) automationLog.length = 40;
  }

  function notifyListeners(payload) {
    for (const fn of listeners) {
      try {
        fn(payload);
      } catch {
        // Ignore broken SSE listener
      }
    }
  }

  async function pollOnce() {
    if (inflight) return inflight;

    inflight = (async () => {
      const started = performance.now();
      const prevServices = cache.services;
      const storeData = await store.read();
      const definitions = [...SERVICE_CATALOG, ...storeData.customServices];

      const settled = await runWithConcurrency(definitions, FETCH_CONCURRENCY, async (def) => {
        const telemetry = await fetchLiveServiceStatus(def);
        return {
          id: def.id,
          name: def.name,
          shortName: def.shortName,
          category: def.category,
          accent: def.accent,
          feedType: def.feedType,
          feedUrl: def.feedUrl,
          statusPageUrl: def.statusPageUrl,
          logoDomain: def.logoDomain,
          keywords: def.keywords || [],
          subreddits: def.subreddits,
          xQuery: def.xQuery,
          mastodonTag: def.mastodonTag,
          hnQuery: def.hnQuery,
          workarounds: def.workarounds || [],
          alternatives: def.alternatives || [],
          verificationLinks: buildVerificationLinks(def),
          isCustom: Boolean(def.createdAt),
          checkedAt: new Date().toISOString(),
          ...telemetry,
        };
      });

      cycleCount += 1;
      lastCycleDurationMs = Math.round(performance.now() - started);

      if (!prevServices) {
        const issueCount = settled.filter((s) => s.status === 'degraded' || s.status === 'outage').length;
        const totalSubs = settled.reduce((acc, s) => acc + s.subServices.length, 0);
        pushLog({
          kind: 'sync',
          serviceId: 'system',
          serviceName: 'Outage 365 Auto-Pilot',
          detail: `Initial sweep completed: ${settled.length} providers (${totalSubs} sub-services), ${issueCount} active disruption(s) detected in ${lastCycleDurationMs}ms.`,
        });
      } else {
        const prevMap = new Map(prevServices.map((s) => [s.id, s]));
        for (const curr of settled) {
          const prev = prevMap.get(curr.id);
          if (!prev) {
            pushLog({
              kind: 'discovered',
              serviceId: curr.id,
              serviceName: curr.name,
              detail: `Enrolled "${curr.name}" into 30s autonomous monitoring (${curr.status}).`,
            });
            continue;
          }
          if (prev.status !== curr.status) {
            pushLog({
              kind: curr.status === 'operational' ? 'resolved' : 'alert',
              serviceId: curr.id,
              serviceName: curr.name,
              detail: `Status changed automatically: ${prev.status} -> ${curr.status}.`,
            });
          } else if (curr.activeIncidents.length > prev.activeIncidents.length) {
            pushLog({
              kind: 'alert',
              serviceId: curr.id,
              serviceName: curr.name,
              detail: `New incident detected: ${curr.activeIncidents[0]?.title || 'Active event'}.`,
            });
          } else if (
            curr.activeIncidents.length > 0 &&
            (curr.activeIncidents[0]?.summary !== prev.activeIncidents[0]?.summary ||
              (curr.activeIncidents[0]?.updates?.length || 0) > (prev.activeIncidents[0]?.updates?.length || 0))
          ) {
            pushLog({
              kind: 'alert',
              serviceId: curr.id,
              serviceName: curr.name,
              detail: `Live update on ${curr.activeIncidents[0]?.title}: ${String(curr.activeIncidents[0]?.summary || '').slice(0, 95)}`,
            });
          }
        }
      }

      cache = { fetchedAt: Date.now(), services: settled };
      nextSyncAt = new Date(Date.now() + AUTO_SYNC_INTERVAL_MS).toISOString();
      if (listeners.size > 0) {
        const enriched = await enrichWithStore(settled);
        notifyListeners(enriched);
      }
      return settled;
    })();

    try {
      return await inflight;
    } finally {
      inflight = null;
    }
  }

  async function refreshAll(force = false) {
    const now = Date.now();
    const age = now - cache.fetchedAt;

    if (!force && cache.services && age < CACHE_TTL_MS) {
      return enrichWithStore(cache.services);
    }

    // Stale-while-revalidate: serve recent cache immediately while updating in background
    if (!force && cache.services && age < STALE_MAX_MS) {
      pollOnce().catch(() => {});
      return enrichWithStore(cache.services);
    }

    const base = await pollOnce();
    return enrichWithStore(base);
  }

  async function enrichWithStore(baseServices) {
    const storeData = await store.read();
    const counts = await store.getCommunityCounts();
    const customMaintByService = new Map();

    for (const m of storeData.customMaintenances) {
      const list = customMaintByService.get(m.serviceId) || [];
      list.push(m);
      customMaintByService.set(m.serviceId, list);
    }

    const services = baseServices.map((svc) => {
      const extraMaint = customMaintByService.get(svc.id) || [];
      const mergedMaint = [...extraMaint, ...(svc.maintenances || [])];
      const hasInProgressCustom = extraMaint.some((m) => m.status === 'in_progress');
      const status = hasInProgressCustom ? worstStatus([svc.status, 'maintenance']) : svc.status;

      const totalSub = svc.subServices.length;
      const issueSub = svc.subServices.filter((s) => s.status !== 'operational' && s.status !== 'unknown').length;
      const healthySub = svc.subServices.filter((s) => s.status === 'operational').length;

      return {
        ...svc,
        status,
        maintenances: mergedMaint,
        communityReports24h: counts[svc.id] || 0,
        subServiceCounts: {
          total: totalSub,
          healthy: healthySub,
          issues: issueSub,
        },
      };
    });

    const summary = {
      totalServices: services.length,
      operational: services.filter((s) => s.status === 'operational').length,
      degraded: services.filter((s) => s.status === 'degraded').length,
      outage: services.filter((s) => s.status === 'outage').length,
      maintenance: services.filter((s) => s.status === 'maintenance').length,
      unknown: services.filter((s) => s.status === 'unknown').length,
      totalSubServices: services.reduce((acc, s) => acc + s.subServices.length, 0),
      activeIncidents: services.reduce((acc, s) => acc + s.activeIncidents.length, 0),
      plannedUpdates:
        services.reduce((acc, s) => acc + s.maintenances.length, 0) +
        (customMaintByService.get('custom')?.length || 0),
      lastUpdatedAt: new Date(cache.fetchedAt || Date.now()).toISOString(),
      nextSyncAt: nextSyncAt || new Date(Date.now() + AUTO_SYNC_INTERVAL_MS).toISOString(),
      syncIntervalSec: Math.round(AUTO_SYNC_INTERVAL_MS / 1000),
      cycleCount,
      lastCycleDurationMs,
      isSyncing: Boolean(inflight),
      autoSyncActive: Boolean(syncTimer),
    };

    return {
      summary,
      services,
      customMaintenances: storeData.customMaintenances,
      automationLog: [...automationLog],
    };
  }

  return {
    getAll: refreshAll,
    async getById(id) {
      const data = await refreshAll(false);
      return data.services.find((s) => s.id === id) || null;
    },
    invalidateCache() {
      cache.fetchedAt = 0;
    },
    warmCache() {
      return pollOnce().catch(() => {});
    },
    startAutoSync(intervalMs = AUTO_SYNC_INTERVAL_MS) {
      if (syncTimer) return;
      nextSyncAt = new Date(Date.now() + intervalMs).toISOString();
      pollOnce().catch(() => {});
      syncTimer = setInterval(() => {
        pollOnce().catch(() => {});
      }, intervalMs);
      syncTimer.unref?.();
    },
    stopAutoSync() {
      if (syncTimer) {
        clearInterval(syncTimer);
        syncTimer = null;
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
