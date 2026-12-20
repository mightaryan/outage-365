import type {
  DiscoverCompanyResponse,
  ProbeResult,
  ServiceRecord,
  SocialPulseResponse,
} from '../types';
import {
  addStaticCustomService,
  discoverStaticCompany,
  getStaticHealthUrl,
  getStaticNewsSnapshot,
  getStaticServicesSnapshot,
  getStaticSocialPulse,
  probeStaticEndpoint,
  recordStaticCommunityReport,
  removeStaticCustomService,
  type NewsSnapshotPayload,
  type ServicesSnapshotPayload,
} from './staticTelemetry';

export type TelemetryMode = 'unknown' | 'backend' | 'static';

let currentMode: TelemetryMode = 'unknown';
let healthCheckPromise: Promise<boolean> | null = null;

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json');
}

async function probeOutageApiOnce(): Promise<{ ok: boolean; transient: boolean }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch('/api/health', {
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 404) {
      return { ok: false, transient: false };
    }
    if (!res.ok) {
      return { ok: false, transient: res.status >= 500 };
    }
    if (!isJsonResponse(res)) {
      return { ok: false, transient: false };
    }
    const payload = (await res.json()) as { ok?: boolean; service?: string };
    return {
      ok: Boolean(payload?.ok && payload?.service === 'outage-365'),
      transient: false,
    };
  } catch {
    return { ok: false, transient: true };
  }
}

export async function detectBackendAvailable(forceRecheck = false): Promise<boolean> {
  if (!forceRecheck && currentMode !== 'unknown') {
    return currentMode === 'backend';
  }
  if (!forceRecheck && healthCheckPromise) {
    return healthCheckPromise;
  }

  healthCheckPromise = (async () => {
    let attempt = await probeOutageApiOnce();
    // In `npm run dev`, Vite can boot slightly before Node Express binds its port.
    if (!attempt.ok && attempt.transient && import.meta.env.DEV) {
      await new Promise((r) => setTimeout(r, 900));
      attempt = await probeOutageApiOnce();
    }
    currentMode = attempt.ok ? 'backend' : 'static';
    return attempt.ok;
  })();

  try {
    return await healthCheckPromise;
  } finally {
    healthCheckPromise = null;
  }
}

export function getTelemetryMode(): TelemetryMode {
  return currentMode;
}

export function getHealthEndpointHref(): string {
  return currentMode === 'static' ? getStaticHealthUrl() : '/api/health';
}

export async function fetchServicesSnapshot(force = false): Promise<ServicesSnapshotPayload> {
  const hasBackend = await detectBackendAvailable(false);
  if (hasBackend) {
    try {
      const res = await fetch(`/api/services${force ? '?force=1' : ''}`);
      if (res.ok && isJsonResponse(res)) {
        const data = (await res.json()) as ServicesSnapshotPayload;
        if (Array.isArray(data?.services)) return data;
      }
      if (res.status === 404 || !isJsonResponse(res)) {
        currentMode = 'static';
      } else {
        throw new Error(`API returned ${res.status}`);
      }
    } catch (err) {
      if (currentMode === 'backend') {
        // Check once if backend went away; if not reachable, gracefully degrade to static telemetry
        const stillUp = await detectBackendAvailable(true);
        if (stillUp) {
          throw err;
        }
      }
    }
  }

  return getStaticServicesSnapshot(force);
}

export async function fetchNewsSnapshot(services: ServiceRecord[] = []): Promise<NewsSnapshotPayload> {
  const hasBackend = await detectBackendAvailable(false);
  if (hasBackend) {
    try {
      const res = await fetch('/api/news');
      if (res.ok && isJsonResponse(res)) {
        return (await res.json()) as NewsSnapshotPayload;
      }
      if (res.status === 404 || !isJsonResponse(res)) {
        currentMode = 'static';
      }
    } catch {
      // Fall back to static/CORS news
    }
  }

  return getStaticNewsSnapshot(services);
}

export async function fetchSocialPulse(service: ServiceRecord): Promise<SocialPulseResponse | null> {
  const hasBackend = await detectBackendAvailable(false);
  if (hasBackend) {
    try {
      const res = await fetch(`/api/social/${encodeURIComponent(service.id)}`);
      if (res.ok && isJsonResponse(res)) {
        return (await res.json()) as SocialPulseResponse;
      }
      if (res.status === 404 || !isJsonResponse(res)) {
        currentMode = 'static';
      }
    } catch {
      // Fall back to browser CORS social lookup
    }
  }

  return getStaticSocialPulse(service);
}

export async function reportServiceOutage(serviceId: string): Promise<boolean> {
  const hasBackend = await detectBackendAvailable(false);
  if (hasBackend) {
    const res = await fetch(`/api/services/${encodeURIComponent(serviceId)}/report`, { method: 'POST' });
    if (res.ok) return true;
    if (res.status !== 404) return false;
    currentMode = 'static';
  }
  recordStaticCommunityReport(serviceId);
  return true;
}

export async function discoverCompany(query: string): Promise<DiscoverCompanyResponse> {
  const hasBackend = await detectBackendAvailable(false);
  if (hasBackend) {
    const res = await fetch('/api/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    if (res.status !== 404 && isJsonResponse(res)) {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Live company check failed');
      return data as DiscoverCompanyResponse;
    }
    currentMode = 'static';
  }
  return discoverStaticCompany(query);
}

export async function probeServiceEndpoint(url: string): Promise<ProbeResult> {
  const hasBackend = await detectBackendAvailable(false);
  if (hasBackend) {
    const res = await fetch('/api/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (res.status !== 404 && isJsonResponse(res)) {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Discovery failed');
      return data as ProbeResult;
    }
    currentMode = 'static';
  }
  return probeStaticEndpoint(url);
}

export async function createCustomService(input: {
  name: string;
  feedUrl: string;
  statusPageUrl: string;
  feedType: string;
  category: string;
}): Promise<{ id: string; name: string }> {
  const hasBackend = await detectBackendAvailable(false);
  if (hasBackend) {
    const res = await fetch('/api/custom-services', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (res.status !== 404 && isJsonResponse(res)) {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Enrollment failed');
      return data;
    }
    currentMode = 'static';
  }
  return addStaticCustomService(input);
}

export async function removeCustomService(serviceId: string): Promise<boolean> {
  const hasBackend = await detectBackendAvailable(false);
  if (hasBackend) {
    const res = await fetch(`/api/custom-services/${encodeURIComponent(serviceId)}`, { method: 'DELETE' });
    if (res.ok) return true;
    if (res.status !== 404) return false;
    currentMode = 'static';
  }
  return removeStaticCustomService(serviceId);
}
