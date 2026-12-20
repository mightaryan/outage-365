import { useEffect, useState } from 'react';
import { PlusCircle, Radar, Trash2, X } from 'lucide-react';
import type { ProbeResult, ServiceRecord } from '../types';
import { STATUS_META } from '../utils/status';
import { getCompanyLogoUrl } from '../utils/logos';
import { BrandLogo } from './BrandLogo';

interface Props {
  open: boolean;
  services: ServiceRecord[];
  onClose: () => void;
  onEnrolled: (msg: string) => Promise<void>;
  onDeleteCustom: (id: string) => Promise<void>;
}

export function AutoWatchModal({ open, services, onClose, onEnrolled, onDeleteCustom }: Props) {
  const [urlInput, setUrlInput] = useState('');
  const [probing, setProbing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProbeResult | null>(null);
  const [name, setName] = useState('');
  const [enrolling, setEnrolling] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const customServices = services.filter((s) => s.isCustom);
  const derivedMeta = result ? STATUS_META[result.derivedStatus] || STATUS_META.unknown : null;

  async function handleDiscover(e: React.FormEvent) {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setProbing(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Discovery failed');
      setResult(data);
      try {
        setName(new URL(data.url).hostname.replace(/^www\./, ''));
      } catch {
        setName('Custom Service');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to probe endpoint');
    } finally {
      setProbing(false);
    }
  }

  async function handleEnroll() {
    if (!result || !name.trim()) return;
    setEnrolling(true);
    setError(null);
    try {
      const res = await fetch('/api/custom-services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          feedUrl: result.url,
          statusPageUrl: result.url,
          feedType: result.detectedFeedType,
          category: 'Custom',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Enrollment failed');
      setUrlInput('');
      setName('');
      setResult(null);
      await onEnrolled(`Added "${data.name}" to 30s autonomous monitoring.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enroll service');
    } finally {
      setEnrolling(false);
    }
  }

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Auto-Watch Endpoint">
      <div
        className="skeuo-card"
        style={{
          margin: 'auto',
          width: 'min(520px, 94vw)',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: 24,
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="service-avatar" style={{ width: 36, height: 36, background: 'linear-gradient(135deg, var(--coral-hi), var(--coral))' }}>
              <Radar size={16} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.98rem' }}>Auto-Watch Any Company or API</div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                Discovers status feeds automatically and monitors every 30s
              </div>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleDiscover} style={{ display: 'flex', gap: 8 }}>
          <input
            type="text"
            className="field"
            placeholder="status.datadoghq.com or https://api.example.com/health"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
          />
          <button type="submit" className="btn-primary" disabled={probing || !urlInput.trim()}>
            {probing ? 'Checking...' : 'Detect'}
          </button>
        </form>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Quick test:</span>
          {['status.okta.com', 'www.shopifystatus.com', 'status.twitch.tv'].map((sample) => (
            <button
              key={sample}
              type="button"
              className="skeuo-pill-btn"
              style={{ padding: '3px 9px', fontSize: '0.7rem' }}
              onClick={() => setUrlInput(sample)}
            >
              {sample}
            </button>
          ))}
        </div>

        {error && (
          <div className="skeuo-well" style={{ padding: 10, borderRadius: 12, color: 'var(--outage)', fontSize: '0.8rem' }}>
            {error}
          </div>
        )}

        {result && derivedMeta && (
          <div className="skeuo-well" style={{ padding: 13, borderRadius: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className={`status-badge ${derivedMeta.badgeClass}`}>
                <span className="status-dot" />
                {derivedMeta.label}
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                HTTP {result.httpStatus} · {result.latencyMs}ms · {result.detectedFeedType}
              </span>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="field"
                placeholder="Company / service name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button type="button" className="btn-primary" onClick={handleEnroll} disabled={enrolling || !name.trim()}>
                <PlusCircle size={14} /> {enrolling ? 'Adding...' : 'Auto-Watch'}
              </button>
            </div>
          </div>
        )}

        {customServices.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="skeuo-kicker">CUSTOM WATCHERS ({customServices.length})</span>
            {customServices.map((svc) => (
              <div key={svc.id} className="skeuo-well" style={{ padding: '8px 11px', borderRadius: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <BrandLogo src={getCompanyLogoUrl(svc)} alt={svc.name} fallbackText={svc.shortName} size="sm" />
                  <span style={{ fontWeight: 600, fontSize: '0.83rem' }}>{svc.name}</span>
                </div>
                <button type="button" className="icon-btn" style={{ padding: '4px 8px', color: 'var(--outage)' }} onClick={() => onDeleteCustom(svc.id)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
