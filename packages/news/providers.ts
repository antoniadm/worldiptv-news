import type { NewsEdition, NewsFeed, NewsProvider, ProviderRegistry } from './types';

/**
 * Editions are independent of the interface language: a Greek-speaking user can read
 * the English World edition and an English-speaking user can follow Greece.
 * To add a country edition, add it here and tag providers with its id in
 * data/sources/news-providers.json — no component changes are needed.
 */
export const newsEditions: NewsEdition[] = [
  { id: 'world-en', language: 'en', scope: 'international' },
  { id: 'gr', country: 'GR', language: 'el', scope: 'national' },
  { id: 'gr-world', language: 'el', scope: 'international' },
  /** Greek news published in English (e.g. Kathimerini English edition). */
  { id: 'gr-en', country: 'GR', language: 'en', scope: 'national' },
  { id: 'cy', country: 'CY', language: 'el', scope: 'national' },
  { id: 'us', country: 'US', language: 'en', scope: 'national' },
  { id: 'gb', country: 'GB', language: 'en', scope: 'national' },
  { id: 'ie', country: 'IE', language: 'en', scope: 'national' },
  { id: 'ca', country: 'CA', language: 'en', scope: 'national' },
  { id: 'au', country: 'AU', language: 'en', scope: 'national' },
  { id: 'nz', country: 'NZ', language: 'en', scope: 'national' },
  { id: 'in', country: 'IN', language: 'en', scope: 'national' },
  { id: 'sg', country: 'SG', language: 'en', scope: 'national' },
  { id: 'jp', country: 'JP', language: 'en', scope: 'national' },
  { id: 'za', country: 'ZA', language: 'en', scope: 'national' },
  { id: 'hk', country: 'HK', language: 'en', scope: 'national' },
  { id: 'pk', country: 'PK', language: 'en', scope: 'national' },
  { id: 'np', country: 'NP', language: 'en', scope: 'national' },
  { id: 'ng', country: 'NG', language: 'en', scope: 'national' },
  { id: 'ar', country: 'AR', language: 'en', scope: 'national' },
  { id: 'br', country: 'BR', language: 'en', scope: 'national' },
  { id: 'cr', country: 'CR', language: 'en', scope: 'national' },
  { id: 'fr', country: 'FR', language: 'fr', scope: 'national' },
  { id: 'it', country: 'IT', language: 'it', scope: 'national' },
  { id: 'es', country: 'ES', language: 'es', scope: 'national' },
];

export const editionById = (id: string) => newsEditions.find((edition) => edition.id === id);

/** National edition for a country, if one exists. */
export const nationalEdition = (country: string) =>
  newsEditions.find((edition) => edition.country === country.toUpperCase());

/**
 * The editions offered first. Greek interface: Ελλάδα, Κόσμος (English) and the
 * optional Greek-language world filter. Any other interface: World plus the national
 * editions of the countries the user follows — never Greece unless they follow it.
 */
export function defaultEditions(language: string, countries: string[]): string[] {
  const national = countries
    .map((country) => nationalEdition(country)?.id)
    .filter((id): id is string => !!id);
  if (language === 'el') return [...new Set(['gr', 'world-en', 'gr-world', ...national])];
  return [...new Set(['world-en', ...national])];
}

/** A feed is used only if verification did not fail. */
export const usableFeeds = (provider: NewsProvider): NewsFeed[] =>
  provider.feeds.filter((feed) => feed.verified !== false);

/**
 * Permission filter: providers must be enabled, must not have restricted terms and
 * must have at least one usable feed. "Unclear" terms are allowed only for headline +
 * teaser + link presentation, which is all the app does; images additionally require
 * that the feed itself supplies them.
 */
export function usableProviders(registry: ProviderRegistry, edition?: string): NewsProvider[] {
  return registry.providers.filter(
    (provider) =>
      provider.enabled &&
      provider.terms.status !== 'restricted' &&
      usableFeeds(provider).length > 0 &&
      (!edition || provider.editions.includes(edition)),
  );
}
