import { useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  CalendarClock,
  ExternalLink,
  Newspaper,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { AutomationEvent, MaintenanceItem, NewsTrackerItem, ServiceRecord } from '../types';
import { formatRelativeTime, formatTimestamp } from '../utils/status';
import { extractSeoSignals, formatDuration, parseSummary } from '../utils/formatSummary';
import { getCompanyLogoUrl } from '../utils/logos';
import { BrandLogo } from './BrandLogo';

interface Props {
  articles: NewsTrackerItem[];
  featureTracker: NewsTrackerItem[];
  services: ServiceRecord[];
  maintenances: MaintenanceItem[];
  automationLog: AutomationEvent[];
  loading: boolean;
  onSelectService: (svc: ServiceRecord) => void;
}

type TrackerTab = 'all' | 'articles' | 'features' | 'maintenance';

export function NewsTrackerView({
  articles,
  featureTracker,
  services,
  maintenances,
  automationLog,
  loading,
  onSelectService,
}: Props) {
  const [tab, setTab] = useState<TrackerTab>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const seoService = services.find((s) => s.id === 'google-search');

  const articleSources = useMemo(() => {
    const unique = new Set(articles.map((a) => a.source).filter(Boolean));
    return ['All', ...Array.from(unique)];
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (sourceFilter !== 'All' && a.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.source.toLowerCase().includes(q)
      );
    });
  }, [articles, search, sourceFilter]);

  const filteredFeatures = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return featureTracker;
    return featureTracker.filter(
      (f) =>
        f.title.toLowerCase().includes(q) ||
        f.summary.toLowerCase().includes(q) ||
        f.source.toLowerCase().includes(q)
    );
  }, [featureTracker, search]);

  const filteredMaint = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return maintenances;
    return maintenances.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        (m.serviceName || '').toLowerCase().includes(q) ||
        (m.summary || '').toLowerCase().includes(q)
    );
  }, [maintenances, search]);

  return (
    <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header & Search Filter */}
      <div className="skeuo-card" style={{ borderRadius: 22, padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="service-avatar" style={{ background: 'linear-gradient(135deg, var(--coral-hi), var(--coral))' }}>
              <Newspaper size={18} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1.06rem' }}>Outage News, Incident Articles & Feature Tracker</div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                Auto-aggregated from X (Twitter), Cloudflare Blog, GitHub Changelog, AWS What’s New, Google Search Status, Hacker News & DEV
              </div>
            </div>
          </div>

          <div className="search-box" style={{ maxWidth: 280 }}>
            <Search size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <input
              type="search"
              placeholder="Filter articles, features, SEO..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="filter-pills">
          <button type="button" className={`filter-pill ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
            All Feeds
          </button>
          <button type="button" className={`filter-pill ${tab === 'articles' ? 'active' : ''}`} onClick={() => setTab('articles')}>
            Incident Articles ({filteredArticles.length})
          </button>
          <button type="button" className={`filter-pill ${tab === 'features' ? 'active' : ''}`} onClick={() => setTab('features')}>
            Feature & SEO Tracker ({filteredFeatures.length})
          </button>
          <button type="button" className={`filter-pill ${tab === 'maintenance' ? 'active' : ''}`} onClick={() => setTab('maintenance')}>
            Planned Maintenance ({filteredMaint.length})
          </button>
        </div>
      </div>

      {/* Google Search & SEO Radar Banner (shown on All & Features) */}
      {(tab === 'all' || tab === 'features') && seoService && (
        <div className="skeuo-card" style={{ borderRadius: 22, padding: 18 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <BrandLogo src={getCompanyLogoUrl(seoService)} alt="Google Search" fallbackText="SEO" size="sm" />
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.98rem' }}>Google Search & SEO Algorithm Tracker</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  Automated core updates, spam rollouts & crawling pipeline status
                </div>
              </div>
            </div>
            <button type="button" className="skeuo-pill-btn" onClick={() => onSelectService(seoService)}>
              Open SEO Inspector
            </button>
          </div>

          <div className="split-2">
            <div className="skeuo-well" style={{ padding: 14, borderRadius: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span className="skeuo-kicker">ACTIVE ROLLOUTS & INCIDENTS</span>
              {[...seoService.activeIncidents, ...seoService.maintenances].length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>No active Google Search rollouts.</div>
              ) : (
                [...seoService.activeIncidents, ...seoService.maintenances].map((ev) => {
                  const parsed = parseSummary(ev.summary);
                  const tags = extractSeoSignals(ev.title, ev.summary);
                  return (
                    <div key={ev.id} className="skeuo-raised-chip" style={{ padding: 12, borderRadius: 13, borderLeft: '4px solid var(--maint)', display: 'flex', flexDirection: 'column', gap: 7 }}>
                      <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>{ev.title}</div>
                      {tags.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {tags.map((t) => (
                            <span key={t} className="status-badge status-maintenance" style={{ padding: '2px 7px', fontSize: '0.66rem' }}>
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{parsed.text}</div>
                      {parsed.links.map((lnk) => (
                        <a key={lnk.url} href={lnk.url} target="_blank" rel="noreferrer" className="skeuo-pill-btn" style={{ alignSelf: 'flex-start', fontSize: '0.71rem', color: 'var(--maint)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Sparkles size={11} /> {lnk.label} <ExternalLink size={11} />
                        </a>
                      ))}
                    </div>
                  );
                })
              )}
            </div>

            <div className="skeuo-well" style={{ padding: 14, borderRadius: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="skeuo-kicker">RECENT SEO ROLLOUTS</span>
              {seoService.recentIncidents.slice(0, 5).map((inc) => {
                const dur = formatDuration(inc.startedAt, inc.resolvedAt);
                return (
                  <div key={inc.id} className="skeuo-raised-chip" style={{ padding: '9px 11px', borderRadius: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>{inc.title}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                        {formatTimestamp(inc.startedAt)}{dur ? ` · ${dur}` : ''}
                      </div>
                    </div>
                    <span className="status-badge status-operational" style={{ padding: '2px 8px', fontSize: '0.67rem', flexShrink: 0 }}>
                      Ended {formatRelativeTime(inc.resolvedAt || inc.startedAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Main Two-Column News Articles + Feature Tracker Feed */}
      {(tab === 'all' || tab === 'articles' || tab === 'features') && (
        <div className={tab === 'all' ? 'split-2' : ''}>
          {(tab === 'all' || tab === 'articles') && (
            <div className="skeuo-card" style={{ borderRadius: 22, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <BookOpen size={17} style={{ color: 'var(--coral)' }} />
                  <span style={{ fontWeight: 800, fontSize: '0.98rem' }}>Incident Articles, X Alerts & News</span>
                </div>
                <span className="kbd-hint">{filteredArticles.length} stories</span>
              </div>

              {articleSources.length > 2 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {articleSources.map((src) => (
                    <button
                      key={src}
                      type="button"
                      className={`skeuo-pill-btn ${sourceFilter === src ? 'active-source' : ''}`}
                      style={{
                        padding: '3px 10px',
                        fontSize: '0.7rem',
                        borderColor: sourceFilter === src ? 'var(--coral)' : undefined,
                        color: sourceFilter === src ? 'var(--coral)' : 'var(--text-secondary)',
                      }}
                      onClick={() => setSourceFilter(src)}
                    >
                      {src}
                    </button>
                  ))}
                </div>
              )}

              {loading && filteredArticles.length === 0 ? (
                <div className="skeuo-well" style={{ padding: 14, borderRadius: 14, fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                  Syncing live outage articles and postmortems...
                </div>
              ) : filteredArticles.length === 0 ? (
                <div className="skeuo-well" style={{ padding: 14, borderRadius: 14, fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  No articles match "{search}".
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {filteredArticles.slice(0, tab === 'all' ? 7 : 24).map((item) => (
                    <a
                      key={item.id}
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="skeuo-well news-card"
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="status-badge status-degraded" style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                          {item.badge}
                        </span>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {item.source} · {formatRelativeTime(item.publishedAt)}
                        </span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem', lineHeight: 1.38, color: 'var(--text-primary)' }}>
                        {item.title} <ExternalLink size={11} style={{ display: 'inline', marginLeft: 3, opacity: 0.65 }} />
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {item.summary}
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          {(tab === 'all' || tab === 'features') && (
            <div className="skeuo-card" style={{ borderRadius: 22, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Sparkles size={17} style={{ color: 'var(--maint)' }} />
                  <span style={{ fontWeight: 800, fontSize: '0.98rem' }}>Platform Feature & Changelog Tracker</span>
                </div>
                <span className="kbd-hint">{filteredFeatures.length} updates</span>
              </div>

              {loading && filteredFeatures.length === 0 ? (
                <div className="skeuo-well" style={{ padding: 14, borderRadius: 14, fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                  Syncing GitHub, AWS & Search feature changelogs...
                </div>
              ) : filteredFeatures.length === 0 ? (
                <div className="skeuo-well" style={{ padding: 14, borderRadius: 14, fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  No feature updates match "{search}".
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {filteredFeatures.slice(0, tab === 'all' ? 7 : 24).map((item) => (
                    <a
                      key={item.id}
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="skeuo-well news-card"
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="status-badge status-maintenance" style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                          {item.badge}
                        </span>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {item.source} · {formatRelativeTime(item.publishedAt)}
                        </span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem', lineHeight: 1.38, color: 'var(--text-primary)' }}>
                        {item.title} <ExternalLink size={11} style={{ display: 'inline', marginLeft: 3, opacity: 0.65 }} />
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {item.summary}
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Scheduled Maintenances Section */}
      {(tab === 'all' || tab === 'maintenance') && (
        <div className="skeuo-card" style={{ borderRadius: 22, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CalendarClock size={17} style={{ color: 'var(--maint)' }} />
              <span style={{ fontWeight: 800, fontSize: '0.98rem' }}>
                Auto-Synced Scheduled Maintenance ({filteredMaint.length})
              </span>
            </div>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Automatically ingested from provider status feeds every 30s
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {filteredMaint.slice(0, tab === 'maintenance' ? 40 : 8).map((m) => {
              const parsed = parseSummary(m.summary);
              const isExpanded = Boolean(expandedIds[m.id]);
              const isLong = parsed.text.length > 165;
              const matchedSvc = services.find((s) => s.id === m.serviceId || s.name === m.serviceName);
              const isInProgress = m.status === 'in_progress';

              return (
                <div key={m.id} className="skeuo-well" style={{ padding: 13, borderRadius: 15, display: 'flex', flexDirection: 'column', gap: 6, borderLeft: `4px solid ${isInProgress ? 'var(--coral)' : 'var(--maint)'}` }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {matchedSvc && (
                        <BrandLogo src={getCompanyLogoUrl(matchedSvc)} alt={matchedSvc.name} fallbackText={matchedSvc.shortName} size="xs" />
                      )}
                      <span className={`status-badge ${isInProgress ? 'status-degraded' : 'status-maintenance'}`}>
                        <Wrench size={11} /> {m.serviceName || 'Platform'}
                      </span>
                      <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>{m.title}</span>
                    </div>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                      {isInProgress ? 'Active Now' : formatRelativeTime(m.scheduledFor)} · {formatTimestamp(m.scheduledFor)}
                    </span>
                  </div>

                  {parsed.text && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      {isLong && !isExpanded ? `${parsed.text.slice(0, 165)}…` : parsed.text}
                    </div>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    {isLong && (
                      <button
                        type="button"
                        className="skeuo-pill-btn"
                        style={{ padding: '2px 9px', fontSize: '0.7rem' }}
                        onClick={() => setExpandedIds((p) => ({ ...p, [m.id]: !p[m.id] }))}
                      >
                        {isExpanded ? 'Show less' : 'Show details'}
                      </button>
                    )}
                    {matchedSvc && (
                      <button
                        type="button"
                        className="skeuo-pill-btn"
                        style={{ marginLeft: 'auto', padding: '2px 10px', fontSize: '0.7rem' }}
                        onClick={() => onSelectService(matchedSvc)}
                      >
                        Inspect {matchedSvc.shortName}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Autonomous Change Log Compact Widget */}
      {automationLog.length > 0 && (
        <div className="skeuo-card" style={{ borderRadius: 22, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={16} style={{ color: 'var(--ok)' }} />
            <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>Autonomous Engine Activity</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {automationLog.slice(0, 5).map((ev) => (
              <div key={ev.id} className="skeuo-well" style={{ padding: '9px 12px', borderRadius: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: '0.79rem' }}>
                <div>
                  <strong style={{ color: 'var(--text-primary)' }}>{ev.serviceName}:</strong>{' '}
                  <span style={{ color: 'var(--text-secondary)' }}>{ev.detail}</span>
                </div>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {formatRelativeTime(ev.timestamp)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
