import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Layers,
  MessageSquare,
  Radio,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { ServiceRecord, SocialPulseResponse } from '../types';
import { STATUS_META, formatRelativeTime, formatTimestamp } from '../utils/status';
import { parseSummary } from '../utils/formatSummary';
import { getCompanyLogoUrl, getSubServiceLogoUrl } from '../utils/logos';
import { BrandLogo } from './BrandLogo';

interface Props {
  service: ServiceRecord | null;
  onClose: () => void;
  onReportOutage: (serviceId: string) => Promise<void>;
  onDeleteCustom: (serviceId: string) => Promise<void>;
}

type DrawerTab = 'subservices' | 'incidents' | 'social' | 'workarounds';

export function ServiceDrawer({ service, onClose, onReportOutage, onDeleteCustom }: Props) {
  const [tab, setTab] = useState<DrawerTab>('subservices');
  const [subFilter, setSubFilter] = useState('');
  const [issuesOnlySubs, setIssuesOnlySubs] = useState(false);
  const [social, setSocial] = useState<SocialPulseResponse | null>(null);
  const [socialLoading, setSocialLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    if (!service) return;
    setSubFilter('');
    setIssuesOnlySubs(false);
    // Default to Incidents if something is actively down or updating, otherwise Sub-services
    if (service.activeIncidents.length > 0 || service.maintenances.length > 0) {
      setTab('incidents');
    } else {
      setTab('subservices');
    }
    setSocial(null);
  }, [service?.id]);

  const isActiveOutage = Boolean(
    service && (service.activeIncidents.length > 0 || service.status === 'outage' || service.status === 'degraded')
  );

  useEffect(() => {
    if (!service) return;
    let cancelled = false;
    setSocialLoading(true);
    fetch(`/api/social/${encodeURIComponent(service.id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setSocial(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSocialLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [service?.id, service?.communityReports24h, isActiveOutage ? service?.checkedAt : '']);

  useEffect(() => {
    if (!service) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [service, onClose]);

  const filteredSubs = useMemo(() => {
    if (!service) return [];
    const q = subFilter.trim().toLowerCase();
    const list = [...service.subServices].sort(
      (a, b) => (STATUS_META[b.status]?.rank ?? 0) - (STATUS_META[a.status]?.rank ?? 0)
    );
    return list.filter((s) => {
      if (issuesOnlySubs && s.status === 'operational') return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || s.group.toLowerCase().includes(q);
    });
  }, [service, subFilter, issuesOnlySubs]);

  const groupedSubs = useMemo(() => {
    const groups = new Map<string, typeof filteredSubs>();
    for (const sub of filteredSubs) {
      const key = sub.group || 'Core Services';
      const arr = groups.get(key) || [];
      arr.push(sub);
      groups.set(key, arr);
    }

    const sorted = [...groups.entries()].sort((a, b) => {
      const aWorst = Math.max(...a[1].map((s) => STATUS_META[s.status]?.rank ?? 0));
      const bWorst = Math.max(...b[1].map((s) => STATUS_META[s.status]?.rank ?? 0));
      if (bWorst !== aWorst) return bWorst - aWorst;
      return a[0].localeCompare(b[0]);
    });

    // Pack sparse 1-item groups (like Atlassian sub-products) cleanly into a balanced 2-column grid
    const singletonCount = sorted.filter(([, items]) => items.length === 1).length;
    if (singletonCount < 2) {
      return sorted.map(([name, items]) => ({ name, items, showSubGroup: false }));
    }

    const result: Array<{ name: string; items: typeof filteredSubs; showSubGroup: boolean }> = [];
    const packedSingletons: typeof filteredSubs = [];
    for (const [name, items] of sorted) {
      if (items.length === 1) {
        packedSingletons.push(items[0]);
      } else {
        result.push({ name, items, showSubGroup: false });
      }
    }

    if (packedSingletons.length > 0) {
      packedSingletons.sort(
        (a, b) => (STATUS_META[b.status]?.rank ?? 0) - (STATUS_META[a.status]?.rank ?? 0) || a.name.localeCompare(b.name)
      );
      result.unshift({
        name: result.length === 0 ? 'Platform Services & Components' : 'Core Products & Endpoints',
        items: packedSingletons,
        showSubGroup: true,
      });
    }

    return result;
  }, [filteredSubs]);

  if (!service) return null;
  const meta = STATUS_META[service.status] || STATUS_META.unknown;

  async function copyCommand(key: string, cmd: string) {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard blocked in non-secure context; ignore silently
    }
  }

  async function handleConfirmOutage() {
    if (!service || reporting) return;
    setReporting(true);
    try {
      await onReportOutage(service.id);
    } finally {
      setReporting(false);
    }
  }

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={service.name}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <BrandLogo
              src={getCompanyLogoUrl(service)}
              alt={`${service.name} logo`}
              fallbackText={service.shortName}
              accent={service.accent}
              size="lg"
            />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>{service.name}</h2>
                <span className={`status-badge ${meta.badgeClass}`}>
                  <span className="status-dot" />
                  {meta.label}
                </span>
              </div>
              <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: 4, fontFamily: 'var(--font-mono)' }}>
                {service.category} · {service.latencyMs}ms · Checked {formatRelativeTime(service.checkedAt)}
              </div>
            </div>
          </div>

          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close inspector">
            <X size={16} />
          </button>
        </div>

        {/* Action Strip */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <a
            href={service.statusPageUrl}
            target="_blank"
            rel="noreferrer"
            className="icon-btn"
          >
            Official Status <ExternalLink size={13} />
          </a>

          <button
            type="button"
            className="icon-btn"
            onClick={handleConfirmOutage}
            disabled={reporting}
            style={{
              borderColor: 'rgba(245, 158, 11, 0.35)',
              color: 'var(--degraded)',
            }}
          >
            <Radio size={13} />
            {reporting ? 'Recording...' : `Experiencing Issues (${service.communityReports24h})`}
          </button>

          {service.isCustom && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => onDeleteCustom(service.id)}
              style={{ borderColor: 'rgba(251, 113, 133, 0.3)', color: 'var(--outage)' }}
            >
              <Trash2 size={13} /> Remove
            </button>
          )}
        </div>

        {/* Live Ongoing Outage Pulse Strip */}
        {isActiveOutage && (
          <div className="live-outage-banner">
            <span className="status-dot" style={{ background: service.status === 'outage' ? 'var(--outage)' : 'var(--degraded)', boxShadow: '0 0 10px currentColor' }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: '0.8rem', color: service.status === 'outage' ? 'var(--outage)' : 'var(--degraded)' }}>
                LIVE OUTAGE UPDATES · AUTO-POLLING EVERY 30s
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                {service.activeIncidents[0]
                  ? `${service.activeIncidents[0].title} (${service.activeIncidents[0].updates?.length || 1} posted update${(service.activeIncidents[0].updates?.length || 1) > 1 ? 's' : ''}) · Last synced ${formatRelativeTime(service.checkedAt)}`
                  : `Telemetry detected active ${service.status} signal · Checked ${formatRelativeTime(service.checkedAt)}`}
              </div>
            </div>
          </div>
        )}

        {/* Drawer Tabs */}
        <div className="drawer-tabs">
          <button
            type="button"
            className={`drawer-tab ${tab === 'subservices' ? 'active' : ''}`}
            onClick={() => setTab('subservices')}
          >
            <Layers size={14} /> Sub-Services ({service.subServices.length})
          </button>
          <button
            type="button"
            className={`drawer-tab ${tab === 'incidents' ? 'active' : ''}`}
            onClick={() => setTab('incidents')}
          >
            <AlertCircle size={14} /> Incidents & Plans ({service.activeIncidents.length + service.maintenances.length})
          </button>
          <button
            type="button"
            className={`drawer-tab ${tab === 'social' ? 'active' : ''}`}
            onClick={() => setTab('social')}
          >
            <MessageSquare size={14} /> Social Pulse
          </button>
          <button
            type="button"
            className={`drawer-tab ${tab === 'workarounds' ? 'active' : ''}`}
            onClick={() => setTab('workarounds')}
          >
            <Sparkles size={14} /> Workarounds & Alt
          </button>
        </div>

        {/* Tab Body */}
        {tab === 'subservices' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <input
                type="search"
                className="field"
                style={{ flex: '1 1 200px' }}
                placeholder={`Filter all ${service.subServices.length} sub-services or regions...`}
                value={subFilter}
                onChange={(e) => setSubFilter(e.target.value)}
              />
              {service.subServiceCounts.issues > 0 && (
                <button
                  type="button"
                  className={`filter-pill ${issuesOnlySubs ? 'active' : ''}`}
                  style={{ padding: '7px 12px', fontSize: '0.74rem' }}
                  onClick={() => setIssuesOnlySubs((v) => !v)}
                >
                  Issues Only ({service.subServiceCounts.issues})
                </button>
              )}
              <span className="kbd-hint" style={{ padding: '7px 10px', fontSize: '0.72rem' }}>
                {filteredSubs.length} shown
              </span>
            </div>

            {filteredSubs.length === 0 ? (
              <div className="glass-subtle" style={{ padding: 14, borderRadius: 12, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                No sub-services match "{subFilter || 'Issues Only'}".
              </div>
            ) : (
              groupedSubs.map((group) => (
                <div key={group.name} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    <span>{group.name}</span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{group.items.length}</span>
                  </div>
                  <div className="sub-grid">
                    {group.items.map((sub) => {
                      const subMeta = STATUS_META[sub.status] || STATUS_META.unknown;
                      return (
                        <div key={sub.id} className="glass-subtle sub-item">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <BrandLogo
                              src={getSubServiceLogoUrl(service, sub.name)}
                              alt={`${sub.name} logo`}
                              fallbackText={sub.name}
                              accent={service.accent}
                              size="sm"
                            />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {sub.name}
                              </div>
                              {group.showSubGroup && sub.group && (
                                <div style={{ fontSize: '0.67rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {sub.group}
                                </div>
                              )}
                            </div>
                          </div>
                          <span className={`status-badge ${subMeta.badgeClass}`} style={{ padding: '2px 7px', fontSize: '0.67rem' }}>
                            <span className="status-dot" />
                            {sub.status === 'operational' ? 'OK' : subMeta.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'incidents' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Active Incidents */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Active Incidents ({service.activeIncidents.length})
              </div>
              {service.activeIncidents.length === 0 ? (
                <div className="glass-subtle" style={{ padding: 14, borderRadius: 12, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  No active outage incidents reported by official telemetry.
                </div>
              ) : (
                service.activeIncidents.map((inc) => {
                  const parsed = parseSummary(inc.summary);
                  return (
                    <div key={inc.id} className="glass-subtle" style={{ padding: 14, borderRadius: 12, borderColor: 'rgba(251, 113, 133, 0.25)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--outage)' }}>{inc.title}</div>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {formatRelativeTime(inc.startedAt)}
                        </span>
                      </div>
                      <p style={{ margin: '8px 0 0', fontSize: '0.81rem', lineHeight: 1.5, color: 'var(--text-secondary)', whiteSpace: 'pre-line' }}>
                        {parsed.text}
                      </p>
                      {inc.updates && inc.updates.length > 0 && (
                        <div className="incident-timeline">
                          <div className="skeuo-kicker" style={{ marginBottom: 4 }}>
                            LIVE INCIDENT TIMELINE ({inc.updates.length})
                          </div>
                          {inc.updates.map((upd, uIdx) => {
                            const parsedUpd = parseSummary(upd.body);
                            return (
                              <div key={upd.id || uIdx} className="timeline-step">
                                <span className={`timeline-dot ${uIdx === 0 ? 'latest' : ''}`} />
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                    <span style={{ fontWeight: 700, fontSize: '0.73rem', textTransform: 'uppercase', color: uIdx === 0 ? 'var(--degraded)' : 'var(--text-secondary)' }}>
                                      {upd.status}
                                    </span>
                                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                                      {formatRelativeTime(upd.createdAt)} · {formatTimestamp(upd.createdAt)}
                                    </span>
                                  </div>
                                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45, marginTop: 2 }}>
                                    {parsedUpd.text}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {parsed.links.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                          {parsed.links.map((lnk) => (
                            <a key={lnk.url} href={lnk.url} target="_blank" rel="noreferrer" className="skeuo-pill-btn" style={{ fontSize: '0.71rem', color: 'var(--maint)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              {lnk.label} <ExternalLink size={11} />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            {/* Planned Updates / Maintenance */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Planned Updates & Maintenance ({service.maintenances.length})
              </div>
              {service.maintenances.length === 0 ? (
                <div className="glass-subtle" style={{ padding: 14, borderRadius: 12, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  No scheduled updates or core rollouts currently open.
                </div>
              ) : (
                service.maintenances.map((m) => {
                  const parsed = parseSummary(m.summary);
                  return (
                    <div key={m.id} className="glass-subtle" style={{ padding: 14, borderRadius: 12, borderColor: 'rgba(56, 189, 248, 0.26)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--maint)' }}>
                          <Wrench size={13} style={{ display: 'inline', marginRight: 6, verticalAlign: '-2px' }} />
                          {m.title}
                        </div>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {formatTimestamp(m.scheduledFor)}
                        </span>
                      </div>
                      <p style={{ margin: '8px 0 0', fontSize: '0.81rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                        {parsed.text}
                      </p>
                      {parsed.links.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                          {parsed.links.map((lnk) => (
                            <a key={lnk.url} href={lnk.url} target="_blank" rel="noreferrer" className="skeuo-pill-btn" style={{ fontSize: '0.71rem', color: 'var(--maint)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              {lnk.label} <ExternalLink size={11} />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            {/* Recent History */}
            {service.recentIncidents.length > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Recent Resolved Events
                </div>
                {service.recentIncidents.map((inc) => {
                  const parsed = parseSummary(inc.summary);
                  return (
                    <div key={inc.id} className="glass-subtle" style={{ padding: 12, borderRadius: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ fontWeight: 500, fontSize: '0.84rem' }}>{inc.title}</div>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          Ended {formatRelativeTime(inc.resolvedAt || inc.startedAt)}
                        </span>
                      </div>
                      <div style={{ marginTop: 4, fontSize: '0.77rem', color: 'var(--text-muted)' }}>
                        {parsed.text.slice(0, 220)}{parsed.text.length > 220 ? '…' : ''}
                      </div>
                    </div>
                  );
                })}
              </section>
            )}
          </div>
        )}

        {tab === 'social' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Verdict Box */}
            <div
              className="glass-subtle"
              style={{
                padding: 14,
                borderRadius: 14,
                borderColor:
                  social?.verdict.tone === 'critical'
                    ? 'rgba(251, 113, 133, 0.35)'
                    : social?.verdict.tone === 'warning'
                      ? 'rgba(251, 191, 36, 0.35)'
                      : social?.verdict.tone === 'info'
                        ? 'rgba(56, 189, 248, 0.35)'
                        : 'rgba(52, 211, 153, 0.28)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: '0.92rem' }}>
                <Activity size={16} />
                {social ? social.verdict.label : 'Checking social & telemetry signals...'}
              </div>
              {social && (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 5 }}>
                  {social.verdict.detail}
                </div>
              )}
            </div>

            {/* Direct Live Verification Links (X / Twitter & Reddit) */}
            <div className="glass-subtle" style={{ padding: 14, borderRadius: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Cross-Check X (Twitter) & Reddit Live Threads
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <a
                  href={service.verificationLinks.xLiveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-primary"
                  style={{ padding: '7px 12px', fontSize: '0.79rem' }}
                >
                  Live X / Twitter Search <ExternalLink size={12} />
                </a>
                <a
                  href={service.verificationLinks.redditGlobalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="icon-btn"
                >
                  Reddit Live Reports <ExternalLink size={12} />
                </a>
                {service.verificationLinks.subredditLinks.map((r) => (
                  <a key={r.label} href={r.url} target="_blank" rel="noreferrer" className="icon-btn">
                    {r.label} <ExternalLink size={11} />
                  </a>
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <span className="status-badge status-maintenance" style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                  X / Twitter · Live
                </span>
                <span className="status-badge status-operational" style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                  Hacker News · Live
                </span>
                <span className="status-badge status-operational" style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                  Mastodon · Live
                </span>
                {(social?.adapters.xApi || social?.adapters.redditApi) && (
                  <span className="status-badge status-degraded" style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                    Authenticated OAuth Connected
                  </span>
                )}
              </div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                {social?.adapters.xApi || social?.adapters.redditApi
                  ? 'Authenticated X/Reddit OAuth streaming active alongside live public feeds.'
                  : 'Fetching live X (Twitter), Hacker News & Mastodon outage signals automatically; optional Reddit/X keys can be set in .env.'}
              </div>
            </div>

            {/* Live Social Feed */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Live Community & X/Twitter Mentions ({social?.posts.length ?? 0})
              </div>
              {socialLoading ? (
                <div className="glass-subtle" style={{ padding: 14, borderRadius: 12, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Querying X (Twitter), Hacker News & Mastodon live streams...
                </div>
              ) : !social || social.posts.length === 0 ? (
                <div className="glass-subtle" style={{ padding: 14, borderRadius: 12, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  No recent outage chatter surfaced on X (Twitter), Hacker News, or Mastodon streams.
                </div>
              ) : (
                social.posts.map((post) => (
                  <a
                    key={post.id}
                    href={post.url}
                    target="_blank"
                    rel="noreferrer"
                    className="glass-subtle"
                    style={{ padding: 12, borderRadius: 12, display: 'block' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      <span>
                        <strong style={{ color: 'var(--maint)' }}>{post.source}</strong> · {post.author}
                      </span>
                      <span>{formatRelativeTime(post.createdAt)}</span>
                    </div>
                    <div style={{ marginTop: 6, fontSize: '0.82rem', lineHeight: 1.45, color: 'var(--text-primary)' }}>
                      {post.text}
                    </div>
                    <div style={{ marginTop: 5, fontSize: '0.71rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {post.engagement}
                    </div>
                  </a>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'workarounds' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Actionable Workarounds */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Immediate Workarounds
              </div>
              {service.workarounds.length === 0 ? (
                <div className="glass-subtle" style={{ padding: 14, borderRadius: 12, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  Verify local DNS (try 1.1.1.1 or 9.9.9.9) and probe the endpoint directly in Probe & Post.
                </div>
              ) : (
                service.workarounds.map((w, idx) => (
                  <div key={idx} className="glass-subtle" style={{ padding: 14, borderRadius: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                        <ShieldAlert size={14} style={{ display: 'inline', marginRight: 6, color: 'var(--maint)', verticalAlign: '-2px' }} />
                        {w.title}
                      </div>
                      <span className="kbd-hint">{w.appliesTo}</span>
                    </div>
                    <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: '0.81rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                      {w.steps.map((step, sIdx) => (
                        <li key={sIdx}>{step}</li>
                      ))}
                    </ul>
                    {w.command && (
                      <div className="cmd-block">
                        <code>{w.command}</code>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ padding: '4px 8px', fontSize: '0.7rem' }}
                          onClick={() => copyCommand(`cmd-${idx}`, w.command!)}
                        >
                          {copiedKey === `cmd-${idx}` ? <Check size={12} /> : <Copy size={12} />}
                          {copiedKey === `cmd-${idx}` ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </section>

            {/* Market Alternatives */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Drop-In Market Alternatives
              </div>
              {service.alternatives.length === 0 ? (
                <div className="glass-subtle" style={{ padding: 14, borderRadius: 12, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  No pre-mapped alternatives for this custom monitor.
                </div>
              ) : (
                service.alternatives.map((alt) => (
                  <a
                    key={alt.name}
                    href={alt.url}
                    target="_blank"
                    rel="noreferrer"
                    className="glass-subtle"
                    style={{ padding: 14, borderRadius: 14, display: 'block' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                        {alt.name} <ExternalLink size={12} style={{ display: 'inline', marginLeft: 4, opacity: 0.7 }} />
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <span className="status-badge status-maintenance" style={{ padding: '2px 8px', fontSize: '0.68rem' }}>
                          {alt.switchSpeed}
                        </span>
                        <span className="kbd-hint">{alt.freeTier}</span>
                      </div>
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--maint)', fontWeight: 600, marginTop: 3 }}>{alt.role}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 5, lineHeight: 1.45 }}>
                      {alt.summary}
                    </div>
                  </a>
                ))
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
