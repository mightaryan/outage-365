import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  ExternalLink,
  Layers,
  Newspaper,
  Plus,
  Radar,
  Radio,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AutomationEvent,
  DiscoverCompanyResponse,
  GlobalSummary,
  MaintenanceItem,
  NewsTrackerItem,
  ServiceRecord,
} from './types';
import { SpectrumRing3D } from './components/SpectrumRing3D';
import { ServiceCard } from './components/ServiceCard';
import { BrandLogo } from './components/BrandLogo';
import { STATUS_META, formatRelativeTime } from './utils/status';
import { parseSummary } from './utils/formatSummary';
import { getCompanyLogoUrl } from './utils/logos';
import {
  createCustomService,
  detectBackendAvailable,
  discoverCompany,
  fetchNewsSnapshot,
  fetchServicesSnapshot,
  getHealthEndpointHref,
  getTelemetryMode,
  removeCustomService,
  reportServiceOutage,
  type TelemetryMode,
} from './lib/apiClient';

const Telemetry3DStage = lazy(() =>
  import('./components/Telemetry3DStage').then((m) => ({ default: m.Telemetry3DStage }))
);
const ServiceDrawer = lazy(() =>
  import('./components/ServiceDrawer').then((m) => ({ default: m.ServiceDrawer }))
);
const NewsTrackerView = lazy(() =>
  import('./components/NewsTrackerView').then((m) => ({ default: m.NewsTrackerView }))
);
const AutoWatchModal = lazy(() =>
  import('./components/AutoWatchModal').then((m) => ({ default: m.AutoWatchModal }))
);

type ActiveView = 'monitor' | 'news';

const MAANG_PRIORITY_IDS = [
  'meta',
  'aws',
  'apple',
  'netflix',
  'google-search',
  'google-cloud',
  'google-workspace',
  'gemini',
] as const;

const MAANG_RANK = new Map<string, number>(MAANG_PRIORITY_IDS.map((id, idx) => [id, idx]));

const QUICK_JUMP_IDS = [
  { id: 'openai', label: 'OpenAI' },
  { id: 'aws', label: 'AWS' },
  { id: 'microsoft-identity', label: 'Microsoft' },
  { id: 'cloudflare', label: 'Cloudflare' },
  { id: 'anthropic', label: 'Claude' },
  { id: 'databricks', label: 'Databricks' },
  { id: 'salesforce', label: 'Salesforce' },
];

type LandingNewsTab = 'all' | 'news' | 'blog';

export function App() {
  const [view, setView] = useState<ActiveView>('monitor');
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [summary, setSummary] = useState<GlobalSummary | null>(null);
  const [maintenances, setMaintenances] = useState<MaintenanceItem[]>([]);
  const [automationLog, setAutomationLog] = useState<AutomationEvent[]>([]);
  const [articles, setArticles] = useState<NewsTrackerItem[]>([]);
  const [featureTracker, setFeatureTracker] = useState<NewsTrackerItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const [sseConnected, setSseConnected] = useState(false);
  const [countdownSec, setCountdownSec] = useState(30);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [watchModalOpen, setWatchModalOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(48);
  const [landingNewsTab, setLandingNewsTab] = useState<LandingNewsTab>('all');
  const [discovering, setDiscovering] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discoverResult, setDiscoverResult] = useState<DiscoverCompanyResponse | null>(null);
  const [enrollingDiscover, setEnrollingDiscover] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [telemetryMode, setTelemetryMode] = useState<TelemetryMode>('unknown');
  const servicesRef = useRef<ServiceRecord[]>([]);

  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDiscoverResult(null);
    setDiscoverError(null);
    setVisibleLimit(48);
  }, [query, categoryFilter]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const applySnapshot = useCallback(
    (svcData: {
      services?: ServiceRecord[];
      categories?: string[];
      summary?: GlobalSummary;
      automationLog?: AutomationEvent[];
      customMaintenances?: MaintenanceItem[];
    }) => {
      if (svcData.services) {
        servicesRef.current = svcData.services;
        setServices(svcData.services);
      }
      if (svcData.categories) setCategories(svcData.categories);
      if (svcData.summary) setSummary(svcData.summary);
      if (svcData.automationLog) setAutomationLog(svcData.automationLog);
      if (svcData.services) {
        const items: MaintenanceItem[] = [];
        for (const svc of svcData.services) {
          for (const m of svc.maintenances || []) {
            items.push({
              ...m,
              serviceId: m.serviceId || svc.id,
              serviceName: m.serviceName || svc.name,
              category: svc.category,
            });
          }
        }
        for (const m of svcData.customMaintenances || []) {
          if (m.serviceId === 'custom') items.push({ ...m, category: 'Custom' });
        }
        items.sort((a, b) => new Date(b.scheduledFor || 0).getTime() - new Date(a.scheduledFor || 0).getTime());
        setMaintenances(items);
      }
      setLoading(false);
      setError(null);
    },
    []
  );

  const loadServices = useCallback(
    async (force = false) => {
      try {
        const svcData = await fetchServicesSnapshot(force);
        setTelemetryMode(getTelemetryMode());
        applySnapshot(svcData);
        return svcData;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reach Outage 365 backend');
        setLoading(false);
        return null;
      }
    },
    [applySnapshot]
  );

  const loadNews = useCallback(async (svcList?: ServiceRecord[]) => {
    try {
      const data = await fetchNewsSnapshot(svcList || servicesRef.current);
      setArticles(data.articles || []);
      setFeatureTracker(data.featureTracker || []);
    } catch {
      // keep existing articles silently
    } finally {
      setNewsLoading(false);
    }
  }, []);

  // Autonomous Server-Sent Events (SSE) in backend mode + browser CORS live sync in static mode
  useEffect(() => {
    let active = true;
    let es: EventSource | null = null;
    let serviceTimer: ReturnType<typeof setInterval> | null = null;

    async function initTelemetry() {
      const hasBackend = await detectBackendAvailable(false);
      if (!active) return;
      setTelemetryMode(getTelemetryMode());

      const initial = await loadServices(false);
      if (!active) return;
      await loadNews(initial?.services);
      if (!active) return;

      if (hasBackend && getTelemetryMode() === 'backend' && typeof EventSource !== 'undefined') {
        es = new EventSource('/api/stream');
        es.addEventListener('open', () => setSseConnected(true));
        es.addEventListener('snapshot', (evt) => {
          try {
            const data = JSON.parse(evt.data);
            applySnapshot(data);
            setSseConnected(true);
          } catch {
            // ignore malformed event
          }
        });
        es.addEventListener('error', () => setSseConnected(false));
        serviceTimer = setInterval(() => loadServices(false), 30_000);
      } else {
        // Static / GitHub Pages mode: immediately refresh CORS-enabled feeds in the background, then every 45s
        loadServices(true).then((refreshed) => {
          if (active && refreshed?.services) {
            loadNews(refreshed.services);
          }
        });
        serviceTimer = setInterval(() => loadServices(true), 45_000);
      }
    }

    initTelemetry();
    const newsTimer = setInterval(() => loadNews(servicesRef.current), 180_000);
    return () => {
      active = false;
      es?.close();
      if (serviceTimer) clearInterval(serviceTimer);
      clearInterval(newsTimer);
    };
  }, [loadServices, loadNews, applySnapshot]);

  // Smooth autonomous countdown without getting stuck at 0s
  useEffect(() => {
    const tick = () => {
      if (!summary?.nextSyncAt) return;
      const diff = Math.max(0, Math.ceil((new Date(summary.nextSyncAt).getTime() - Date.now()) / 1000));
      setCountdownSec(diff);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [summary?.nextSyncAt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      const typing = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedId) || null,
    [services, selectedId]
  );

  const spotlightIssues = useMemo(
    () =>
      services
        .filter(
          (s) =>
            s.status === 'outage' ||
            s.status === 'degraded' ||
            (s.id === 'google-search' && s.status === 'maintenance')
        )
        .sort((a, b) => (STATUS_META[b.status]?.rank ?? 0) - (STATUS_META[a.status]?.rank ?? 0))
        .slice(0, 4),
    [services]
  );

  const filteredServices = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = services.filter((svc) => {
      // When typing a search query, search across all monitored companies unless explicitly viewing Issues/Custom
      if (!q || categoryFilter === 'Issues & Updates' || categoryFilter === 'Custom') {
        if (categoryFilter === 'MAANG') {
          if (!MAANG_RANK.has(svc.id)) return false;
        } else if (categoryFilter === 'Issues & Updates') {
          if (svc.status === 'operational' && svc.maintenances.length === 0) return false;
        } else if (categoryFilter !== 'All') {
          if (svc.category !== categoryFilter) return false;
        }
      }

      if (!q) return true;
      if (
        svc.name.toLowerCase().includes(q) ||
        svc.shortName.toLowerCase().includes(q) ||
        svc.category.toLowerCase().includes(q) ||
        svc.statusPageUrl.toLowerCase().includes(q)
      ) {
        return true;
      }
      if (svc.keywords?.some((kw) => kw.toLowerCase().includes(q))) return true;
      if (svc.subServices.some((sub) => sub.name.toLowerCase().includes(q) || sub.group.toLowerCase().includes(q))) {
        return true;
      }
      if (svc.activeIncidents.some((inc) => inc.title.toLowerCase().includes(q))) return true;
      if (svc.alternatives.some((alt) => alt.name.toLowerCase().includes(q))) return true;
      return false;
    });

    const prioritizeMaang = (categoryFilter === 'All' || categoryFilter === 'MAANG') && !q;

    // Keep MAANG pinned at the top of the directory, followed by active issues and alphabetical rest
    return [...list].sort((a, b) => {
      if (q) {
        const aExact = a.name.toLowerCase().startsWith(q) || a.shortName.toLowerCase().startsWith(q);
        const bExact = b.name.toLowerCase().startsWith(q) || b.shortName.toLowerCase().startsWith(q);
        if (aExact !== bExact) return aExact ? -1 : 1;
      }
      if (prioritizeMaang) {
        const aMaang = MAANG_RANK.has(a.id);
        const bMaang = MAANG_RANK.has(b.id);
        if (aMaang !== bMaang) return aMaang ? -1 : 1;
        if (aMaang && bMaang) {
          const maangStatusDiff = (STATUS_META[b.status]?.rank ?? 0) - (STATUS_META[a.status]?.rank ?? 0);
          if (maangStatusDiff !== 0) return maangStatusDiff;
          return (MAANG_RANK.get(a.id) ?? 99) - (MAANG_RANK.get(b.id) ?? 99);
        }
      }
      const rankDiff = (STATUS_META[b.status]?.rank ?? 0) - (STATUS_META[a.status]?.rank ?? 0);
      if (rankDiff !== 0) return rankDiff;
      return a.name.localeCompare(b.name);
    });
  }, [services, categoryFilter, query]);

  async function handleDiscoverCompany() {
    const clean = query.trim();
    if (clean.length < 2 || discovering) return;
    setDiscovering(true);
    setDiscoverError(null);
    setDiscoverResult(null);
    try {
      const data = await discoverCompany(clean);
      setDiscoverResult(data);
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : 'Unable to probe live company status');
    } finally {
      setDiscovering(false);
    }
  }

  async function handleEnrollDiscovered() {
    if (!discoverResult?.probe || enrollingDiscover) return;
    setEnrollingDiscover(true);
    try {
      const created = await createCustomService({
        name: discoverResult.companyName,
        feedUrl: discoverResult.probe.url,
        statusPageUrl: discoverResult.probe.url,
        feedType: discoverResult.probe.detectedFeedType,
        category: 'Custom',
      });
      await loadServices(true);
      setSelectedId(created.id);
      showToast(`Added "${created.name}" to autonomous monitoring.`);
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : 'Enrollment failed');
    } finally {
      setEnrollingDiscover(false);
    }
  }

  async function handleReportOutage(serviceId: string) {
    if (await reportServiceOutage(serviceId)) {
      await loadServices(false);
      showToast('Community outage signal recorded.');
    }
  }

  async function handleDeleteCustom(serviceId: string) {
    if (await removeCustomService(serviceId)) {
      setSelectedId(null);
      await loadServices(true);
      showToast('Custom watcher removed.');
    }
  }

  const filterChips = useMemo(() => {
    const base = ['All', 'MAANG', 'Issues & Updates', ...categories];
    if (services.some((s) => s.isCustom) && !base.includes('Custom')) {
      base.push('Custom');
    }
    return base;
  }, [categories, services]);

  const displayedServices = useMemo(() => {
    if (query.trim() || categoryFilter !== 'All') return filteredServices;
    return filteredServices.slice(0, visibleLimit);
  }, [filteredServices, visibleLimit, query, categoryFilter]);

  const landingNewsCards = useMemo(() => {
    const xAndIncidentNews = articles.filter(
      (a) => a.source === 'X / Twitter' || a.badge === 'Incident Report' || a.source === 'Hacker News'
    );
    const blogPosts = [
      ...articles.filter((a) => a.source === 'Cloudflare Blog' || a.source === 'DEV Community'),
      ...featureTracker.filter((f) => f.source !== 'Google Search Status'),
    ];
    const seen = new Set<string>();
    const dedupe = (items: NewsTrackerItem[]) =>
      items.filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });

    if (landingNewsTab === 'news') {
      return dedupe([...xAndIncidentNews, ...articles]).slice(0, 6);
    }
    if (landingNewsTab === 'blog') {
      const cf = blogPosts.filter((b) => b.source === 'Cloudflare Blog');
      const ghAws = blogPosts.filter((b) => b.source !== 'DEV Community' && b.source !== 'Cloudflare Blog');
      const dev = blogPosts.filter((b) => b.source === 'DEV Community');
      return dedupe([...cf.slice(0, 2), ...ghAws.slice(0, 2), ...dev.slice(0, 2), ...blogPosts]).slice(0, 6);
    }
    return dedupe([
      ...xAndIncidentNews.slice(0, 2),
      ...blogPosts.slice(0, 2),
      ...featureTracker.slice(0, 2),
      ...articles,
    ]).slice(0, 6);
  }, [articles, featureTracker, landingNewsTab]);

  const activeDisruptions = summary ? summary.degraded + summary.outage : 0;

  const syncStatusLabel = summary?.isSyncing || countdownSec === 0
    ? 'Scanning feeds...'
    : `Next scan ${countdownSec}s`;

  return (
    <div className="app-shell">
      {/* Minimal Single-Row Header */}
      <header className="skeuo-card topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Sparkles size={18} />
          </div>
          <div>
            <div className="brand-title">OUTAGE 365</div>
            <div className="brand-sub">AUTONOMOUS 3D TELEMETRY · {services.length || 245} PLATFORMS</div>
          </div>
        </div>

        <div className="search-box">
          <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            ref={searchRef}
            type="search"
            aria-label="Search B2B tech service providers, MAANG, cloud, AI, cybersecurity, or domains"
            placeholder="Search AWS, Cloudflare, Databricks, Snyk, Salesforce, OpenAI..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (view !== 'monitor') setView('monitor');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                setQuery('');
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              <X size={12} />
            </button>
          )}
          <span className="kbd-hint">/</span>
        </div>

        <div className="topbar-actions">
          <nav className="nav-pills" aria-label="Primary navigation">
            <button
              type="button"
              className={`nav-pill ${view === 'monitor' ? 'active' : ''}`}
              onClick={() => setView('monitor')}
            >
              <Layers size={14} /> Status
            </button>
            <button
              type="button"
              className={`nav-pill ${view === 'news' ? 'active' : ''}`}
              onClick={() => setView('news')}
            >
              <Newspaper size={14} /> News & Blog
            </button>
          </nav>
        </div>
      </header>

      {/* Live Autonomous Ticker Strip */}
      {summary && (
        <div className="skeuo-card ticker-strip" aria-label="Live autonomous outage ticker">
          <div className="ticker-status-pill">
            <span className="status-dot" style={{ background: '#10b981', boxShadow: '0 0 8px #10b981' }} />
            <span>AUTO-SYNC {sseConnected ? 'LIVE' : telemetryMode === 'static' ? 'CORS' : 'ON'}</span>
            <span className="ticker-sep">·</span>
            <span>{syncStatusLabel}</span>
          </div>

          <div className="ticker-items">
            {spotlightIssues.length === 0 ? (
              <span style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                All {summary.totalServices} platforms & {summary.totalSubServices} sub-services operating normally.
              </span>
            ) : (
              spotlightIssues.slice(0, 3).map((svc) => {
                const m = STATUS_META[svc.status];
                return (
                  <button
                    key={svc.id}
                    type="button"
                    className="skeuo-pill-btn ticker-alert-chip"
                    onClick={() => setSelectedId(svc.id)}
                  >
                    <BrandLogo
                      src={getCompanyLogoUrl(svc)}
                      alt={`${svc.shortName} logo`}
                      fallbackText={svc.shortName}
                      accent={svc.accent}
                      size="xs"
                    />
                    <span>{svc.shortName}</span>
                    <span className="ticker-chip-detail">
                      {parseSummary(svc.activeIncidents[0]?.title || svc.maintenances[0]?.title || m.label).text}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <button
            type="button"
            className="skeuo-pill-btn"
            style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.73rem' }}
            onClick={() => setWatchModalOpen(true)}
          >
            <Plus size={13} /> Watch Endpoint
          </button>
        </div>
      )}

      {/* Landing View (Executive Hero + 3D Hero + Spotlight + Inline News/Blog + Directory) */}
      {view === 'monitor' && (
        <>
          {summary && !query.trim() && categoryFilter === 'All' && (
            <section className="skeuo-card landing-hero" aria-label="Outage 365 Live Command Overview">
              <div className="hero-copy">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <span className="skeuo-kicker" style={{ color: 'var(--coral)' }}>
                    B2B TECH & CLOUD INFRASTRUCTURE RADAR
                  </span>
                  <span className="kbd-hint">MAANG · Cloud · AI & LLMs · SaaS · Cyber · APIs</span>
                </div>
                <h1 className="hero-title">
                  {activeDisruptions > 0
                    ? `${activeDisruptions} Live Disruption${activeDisruptions > 1 ? 's' : ''} Tracked Across ${summary.totalServices} Tech Service Providers`
                    : `All ${summary.totalServices} B2B Cloud, AI & Tech Service Platforms Operating Normally`}
                </h1>
                <p className="hero-desc">
                  Verify real-time reliability across MAANG, 32+ AI labs, cloud hosting, developer APIs, cybersecurity, payment rails, and enterprise B2B SaaS — with live X (Twitter) alerts, sub-services, SEO updates, and workarounds.
                </p>

                <div className="hero-quick-chips">
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Quick check:</span>
                  {QUICK_JUMP_IDS.map((item) => {
                    const target = services.find((s) => s.id === item.id);
                    if (!target) return null;
                    const dotColor =
                      target.status === 'outage'
                        ? '#ff4f5e'
                        : target.status === 'degraded'
                          ? '#f59e0b'
                          : target.status === 'maintenance'
                            ? '#38bdf8'
                            : '#10b981';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className="skeuo-pill-btn"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', fontSize: '0.72rem' }}
                        onClick={() => setSelectedId(target.id)}
                      >
                        <span className="status-dot" style={{ background: dotColor }} />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="hero-actions-panel">
                <div className="hero-metrics-grid">
                  <div className="skeuo-well hero-metric-box">
                    <span className="stat-num">{summary.totalServices}</span>
                    <span className="stat-lbl">Platforms</span>
                  </div>
                  <div className="skeuo-well hero-metric-box">
                    <span className="stat-num">{summary.totalSubServices.toLocaleString()}</span>
                    <span className="stat-lbl">Sub-Services</span>
                  </div>
                  <div className="skeuo-well hero-metric-box">
                    <span className="stat-num" style={{ color: activeDisruptions > 0 ? 'var(--degraded)' : 'var(--ok)' }}>
                      {activeDisruptions}
                    </span>
                    <span className="stat-lbl">Disruptions</span>
                  </div>
                  <div className="skeuo-well hero-metric-box">
                    <span className="stat-num" style={{ color: 'var(--maint)' }}>{summary.plannedUpdates}</span>
                    <span className="stat-lbl">SEO & Plans</span>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ flex: '1 1 160px' }}
                    onClick={() => setCategoryFilter('Issues & Updates')}
                  >
                    <AlertTriangle size={14} /> Check Live Issues ({activeDisruptions})
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ flex: '1 1 140px' }}
                    onClick={() => setView('news')}
                  >
                    <BookOpen size={14} /> News & Blog
                  </button>
                </div>
              </div>
            </section>
          )}
          {summary && (
            <section className="hero-3d-grid" aria-label="3D Infrastructure Telemetry and Health">
              <div className="skeuo-card viewport-3d-shell">
                <Suspense
                  fallback={
                    <div className="viewport-3d-bay" style={{ display: 'grid', placeItems: 'center' }}>
                      <div className="fallback-orbit" />
                      <div className="fallback-core">365</div>
                    </div>
                  }
                >
                  <Telemetry3DStage services={services} onSelectService={(s) => setSelectedId(s.id)} />
                </Suspense>

                <div className="hero-controls-bar">
                  <div className="legend-row">
                    <span className="legend-item">
                      <span className="status-dot" style={{ background: '#10b981' }} /> Operational
                    </span>
                    <span className="legend-item">
                      <span className="status-dot" style={{ background: '#f59e0b' }} /> Degraded
                    </span>
                    <span className="legend-item">
                      <span className="status-dot" style={{ background: '#ff4f5e' }} /> Outage
                    </span>
                    <span className="legend-item">
                      <span className="status-dot" style={{ background: '#38bdf8' }} /> Planned / SEO
                    </span>
                  </div>

                  <span className="auto-pilot-badge">
                    <Radio size={12} /> Auto-Pilot · Sweep #{summary.cycleCount || 1} · {syncStatusLabel}
                  </span>
                </div>
              </div>

              <SpectrumRing3D
                summary={summary}
                onFilterIssues={() => {
                  setCategoryFilter((prev) => (prev === 'Issues & Updates' ? 'All' : 'Issues & Updates'));
                }}
                onOpenPlanned={() => setView('news')}
              />
            </section>
          )}

          {error && (
            <div className="skeuo-card" style={{ marginTop: 16, padding: 14, borderRadius: 16, color: 'var(--outage)', fontSize: '0.86rem' }}>
              {error}
            </div>
          )}

          {/* Active Disruptions, SEO & Instant Workarounds Spotlight */}
          {!query.trim() && categoryFilter === 'All' && spotlightIssues.length > 0 && (
            <section className="skeuo-card spotlight-band" aria-label="Active Disruptions and Instant Workarounds">
              <div className="spotlight-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <AlertTriangle size={16} style={{ color: 'var(--coral)' }} />
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.96rem' }}>
                      Active Disruptions, SEO & Instant Workarounds
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      Auto-detected live issues and search updates with immediate fallback options
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="skeuo-pill-btn"
                  onClick={() => setCategoryFilter('Issues & Updates')}
                >
                  View All Issues
                </button>
              </div>

              <div className="spotlight-grid">
                {spotlightIssues.map((svc) => {
                  const meta = STATUS_META[svc.status];
                  const rawTitle = svc.activeIncidents[0]?.title || svc.maintenances[0]?.title || meta.label;
                  const topAlt = svc.alternatives[0];
                  const topWorkaround = svc.workarounds[0];

                  return (
                    <button
                      key={svc.id}
                      type="button"
                      className="skeuo-well spotlight-item"
                      onClick={() => setSelectedId(svc.id)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <BrandLogo
                            src={getCompanyLogoUrl(svc)}
                            alt={`${svc.name} logo`}
                            fallbackText={svc.shortName}
                            accent={svc.accent}
                            size="sm"
                          />
                          <span style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {svc.name}
                          </span>
                        </div>
                        <span className={`status-badge ${meta.badgeClass}`} style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                          <span className="status-dot" />
                          {meta.label}
                        </span>
                      </div>

                      <div className="spotlight-issue-line">{parseSummary(rawTitle).text}</div>

                      <div className="spotlight-workaround">
                        <ShieldAlert size={12} style={{ color: 'var(--maint)', flexShrink: 0, marginTop: 1 }} />
                        <span>
                          {topAlt
                            ? `Alt: ${topAlt.name} (${topAlt.switchSpeed})`
                            : topWorkaround
                              ? topWorkaround.title
                              : 'Inspect live social pulse & sub-services'}
                        </span>
                        <ArrowUpRight size={12} style={{ marginLeft: 'auto', color: 'var(--coral)', flexShrink: 0 }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="filter-strip">
            <div className="filter-pills">
              {filterChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className={`filter-pill ${categoryFilter === chip ? 'active' : ''}`}
                  onClick={() => setCategoryFilter(chip)}
                >
                  {chip}
                </button>
              ))}
            </div>

            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Showing {displayedServices.length} of {filteredServices.length} matched ({services.length} total)
            </span>
          </div>

          {loading ? (
            <div className="service-grid">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="skeuo-card service-card" style={{ minHeight: 160, opacity: 0.65 }}>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>Initializing autonomous telemetry...</div>
                </div>
              ))}
            </div>
          ) : filteredServices.length === 0 ? (
            <div className="skeuo-card" style={{ marginTop: 20, padding: 26, borderRadius: 20, textAlign: 'center', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
              <div>No pre-mapped directory entry matches "{query || categoryFilter}".</div>
              {query.trim().length >= 2 && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleDiscoverCompany}
                  disabled={discovering}
                >
                  <Radar size={15} />
                  {discovering ? `Checking web & X/Twitter for "${query.trim()}"...` : `Check Live Status & X/Twitter for "${query.trim()}"`}
                </button>
              )}
            </div>
          ) : (
            <>
              <main className="service-grid">
                {displayedServices.map((svc) => (
                  <ServiceCard
                    key={svc.id}
                    service={svc}
                    enable3dTilt={true}
                    onSelect={(s) => setSelectedId(s.id)}
                  />
                ))}
              </main>

              {!query.trim() && categoryFilter === 'All' && displayedServices.length < filteredServices.length && (
                <div className="pagination-bar">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setVisibleLimit((n) => n + 60)}
                  >
                    Load +60 Companies ({filteredServices.length - displayedServices.length} remaining)
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setVisibleLimit(filteredServices.length)}
                  >
                    Show All {filteredServices.length}
                  </button>
                </div>
              )}
            </>
          )}

          {/* Embedded Outage News & Engineering Blog Section on Landing Page */}
          {!query.trim() && categoryFilter === 'All' && (
            <section id="landing-news-blog" className="skeuo-card landing-news-band" aria-label="Outage News and Engineering Blog">
              <div className="spotlight-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="service-avatar" style={{ width: 34, height: 34, borderRadius: 11, background: 'linear-gradient(135deg, var(--coral-hi), var(--coral))' }}>
                    <BookOpen size={15} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.98rem' }}>
                      Outage News, Postmortems & Engineering Blog
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      Live X (Twitter) outage wire, Cloudflare Engineering Blog, GitHub Changelog, AWS & DEV articles
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  {([
                    ['all', 'All Highlights'],
                    ['news', 'News & X Alerts'],
                    ['blog', 'Engineering Blog'],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`filter-pill ${landingNewsTab === key ? 'active' : ''}`}
                      style={{ padding: '5px 11px', fontSize: '0.73rem' }}
                      onClick={() => setLandingNewsTab(key)}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="skeuo-pill-btn"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--coral)' }}
                    onClick={() => setView('news')}
                  >
                    Full News & Blog <ArrowUpRight size={12} />
                  </button>
                </div>
              </div>

              {newsLoading && landingNewsCards.length === 0 ? (
                <div className="skeuo-well" style={{ padding: 14, borderRadius: 14, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Loading live X (Twitter), Cloudflare Blog, GitHub, and DEV Community stories...
                </div>
              ) : (
                <div className="landing-news-grid">
                  {landingNewsCards.map((item) => (
                    <a
                      key={item.id}
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="skeuo-well news-card"
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span
                          className={`status-badge ${item.kind === 'feature' ? 'status-maintenance' : item.source === 'X / Twitter' ? 'status-outage' : 'status-degraded'}`}
                          style={{ padding: '2px 8px', fontSize: '0.66rem' }}
                        >
                          {item.badge}
                        </span>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                          {item.source} · {formatRelativeTime(item.publishedAt)}
                        </span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '0.85rem', lineHeight: 1.38, color: 'var(--text-primary)' }}>
                        {item.title} <ExternalLink size={11} style={{ display: 'inline', marginLeft: 3, opacity: 0.65 }} />
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {item.summary}
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* On-Demand Live Company Lookup Panel (Works for ANY Company / Domain) */}
          {query.trim().length >= 2 && (
            <section className="skeuo-card discover-panel" aria-label="Live External Company Lookup">
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div>
                  <div className="skeuo-kicker">ON-DEMAND WEB & X (TWITTER) LOOKUP</div>
                  <div style={{ fontWeight: 700, fontSize: '0.94rem', marginTop: 2 }}>
                    Check real-time web status, official status page API, and X/Twitter reports for "{query.trim()}"
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleDiscoverCompany}
                  disabled={discovering}
                >
                  <Radar size={14} />
                  {discovering ? 'Scanning Web & X...' : 'Live Company Check'}
                </button>
              </div>

              {discoverError && (
                <div className="skeuo-well" style={{ padding: 11, borderRadius: 12, color: 'var(--outage)', fontSize: '0.8rem' }}>
                  {discoverError}
                </div>
              )}

              {discoverResult && (
                <div className="skeuo-well" style={{ padding: 14, borderRadius: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.96rem' }}>{discoverResult.companyName}</strong>
                      {discoverResult.probe ? (
                        <span className={`status-badge ${(STATUS_META[discoverResult.probe.derivedStatus] || STATUS_META.unknown).badgeClass}`}>
                          <span className="status-dot" />
                          {(STATUS_META[discoverResult.probe.derivedStatus] || STATUS_META.unknown).label}
                        </span>
                      ) : (
                        <span className="status-badge status-unknown">No Direct Feed Found</span>
                      )}
                      {discoverResult.probe && (
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          HTTP {discoverResult.probe.httpStatus} · {discoverResult.probe.latencyMs}ms · {discoverResult.probe.detectedFeedType} · {discoverResult.probe.subServicesCount} components
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <a href={discoverResult.xLiveUrl} target="_blank" rel="noreferrer" className="skeuo-pill-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        X / Twitter Live <ExternalLink size={12} />
                      </a>
                      <a href={discoverResult.redditLiveUrl} target="_blank" rel="noreferrer" className="skeuo-pill-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        Reddit Live <ExternalLink size={12} />
                      </a>
                      {discoverResult.probe && discoverResult.probe.httpStatus > 0 && (
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                          onClick={handleEnrollDiscovered}
                          disabled={enrollingDiscover}
                        >
                          <Plus size={13} />
                          {enrollingDiscover ? 'Adding...' : 'Monitor Every 30s'}
                        </button>
                      )}
                    </div>
                  </div>

                  {discoverResult.probe?.url && (
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--maint)' }}>
                      Discovered Endpoint: {discoverResult.probe.url}
                    </div>
                  )}

                  {discoverResult.xPosts.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                      <div className="skeuo-kicker">LIVE X (TWITTER) SIGNALS ({discoverResult.xPosts.length})</div>
                      {discoverResult.xPosts.map((post) => (
                        <a
                          key={post.id}
                          href={post.url}
                          target="_blank"
                          rel="noreferrer"
                          className="skeuo-raised-chip"
                          style={{ padding: '9px 12px', borderRadius: 12, display: 'block' }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                            <span><strong style={{ color: 'var(--maint)' }}>{post.source}</strong> · {post.author}</span>
                            <span>{formatRelativeTime(post.createdAt)}</span>
                          </div>
                          <div style={{ fontSize: '0.8rem', marginTop: 4, color: 'var(--text-primary)' }}>{post.text}</div>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* News, Incident Articles, SEO & Feature Tracker Page */}
      {view === 'news' && (
        <Suspense fallback={<div className="skeuo-card" style={{ marginTop: 18, padding: 20, borderRadius: 22 }}>Loading News & Feature Tracker...</div>}>
          <NewsTrackerView
            articles={articles}
            featureTracker={featureTracker}
            services={services}
            maintenances={maintenances}
            automationLog={automationLog}
            loading={newsLoading}
            onSelectService={(svc) => setSelectedId(svc.id)}
          />
        </Suspense>
      )}

      <footer className="skeuo-card app-footer">
        <div>
          <strong>Outage 365</strong> · Monitoring {services.length || 245} B2B tech service providers (MAANG, Cloud, AI/LLMs, Cyber, SaaS & Payments) across official APIs, X (Twitter), Hacker News, Mastodon & SEO status feeds.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button type="button" className="skeuo-pill-btn" style={{ padding: '4px 10px', fontSize: '0.72rem' }} onClick={() => setView('news')}>
            News & Blog
          </button>
          <button type="button" className="skeuo-pill-btn" style={{ padding: '4px 10px', fontSize: '0.72rem' }} onClick={() => setWatchModalOpen(true)}>
            Add Custom Endpoint
          </button>
          <a href={getHealthEndpointHref()} target="_blank" rel="noreferrer" className="skeuo-pill-btn" style={{ padding: '4px 10px', fontSize: '0.72rem' }}>
            API Health
          </a>
        </div>
      </footer>

      <Suspense fallback={null}>
        <ServiceDrawer
          service={selectedService}
          onClose={() => setSelectedId(null)}
          onReportOutage={handleReportOutage}
          onDeleteCustom={handleDeleteCustom}
        />

        <AutoWatchModal
          open={watchModalOpen}
          services={services}
          onClose={() => setWatchModalOpen(false)}
          onEnrolled={async (msg) => {
            setWatchModalOpen(false);
            await loadServices(true);
            showToast(msg);
          }}
          onDeleteCustom={handleDeleteCustom}
        />
      </Suspense>

      {toast && (
        <div
          className="skeuo-card"
          role="status"
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 70,
            padding: '10px 16px',
            borderRadius: 14,
            fontSize: '0.83rem',
            fontWeight: 600,
            color: 'var(--coral)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
export default App;
