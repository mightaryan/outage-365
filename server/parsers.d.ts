import type { IncidentItem, MaintenanceItem, ServiceStatus, SubService } from '../src/types';

export interface ParsedFeedResult {
  status: ServiceStatus;
  subServices: SubService[];
  activeIncidents: IncidentItem[];
  recentIncidents: IncidentItem[];
  maintenances: MaintenanceItem[];
}

export const STATUS_RANK: Record<ServiceStatus, number>;
export function worstStatus(statuses: ServiceStatus[]): ServiceStatus;
export function decodeXmlEntities(str?: string): string;
export function decodeTextBuffer(arrayBuffer: ArrayBuffer): string;
export function parseStatuspageV2(
  json: unknown,
  baselineSubServices?: Array<{ id: string; name: string; group: string }>
): ParsedFeedResult;
export function parseGoogleIncidents(
  incidents: unknown,
  baselineSubServices?: Array<{ id: string; name: string; group: string }>,
  options?: { isSeoFeed?: boolean; products?: Array<{ id?: string; title?: string; name?: string }> }
): ParsedFeedResult;
export function parseAwsHealth(
  events: unknown,
  baselineSubServices?: Array<{ id: string; name: string; group: string }>
): ParsedFeedResult;
export function parseMetaOrgs(orgs: unknown): ParsedFeedResult;
export function parseBetterStack(
  json: unknown,
  baselineSubServices?: Array<{ id: string; name: string; group: string }>
): ParsedFeedResult;
export function parseStripeStatus(
  json: unknown,
  baselineSubServices?: Array<{ id: string; name: string; group: string }>
): ParsedFeedResult;
export function parseSlackStatus(
  json: unknown,
  baselineSubServices?: Array<{ id: string; name: string; group: string }>
): ParsedFeedResult;
export function parseAzureDevOps(json: unknown): ParsedFeedResult;
export function parseAzureRss(
  xml: string,
  baselineSubServices?: Array<{ id: string; name: string; group: string }>
): ParsedFeedResult;
export function parseXboxXml(
  raw: string,
  baselineSubServices?: Array<{ id: string; name: string; group: string }>
): ParsedFeedResult;
export function parseAppleStatus(json: unknown): ParsedFeedResult;
export function parseGitLabStatusIo(json: unknown): ParsedFeedResult;
export function parseHerokuStatus(json: unknown): ParsedFeedResult;
export function parsePlayStationStatus(
  json: unknown,
  baselineSubServices?: Array<{ id: string; name: string; group: string }>
): ParsedFeedResult;
