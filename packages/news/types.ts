/**
 * News aggregation model. Articles are always attributed links to the publisher's own
 * page: we keep the original headline, a short permitted description and, where the
 * feed supplies one, the publisher's own image URL. Nothing is summarised or rewritten.
 */

export const newsCategories = [
  'top',
  'latest',
  'politics',
  'world',
  'society',
  'business',
  'economy',
  'technology',
  'science',
  'health',
  'environment',
  'sports',
  'entertainment',
  'culture',
  'regional',
] as const;
export type NewsCategory = (typeof newsCategories)[number];

/** Categories an article can carry (top/latest are views, not labels). */
export type ArticleCategory = Exclude<NewsCategory, 'top' | 'latest'>;

export type ProviderType =
  | 'public-broadcaster'
  | 'broadcaster'
  | 'newspaper'
  | 'agency'
  | 'digital'
  | 'specialist'
  | 'regional';

export interface NewsFeed {
  url: string;
  format?: string;
  categories: string[];
  verified?: boolean;
  httpStatus?: number;
  items?: number;
  newestItem?: string;
  images?: string;
  descriptions?: string;
  encoding?: string;
  notes?: string;
}

export interface NewsProvider {
  id: string;
  name: string;
  nameLocal?: string;
  homepage: string;
  country: string;
  region?: string;
  language: string;
  type: ProviderType;
  editions: string[];
  logo?: string | null;
  attribution: string;
  terms: { url?: string; status: 'permitted' | 'unclear' | 'restricted'; notes?: string };
  enabled: boolean;
  refreshMinutes: number;
  feeds: NewsFeed[];
}

export interface ProviderRegistry {
  version: 1;
  checkedAt: string;
  providers: NewsProvider[];
}

export interface NewsImage {
  url: string;
  width?: number;
  height?: number;
  credit?: string;
  source: 'media:content' | 'media:thumbnail' | 'enclosure' | 'atom:enclosure';
}

/** One item as read from a feed, before normalisation. */
export interface RawFeedItem {
  title: string;
  link?: string;
  guid?: string;
  description?: string;
  published?: string;
  updated?: string;
  categories: string[];
  images: NewsImage[];
  language?: string;
}

export interface NewsArticle {
  id: string;
  url: string;
  title: string;
  description?: string;
  providerId: string;
  providerName: string;
  publishedAt: string;
  updatedAt?: string;
  language: string;
  country: string;
  region?: string;
  categories: ArticleCategory[];
  image?: NewsImage;
  feedUrl: string;
  clusterId?: string;
}

export interface StoryCluster {
  id: string;
  /** Article ids, lead first, then newest first. */
  articleIds: string[];
  leadId: string;
  providerIds: string[];
  /** Publishers after collapsing near-identical (syndicated) copies into one source. */
  independentSources: number;
  /** Reports found for the story; the snapshot may carry fewer (see articleIds). */
  totalReports?: number;
  firstPublishedAt: string;
  lastUpdatedAt: string;
  categories: ArticleCategory[];
  language: string;
  score: number;
  /** Terms shared by the grouped reports — why they were grouped (explainability). */
  sharedTerms: string[];
}

export interface FeedHealth {
  providerId: string;
  url: string;
  ok: boolean;
  status?: number;
  items: number;
  checkedAt: string;
  lastSuccessAt?: string;
  error?: string;
  /** True when this feed's items came from the previous snapshot (last-known-good). */
  stale?: boolean;
}

export interface NewsEditionSnapshot {
  version: 1;
  edition: string;
  generatedAt: string;
  articles: NewsArticle[];
  clusters: StoryCluster[];
  providers: {
    id: string;
    name: string;
    homepage: string;
    type: ProviderType;
    region?: string;
    /** The publisher's pages allow being shown inside the website (checked daily). */
    embeddable?: boolean;
  }[];
  health: FeedHealth[];
}

export interface NewsEdition {
  id: string;
  /** ISO country for national editions; absent for international ones. */
  country?: string;
  /** Article language of the edition. */
  language: string;
  scope: 'national' | 'international';
}
