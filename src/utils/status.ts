import type { ServiceStatus } from '../types';

export const STATUS_META: Record<
  ServiceStatus,
  { label: string; badgeClass: string; rank: number }
> = {
  outage: { label: 'Major Outage', badgeClass: 'status-outage', rank: 4 },
  degraded: { label: 'Degraded', badgeClass: 'status-degraded', rank: 3 },
  maintenance: { label: 'Planned Update', badgeClass: 'status-maintenance', rank: 2 },
  operational: { label: 'Operational', badgeClass: 'status-operational', rank: 1 },
  unknown: { label: 'Unreachable', badgeClass: 'status-unknown', rank: 0 },
};

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const diffSec = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (Number.isNaN(diffSec)) return '—';
  if (diffSec < 0) {
    const aheadMin = Math.abs(Math.round(diffSec / 60));
    if (aheadMin < 60) return `in ${aheadMin}m`;
    const aheadHr = Math.round(aheadMin / 60);
    return aheadHr < 48 ? `in ${aheadHr}h` : `in ${Math.round(aheadHr / 24)}d`;
  }
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.round(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 48) return `${hr}h ago`;
  return `${Math.round(hr / 24)}d ago`;
}

export function formatTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
