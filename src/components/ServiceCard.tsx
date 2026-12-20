import { useState } from 'react';
import { AlertTriangle, ArrowUpRight, Wrench } from 'lucide-react';
import type { ServiceRecord } from '../types';
import { STATUS_META } from '../utils/status';
import { parseSummary } from '../utils/formatSummary';
import { getCompanyLogoUrl } from '../utils/logos';
import { BrandLogo } from './BrandLogo';

interface Props {
  service: ServiceRecord;
  enable3dTilt: boolean;
  onSelect: (service: ServiceRecord) => void;
}

export function ServiceCard({ service, enable3dTilt, onSelect }: Props) {
  const meta = STATUS_META[service.status] || STATUS_META.unknown;
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const orderedSubs = [...service.subServices].sort(
    (a, b) => (STATUS_META[b.status]?.rank ?? 0) - (STATUS_META[a.status]?.rank ?? 0)
  );
  const tickSlice = orderedSubs.slice(0, 16);
  const alertCount = service.activeIncidents.length + service.maintenances.length;

  const rawCallout =
    service.activeIncidents[0]?.title ||
    service.maintenances[0]?.title ||
    (service.error ? `Telemetry unreachable: ${service.error}` : null);
  const callout = rawCallout ? parseSummary(rawCallout).text : null;

  function handleMove(e: React.MouseEvent<HTMLButtonElement>) {
    if (!enable3dTilt) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: Number((-py * 8).toFixed(2)), ry: Number((px * 8).toFixed(2)) });
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(service)}
      onMouseMove={handleMove}
      onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
      className="skeuo-card service-card"
      style={{
        transform: enable3dTilt
          ? `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`
          : undefined,
      }}
    >
      <div className="service-card-head">
        <div className="service-identity">
          <BrandLogo
            src={getCompanyLogoUrl(service)}
            alt={`${service.name} logo`}
            fallbackText={service.shortName}
            accent={service.accent}
            size="md"
            pipCount={alertCount}
          />
          <div style={{ minWidth: 0 }}>
            <div className="service-name">{service.name}</div>
            <div className="service-category">{service.category}</div>
          </div>
        </div>

        <span className={`status-badge ${meta.badgeClass}`}>
          <span className="status-dot" />
          {meta.label}
        </span>
      </div>

      <div className="sub-strip">
        <div className="sub-ticks" aria-hidden="true">
          {Array.from({ length: 16 }).map((_, idx) => {
            const sub = tickSlice[idx];
            return (
              <span
                key={sub?.id || idx}
                className={`sub-tick ${sub ? sub.status : ''}`}
                title={sub ? `${sub.name}: ${sub.status}` : undefined}
              />
            );
          })}
        </div>
        <div className="sub-meta">
          <span>
            {service.subServiceCounts.issues > 0
              ? `${service.subServiceCounts.issues} sub-service issue${service.subServiceCounts.issues > 1 ? 's' : ''}`
              : `${service.subServiceCounts.healthy}/${service.subServiceCounts.total} sub-services OK`}
          </span>
          {service.communityReports24h > 0 && (
            <span style={{ color: 'var(--degraded)', fontFamily: 'var(--font-mono)', fontSize: '0.7rem' }}>
              +{service.communityReports24h} reports
            </span>
          )}
        </div>
      </div>

      {callout && (
        <div className="card-callout">
          <span className="card-callout-inner">
            {service.activeIncidents.length > 0 ? (
              <AlertTriangle size={12} style={{ display: 'inline', marginRight: 6, color: 'var(--degraded)', verticalAlign: '-1px' }} />
            ) : (
              <Wrench size={12} style={{ display: 'inline', marginRight: 6, color: 'var(--maint)', verticalAlign: '-1px' }} />
            )}
            {callout}
          </span>
        </div>
      )}

      <div className="service-card-foot">
        <span>
          {service.latencyMs}ms · {service.sourceState === 'unreachable' ? 'Offline' : service.sourceState === 'live-probe' ? 'Probe' : 'Live API'}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--coral)' }}>
          Inspect <ArrowUpRight size={12} />
        </span>
      </div>
    </button>
  );
}
