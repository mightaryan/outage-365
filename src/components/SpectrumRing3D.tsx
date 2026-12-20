import type { GlobalSummary } from '../types';

interface Props {
  summary: GlobalSummary;
  onFilterIssues: () => void;
  onOpenPlanned: () => void;
}

export function SpectrumRing3D({ summary, onFilterIssues, onOpenPlanned }: Props) {
  const total = Math.max(summary.totalServices, 1);
  const uptimePct = Math.round((summary.operational / total) * 100);
  const activeDisruptions = summary.degraded + summary.outage;

  return (
    <div className="skeuo-card spectrum-card">
      <div className="spectrum-header">
        <div>
          <div className="skeuo-kicker">GLOBAL HEALTH RING</div>
          <div className="spectrum-title">Network Stability</div>
        </div>
        <button type="button" className="skeuo-pill-btn" onClick={onFilterIssues}>
          {activeDisruptions > 0 ? `${activeDisruptions} Alert${activeDisruptions > 1 ? 's' : ''}` : 'All Clear'}
        </button>
      </div>

      <div className="spectrum-ring-stage">
        <div className="spectrum-halo" aria-hidden="true" />
        <div className="spectrum-well">
          <div className="spectrum-donut">
            <div className="spectrum-hub">
              <span className="spectrum-pct">{uptimePct}%</span>
              <span className="spectrum-sub">
                {summary.operational}/{summary.totalServices} OK
              </span>
            </div>
          </div>
        </div>

        <div className="spectrum-callout">
          <span
            className="status-dot"
            style={{
              background: activeDisruptions > 0 ? '#ff4f5e' : '#10b981',
              boxShadow: activeDisruptions > 0 ? '0 0 8px #ff4f5e' : '0 0 8px #10b981',
            }}
          />
          <span>
            {activeDisruptions > 0
              ? `${activeDisruptions} active disruption${activeDisruptions > 1 ? 's' : ''}`
              : `${summary.totalSubServices} sub-services green`}
          </span>
        </div>
      </div>

      <div className="spectrum-stats">
        <div className="spectrum-stat-well">
          <span className="stat-num">{summary.totalSubServices}</span>
          <span className="stat-lbl">Sub-Services</span>
        </div>
        <button type="button" className="spectrum-stat-well spectrum-stat-btn" onClick={onOpenPlanned}>
          <span className="stat-num" style={{ color: '#0ea5e9' }}>
            {summary.plannedUpdates}
          </span>
          <span className="stat-lbl">Planned / SEO</span>
        </button>
        <button type="button" className="spectrum-stat-well spectrum-stat-btn" onClick={onFilterIssues}>
          <span className="stat-num" style={{ color: activeDisruptions > 0 ? '#ff5722' : '#10b981' }}>
            {activeDisruptions}
          </span>
          <span className="stat-lbl">Disruptions</span>
        </button>
      </div>
    </div>
  );
}
