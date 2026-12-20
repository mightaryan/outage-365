import type { AlternativeItem, WorkaroundItem } from '../src/types';

export interface CatalogDefinition {
  id: string;
  name: string;
  shortName: string;
  category: string;
  accent: string;
  feedType: string;
  feedUrl: string;
  productsUrl?: string;
  statusPageUrl: string;
  logoDomain?: string;
  keywords?: string[];
  subreddits?: string[];
  xQuery?: string;
  mastodonTag?: string;
  hnQuery?: string;
  okStatuses?: number[];
  baselineSubServices: Array<{ id: string; name: string; group: string }>;
  workarounds?: WorkaroundItem[];
  alternatives?: AlternativeItem[];
}

export const CATEGORIES: string[];
export const SERVICE_CATALOG: CatalogDefinition[];
