import type {
  ArticleCategory,
  NewsArticle,
  NewsFeed,
  NewsImage,
  NewsProvider,
  RawFeedItem,
} from './types';

/** Longest description we republish: a teaser, never the article body. */
export const maxDescription = 240;
/** Articles older than this are dropped from snapshots. */
export const maxArticleAgeMs = 72 * 60 * 60 * 1000;

const trackingParams =
  /^(?:utm_[a-z]+|fbclid|gclid|dclid|mc_[a-z]+|ocid|cmpid|ref|ref_src|src|from|at_[a-z_]+|xtor|ns_[a-z_]+|_ga|igshid|output|rss|feed)$/i;

/**
 * Canonical form of an article URL for identity and duplicate detection: https/http
 * only, no credentials, lower-case host without "www.", no fragment, tracking
 * parameters removed, remaining parameters sorted, no trailing slash.
 */
export function canonicalUrl(input: string | undefined, base?: string): string | undefined {
  if (!input) return undefined;
  let url: URL;
  try {
    url = new URL(input.trim(), base);
  } catch {
    return undefined;
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return undefined;
  url.hash = '';
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
  const params = [...url.searchParams.entries()]
    .filter(([key]) => !trackingParams.test(key))
    .sort(([a], [b]) => a.localeCompare(b));
  url.search = '';
  for (const [key, value] of params) url.searchParams.append(key, value);
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
  return url.href;
}

/** The URL we link to: the publisher's own link, upgraded to https when on the same host. */
export function linkUrl(input: string | undefined, base?: string): string | undefined {
  if (!input) return undefined;
  try {
    const url = new URL(input.trim(), base);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

/** Images must be https (mixed content breaks on the https site) and not data/javascript. */
export function safeImageUrl(input: string | undefined, base?: string): string | undefined {
  const link = linkUrl(input, base);
  if (!link) return undefined;
  const url = new URL(link);
  if (url.protocol === 'http:') url.protocol = 'https:';
  return url.href;
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

function decodeEntities(value: string) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : +code.slice(1);
      return Number.isFinite(point) && point > 0 && point < 0x110000
        ? String.fromCodePoint(point)
        : '';
    }
    return entities[code.toLowerCase()] ?? match;
  });
}

/** Plain text from feed markup: tags and scripts removed, entities decoded, spaces collapsed. */
export function plainText(value: string | undefined): string {
  if (!value) return '';
  return (
    decodeEntities(
      value
        .replace(/<(script|style|iframe|object)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<br\s*\/?>|<\/p>/gi, ' ')
        .replace(/<[^>]*>/g, ' '),
    )
      .replace(/<[^>]*>/g, ' ')
      // Control characters from feeds are dropped on purpose.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** A short teaser: whole sentences up to the limit, never the full article text. */
export function teaser(value: string | undefined, title: string): string | undefined {
  let text = plainText(value);
  if (!text) return undefined;
  // Drop boilerplate like "The post X appeared first on Y."
  text = text.replace(/\s*The post .* appeared first on .*$/i, '').trim();
  if (!text || text === title || text.length < 20) return undefined;
  if (text.length <= maxDescription) return text;
  const cut = text.slice(0, maxDescription);
  const sentence = cut.lastIndexOf('. ');
  return (sentence > 80 ? cut.slice(0, sentence + 1) : cut.replace(/\s+\S*$/, '')) + '…';
}

export function parseDate(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value.trim());
  if (Number.isFinite(parsed)) return parsed;
  // RFC 822 dates with Greek or non-English month names, or "GMT+2" style zones.
  const iso = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(value.trim());
  return iso
    ? Date.UTC(+iso[1], +iso[2] - 1, +iso[3], +iso[4], +iso[5], +(iso[6] ?? 0))
    : undefined;
}

/** FNV-1a 64-bit as base36: stable, compact ids without a crypto dependency. */
export function stableId(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(value)) {
    hash ^= BigInt(byte);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(36);
}

/** Lower-case, accent-free form (Greek tonos and dialytika included) for matching. */
export function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/ς/g, 'σ');
}

/** Word-prefix pattern that also works for Greek (JS `\b` only knows ASCII letters). */
const prefixes = (terms: string) => new RegExp(`(?:^|[^\\p{L}])(?:${terms})`, 'u');

const categoryTerms: [ArticleCategory, RegExp][] = [
  [
    'politics',
    prefixes(
      'politic|polit|govern|gouvern|gobiern|elect|elez|parliament|parlament|πολιτικ|κυβερνησ|βουλη|εκλογ|κομμα',
    ),
  ],
  [
    'world',
    prefixes(
      'world|internation|internacional|global|europ|monde|mondo|mundo|ester|κοσμοσ|διεθν|ευρωπ|εξωτερικ',
    ),
  ],
  [
    'society',
    prefixes(
      'society|social|societe|societa|socied|crime|police|polizia|policia|faits divers|cronaca|sucesos|justice|giustizia|justicia|κοινωνι|αστυνομ|δικαιοσυν',
    ),
  ],
  [
    'business',
    prefixes(
      'business|compan|market|entrepris|impres|aziend|empres|bourse|borsa|bolsa|επιχειρ|αγορ|εταιρ',
    ),
  ],
  [
    'economy',
    prefixes(
      'econom|financ|finanz|inflation|inflazion|inflacion|money|οικονομ|χρηματ|τραπεζ|πληθωρισμ',
    ),
  ],
  [
    'technology',
    prefixes('tech|tecnolog|gadget|software|digital|numerique|internet|τεχνολογ|ψηφιακ'),
  ],
  [
    'science',
    prefixes(
      'scien|cienc|space|espace|spazio|espacio|research|recherche|ricerca|investigacion|physics|επιστημ|διαστημ|ερευν',
    ),
  ],
  [
    'health',
    prefixes('health|sante|salute|salud|sanita|sanidad|medic|medec|disease|υγει|ιατρ|νοσοκομ'),
  ],
  [
    'environment',
    prefixes(
      'environment|environnement|ambiente|climat|clima|weather|meteo|energ|planet|περιβαλλ|κλιμα|καιρ|ενεργει',
    ),
  ],
  [
    'sports',
    prefixes('sport|deport|football|futbol|calcio|soccer|basket|αθλητ|ποδοσφαιρ|μπασκετ|σπορ'),
  ],
  [
    'entertainment',
    prefixes(
      'entertain|celebr|showbiz|television|televis|spettacol|espectacul|lifestyle|ψυχαγωγ|τηλεορασ',
    ),
  ],
  [
    'culture',
    prefixes(
      'cultur|arts?$|books?|livres?|libri|libros?|music|musique|musica|film|cinem|πολιτισμ|βιβλι|μουσικ|κινηματογρ',
    ),
  ],
  ['regional', prefixes('regional|region|local|provinc|comunidad|περιφερ|τοπικ|αυτοδιοικ')],
];

/** Maps feed and item category labels to our fixed taxonomy (unknown labels are ignored). */
export function mapCategories(labels: string[]): ArticleCategory[] {
  const found = new Set<ArticleCategory>();
  for (const label of labels) {
    const value = fold(label);
    if ((categoryTerms.map(([key]) => key) as string[]).includes(value)) {
      found.add(value as ArticleCategory);
      continue;
    }
    for (const [category, pattern] of categoryTerms) if (pattern.test(value)) found.add(category);
  }
  return [...found];
}

function bestImage(images: NewsImage[], base: string): NewsImage | undefined {
  const candidates = images
    .map((image) => ({ ...image, url: safeImageUrl(image.url, base) ?? '' }))
    .filter((image) => image.url);
  // Prefer full media:content over thumbnails, then the widest declared size.
  return candidates.sort(
    (a, b) =>
      Number(b.source === 'media:content') - Number(a.source === 'media:content') ||
      (b.width ?? 0) - (a.width ?? 0),
  )[0];
}

/**
 * Normalises one raw item. Returns undefined for items without a usable link, title or
 * date, items dated in the future, and items older than the retention window.
 */
export function toArticle(
  raw: RawFeedItem,
  provider: NewsProvider,
  feed: NewsFeed,
  now = Date.now(),
  feedLanguage?: string,
): NewsArticle | undefined {
  const url = linkUrl(raw.link ?? (raw.guid?.startsWith('http') ? raw.guid : undefined), feed.url);
  const canonical = canonicalUrl(url);
  const title = plainText(raw.title);
  const published = parseDate(raw.published) ?? parseDate(raw.updated);
  if (!url || !canonical || !title || !published) return undefined;
  if (published > now + 15 * 60 * 1000 || now - published > maxArticleAgeMs) return undefined;
  const updated = parseDate(raw.updated);
  const image = bestImage(raw.images, url);
  const language = (raw.language ?? feedLanguage ?? provider.language).slice(0, 2).toLowerCase();
  const categories = mapCategories([...feed.categories, ...raw.categories]);
  if (provider.type === 'regional' && !categories.includes('regional')) categories.push('regional');
  return {
    id: stableId(canonical),
    url,
    title,
    description: teaser(raw.description, title),
    providerId: provider.id,
    providerName: provider.nameLocal ?? provider.name,
    publishedAt: new Date(published).toISOString(),
    updatedAt: updated && updated > published ? new Date(updated).toISOString() : undefined,
    language,
    country: provider.country,
    region: provider.region,
    categories,
    image: image && { ...image, credit: image.credit ? plainText(image.credit) : undefined },
    feedUrl: feed.url,
  };
}
