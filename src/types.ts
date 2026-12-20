export type ServiceStatus = 'operational' | 'degraded' | 'outage' | 'maintenance' | 'unknown';

export interface SubService {
  id: string;
  name: string;
  group: string;
  status: ServiceStatus;
  updatedAt: string | null;
}

export interface IncidentUpdate {
  id?: string;
  status: string;
  body: string;
  createdAt: string;
}

export interface IncidentItem {
  id: string;
  title: string;
  status: string;
  impact: string;
  startedAt: string;
  resolvedAt: string | null;
  summary: string;
  url?: string | null;
  affectedComponents?: string[];
  updates?: IncidentUpdate[];
}

export interface MaintenanceItem {
  id: string;
  serviceId?: string;
  serviceName?: string;
  category?: string;
  title: string;
  status: string;
  impact?: string;
  scheduledFor: string;
  scheduledUntil: string | null;
  summary: string;
  url?: string | null;
  endpointUrl?: string | null;
  affectedComponents?: string[];
  updates?: IncidentUpdate[];
  isCustom?: boolean;
}

export interface WorkaroundItem {
  title: string;
  appliesTo: string;
  steps: string[];
  command?: string;
}

export interface AlternativeItem {
  name: string;
  role: string;
  switchSpeed: 'Instant' | 'Minutes' | 'Migration';
  freeTier: string;
  url: string;
  summary: string;
}

export interface VerificationLinks {
  xLiveUrl: string;
  redditGlobalUrl: string;
  subredditLinks: Array<{ label: string; url: string }>;
}

export interface ServiceRecord {
  id: string;
  name: string;
  shortName: string;
  category: string;
  accent: string;
  feedType: string;
  feedUrl: string;
  statusPageUrl: string;
  logoDomain?: string;
  keywords?: string[];
  status: ServiceStatus;
  statusLabel?: string;
  latencyMs: number;
  sourceState: 'live-api' | 'live-probe' | 'unreachable';
  httpStatus: number;
  checkedAt: string;
  error?: string;
  subServices: SubService[];
  subServiceCounts: {
    total: number;
    healthy: number;
    issues: number;
  };
  activeIncidents: IncidentItem[];
  recentIncidents: IncidentItem[];
  maintenances: MaintenanceItem[];
  workarounds: WorkaroundItem[];
  alternatives: AlternativeItem[];
  verificationLinks: VerificationLinks;
  communityReports24h: number;
  isCustom?: boolean;
}

export interface GlobalSummary {
  totalServices: number;
  operational: number;
  degraded: number;
  outage: number;
  maintenance: number;
  unknown: number;
  totalSubServices: number;
  activeIncidents: number;
  plannedUpdates: number;
  lastUpdatedAt: string;
  nextSyncAt?: string;
  syncIntervalSec?: number;
  cycleCount?: number;
  lastCycleDurationMs?: number;
  isSyncing?: boolean;
  autoSyncActive?: boolean;
}

export interface AutomationEvent {
  id: string;
  timestamp: string;
  kind: 'sync' | 'alert' | 'resolved' | 'discovered';
  serviceId: string;
  serviceName: string;
  detail: string;
}

export interface NewsTrackerItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  author: string;
  kind: 'article' | 'feature';
  badge: string;
  publishedAt: string;
}

export interface SocialPost {
  id: string;
  source: string;
  author: string;
  text: string;
  createdAt: string;
  url: string;
  engagement: string;
}

export interface SocialPulseResponse {
  posts: SocialPost[];
  recentSocialCount: number;
  communityCount24h: number;
  adapters: {
    hackerNews: boolean;
    mastodon: boolean;
    xPublic?: boolean;
    xApi: boolean;
    redditApi: boolean;
  };
  links: VerificationLinks;
  verdict: {
    label: string;
    tone: 'ok' | 'warning' | 'critical' | 'info';
    detail: string;
  };
  fetchedAt: string;
}

export interface ProbeResult {
  ok: boolean;
  url: string;
  httpStatus: number;
  statusText: string;
  latencyMs: number;
  contentType: string;
  detectedFeedType: string;
  derivedStatus: ServiceStatus;
  subServicesCount: number;
  activeIncidentsCount: number;
  maintenancesCount: number;
  preview: string;
  checkedAt: string;
}

export interface DiscoverCompanyResponse {
  query: string;
  companyName: string;
  found: boolean;
  probe: ProbeResult | null;
  xPosts: SocialPost[];
  xLiveUrl: string;
  redditLiveUrl: string;
  checkedAt: string;
}
