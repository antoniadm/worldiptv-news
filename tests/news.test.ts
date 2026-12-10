import { describe, expect, it } from 'vitest';
import { clusterArticles } from '../packages/news/clustering';
import { deduplicate } from '../packages/news/deduplicate';
import { allowsFraming } from '../packages/news/framing';
import { imageReachable, withoutBlockedImages } from '../packages/news/images';
import {
  canonicalUrl,
  mapCategories,
  plainText,
  safeImageUrl,
  teaser,
  toArticle,
} from '../packages/news/normalize';
import { parseFeed } from '../packages/news/parser';
import { buildEditionSnapshot } from '../packages/news/pipeline';
import { defaultEditions, usableProviders } from '../packages/news/providers';
import { independentSources, rankStories, toCluster } from '../packages/news/ranking';
import type { NewsArticle, NewsProvider, ProviderRegistry } from '../packages/news/types';

const now = Date.parse('2026-12-08T12:00:00Z');
const at = (hoursAgo: number) => new Date(now - hoursAgo * 3600_000).toISOString();

const provider = (id: string, extra: Partial<NewsProvider> = {}): NewsProvider => ({
  id,
  name: id.toUpperCase(),
  homepage: `https://${id}.example`,
  country: 'GR',
  language: 'el',
  type: 'newspaper',
  editions: ['gr'],
  attribution: id,
  terms: { status: 'unclear' },
  enabled: true,
  refreshMinutes: 30,
  feeds: [{ url: `https://${id}.example/feed`, categories: [], verified: true }],
  ...extra,
});

let seq = 0;
const article = (over: Partial<NewsArticle>): NewsArticle => ({
  id: `a${++seq}`,
  url: `https://example.com/${seq}`,
  title: 'Untitled',
  providerId: 'p1',
  providerName: 'P1',
  publishedAt: at(1),
  language: 'en',
  country: 'GB',
  categories: [],
  feedUrl: 'https://example.com/feed',
  ...over,
});

const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Fixture</title><language>el</language>
<item>
  <title><![CDATA[Σεισμός 5,2 Ρίχτερ στην Κρήτη]]></title>
  <link>https://news.example/greece/seismos?utm_source=rss&amp;id=7</link>
  <description><![CDATA[<p>Ισχυρός σεισμός <b>σημειώθηκε</b> το πρωί.</p><script>alert(1)</script>]]></description>
  <pubDate>Tue, 08 Dec 2026 10:30:00 +0200</pubDate>
  <category>Κοινωνία</category>
  <media:content url="https://img.example/large.jpg" medium="image" width="1200" height="675"><media:credit>Photo: Agency</media:credit></media:content>
  <media:thumbnail url="https://img.example/thumb.jpg" width="200"/>
</item>
<item>
  <title>Without link</title>
  <pubDate>Tue, 08 Dec 2026 10:00:00 +0200</pubDate>
</item>
</channel></rss>`;

const atom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">
  <title>Atom fixture</title>
  <entry>
    <title>Parliament passes climate bill</title>
    <link rel="alternate" href="https://atom.example/climate-bill"/>
    <link rel="enclosure" type="image/jpeg" href="http://atom.example/photo.jpg"/>
    <id>tag:atom.example,2026:1</id>
    <published>2026-12-08T09:00:00Z</published>
    <updated>2026-12-08T10:00:00Z</updated>
    <summary>The vote followed a long debate.</summary>
    <category term="Politics"/>
  </entry>
</feed>`;

describe('feed parsing', () => {
  it('reads RSS 2.0 with Media RSS images, CDATA and categories', () => {
    const { items, language } = parseFeed(rss);
    expect(language).toBe('el');
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe('Σεισμός 5,2 Ρίχτερ στην Κρήτη');
    expect(items[0].categories).toEqual(['Κοινωνία']);
    expect(items[0].images.map((image) => image.source)).toEqual([
      'media:content',
      'media:thumbnail',
    ]);
    expect(items[0].images[0].credit).toBe('Photo: Agency');
  });

  it('reads Atom with alternate links and image enclosures', () => {
    const { items, language } = parseFeed(atom);
    expect(language).toBe('en');
    expect(items[0].link).toBe('https://atom.example/climate-bill');
    expect(items[0].images[0]).toMatchObject({ source: 'atom:enclosure' });
    expect(items[0].categories).toEqual(['Politics']);
  });

  it('rejects entity declarations, invalid XML, non-feeds and oversized input', () => {
    const bomb = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol">]><rss><channel><item><title>&lol;</title></item></channel></rss>`;
    expect(() => parseFeed(bomb)).toThrow(/entity/i);
    expect(() => parseFeed('<rss><channel><item>')).toThrow(/Invalid XML/);
    expect(() => parseFeed('<html><body/></html>')).toThrow(/Not an RSS/);
    expect(() => parseFeed(`<rss>${' '.repeat(3 * 1024 * 1024 + 1)}</rss>`)).toThrow(/size/);
  });
});

describe('normalisation', () => {
  it('canonicalises URLs and drops tracking parameters and fragments', () => {
    expect(canonicalUrl('https://www.News.example/a/?utm_source=x&b=2&a=1#top')).toBe(
      'https://news.example/a?a=1&b=2',
    );
    expect(canonicalUrl('javascript:alert(1)')).toBeUndefined();
    expect(canonicalUrl('https://user:pw@news.example/a')).toBeUndefined();
  });

  it('strips markup and scripts and keeps only a short teaser', () => {
    expect(plainText('<p>Hi <b>there</b></p><script>alert(1)</script>&amp; more')).toBe(
      'Hi there & more',
    );
    const long = `${'Sentence one is here. '.repeat(30)}`;
    const short = teaser(long, 'Title')!;
    expect(short.length).toBeLessThanOrEqual(241);
    expect(short.endsWith('…')).toBe(true);
    expect(teaser('Title', 'Title')).toBeUndefined();
  });

  it('only keeps https images and never data or script URLs', () => {
    expect(safeImageUrl('http://img.example/a.jpg')).toBe('https://img.example/a.jpg');
    expect(safeImageUrl('data:image/png;base64,AAAA')).toBeUndefined();
    expect(safeImageUrl('javascript:alert(1)')).toBeUndefined();
  });

  it('maps Greek and English labels onto the shared taxonomy', () => {
    expect(mapCategories(['Πολιτική'])).toContain('politics');
    expect(mapCategories(['ΟΙΚΟΝΟΜΙΑ'])).toContain('economy');
    expect(mapCategories(['Αθλητικά'])).toContain('sports');
    expect(mapCategories(['Technology'])).toContain('technology');
    expect(mapCategories(['Unrelated label'])).toEqual([]);
  });

  it('normalises items with attribution, stable ids and the best permitted image', () => {
    const source = provider('fixture');
    const { items, language } = parseFeed(rss);
    const result = toArticle(items[0], source, source.feeds[0], now, language)!;
    expect(result.url).toContain('https://news.example/greece/seismos');
    expect(result.providerName).toBe('FIXTURE');
    expect(result.publishedAt).toBe('2026-12-08T08:30:00.000Z');
    expect(result.image?.url).toBe('https://img.example/large.jpg');
    expect(result.description).toBe('Ισχυρός σεισμός σημειώθηκε το πρωί.');
    expect(result.categories).toContain('society');
    const again = toArticle(items[0], source, source.feeds[0], now, language)!;
    expect(again.id).toBe(result.id);
    expect(toArticle(items[1], source, source.feeds[0], now)).toBeUndefined();
  });

  it('drops future-dated and expired items (freshness)', () => {
    const source = provider('fixture');
    const item = { title: 'x', link: 'https://a.example/x', categories: [], images: [] };
    expect(toArticle({ ...item, published: at(-2) }, source, source.feeds[0], now)).toBeUndefined();
    expect(toArticle({ ...item, published: at(80) }, source, source.feeds[0], now)).toBeUndefined();
    expect(toArticle({ ...item, published: at(2) }, source, source.feeds[0], now)).toBeDefined();
  });
});

describe('deduplication', () => {
  it('merges the same URL across feeds and keeps the richer copy', () => {
    const plain = article({ url: 'https://n.example/a?utm_source=rss', categories: ['politics'] });
    const rich = article({
      url: 'https://www.n.example/a',
      image: { url: 'https://i.example/a.jpg', source: 'media:content' },
      categories: ['world'],
    });
    const [only] = deduplicate([plain, rich]);
    expect(deduplicate([plain, rich])).toHaveLength(1);
    expect(only.image).toBeDefined();
    expect(only.categories.sort()).toEqual(['politics', 'world']);
  });

  it('merges identical headlines from the same publisher but not across publishers', () => {
    const a = article({ title: 'Storm hits coast', providerId: 'p1' });
    const b = article({ title: 'Storm hits coast!', providerId: 'p1' });
    const c = article({ title: 'Storm hits coast', providerId: 'p2' });
    expect(deduplicate([a, b, c])).toHaveLength(2);
  });
});

describe('story grouping', () => {
  const quake = [
    article({
      providerId: 'a',
      title: 'Earthquake of magnitude 5.2 strikes Crete',
      publishedAt: at(3),
    }),
    article({
      providerId: 'b',
      title: 'Crete earthquake: 5.2 tremor felt across Heraklion',
      publishedAt: at(2),
    }),
    article({
      providerId: 'c',
      title: 'Strong earthquake shakes Crete, no injuries reported',
      publishedAt: at(1),
    }),
  ];
  const unrelated = [
    article({
      providerId: 'd',
      title: 'Central bank holds interest rates steady',
      publishedAt: at(2),
    }),
    article({
      providerId: 'e',
      title: 'Earthquake drill held at Athens schools',
      publishedAt: at(2),
    }),
  ];

  it('groups reports of the same event from different publishers', () => {
    const stories = clusterArticles([...quake, ...unrelated]);
    const crete = stories.find((story) => story.articles.length === 3);
    expect(crete?.articles.map((item) => item.providerId).sort()).toEqual(['a', 'b', 'c']);
    expect(crete?.sharedTerms).toContain('crete');
  });

  it('does not merge unrelated events that share a common word', () => {
    const stories = clusterArticles([...quake, ...unrelated]);
    const drill = stories.find((story) => story.articles.some((item) => item.providerId === 'e'));
    expect(drill?.articles).toHaveLength(1);
    expect(stories).toHaveLength(3);
  });

  it('groups Greek reports despite inflection and accents', () => {
    const greek = [
      article({ providerId: 'a', language: 'el', title: 'Σεισμός 5,2 Ρίχτερ στην Κρήτη' }),
      article({ providerId: 'b', language: 'el', title: 'Ισχυρός σεισμός ταρακούνησε την Κρήτη' }),
      article({
        providerId: 'c',
        language: 'el',
        title: 'Νέα μέτρα για την ακρίβεια από την κυβέρνηση',
      }),
    ];
    const stories = clusterArticles(greek);
    expect(stories.find((story) => story.articles.length === 2)).toBeDefined();
    expect(stories).toHaveLength(2);
  });

  it('groups French, Italian and Spanish reports and ignores shared dates', () => {
    const stories = clusterArticles([
      article({
        providerId: 'a',
        language: 'fr',
        title: 'Eisenkot nouveau Premier ministre d’Israël',
      }),
      article({
        providerId: 'b',
        language: 'fr',
        title: 'Israël : Gadi Eisenkot succède à Netanyahou',
      }),
      article({ providerId: 'c', language: 'it', title: 'Sapori e colori del 10/12/2026' }),
      article({ providerId: 'd', language: 'it', title: 'TG2 Post del 10/12/2026' }),
      article({
        providerId: 'e',
        language: 'es',
        title: 'Gadi Eisenkot gana las elecciones en Israel y destrona a Netanyahu',
      }),
      article({
        providerId: 'f',
        language: 'es',
        title: 'Eisenkot gana en Israel: fin de la era Netanyahu',
      }),
    ]);
    const sizes = (language: string) =>
      stories
        .filter((story) => story.articles[0].language === language)
        .map((story) => story.articles.length)
        .sort();
    expect(sizes('fr')).toEqual([2]);
    expect(sizes('it')).toEqual([1, 1]);
    expect(sizes('es')).toEqual([2]);
  });

  it('maps French, Italian and Spanish section labels to topics', () => {
    expect(mapCategories(['Politique'])).toContain('politics');
    expect(mapCategories(['Cronaca'])).toContain('society');
    expect(mapCategories(['Deportes'])).toContain('sports');
    expect(mapCategories(['Santé'])).toContain('health');
    expect(mapCategories(['Esteri'])).toContain('world');
    expect(mapCategories(['Économie'])).toContain('economy');
  });

  it('keeps languages and distant time windows apart', () => {
    const stories = clusterArticles([
      article({ providerId: 'a', title: 'Crete earthquake 5.2', publishedAt: at(1) }),
      article({ providerId: 'b', title: 'Crete earthquake 5.2', publishedAt: at(60) }),
      article({
        providerId: 'c',
        language: 'el',
        title: 'Crete earthquake 5.2',
        publishedAt: at(1),
      }),
    ]);
    expect(stories).toHaveLength(3);
  });
});

describe('ranking and diversity', () => {
  it('counts syndicated agency copies as one independent source', () => {
    const copy = 'Government announces new measures against inflation in a statement on Monday';
    const reports = [
      article({ providerId: 'agency', title: copy }),
      article({ providerId: 'reprint1', title: copy }),
      article({ providerId: 'reprint2', title: copy }),
      article({ providerId: 'own', title: 'Inflation measures: what changes for households' }),
    ];
    expect(independentSources(reports)).toBe(2);
  });

  it('ranks multi-publisher stories above single reports of the same age', () => {
    const headlines = [
      'Storm floods the northern valley',
      'Residents evacuated as river rises',
      'Rescue crews reach flooded villages',
      'Weather service warns of more rain',
    ];
    const story = (id: string, providers: string[]) => ({
      id,
      sharedTerms: [],
      articles: providers.map((providerId, index) =>
        article({ providerId, title: `${id} ${headlines[index]}` }),
      ),
    });
    const wide = toCluster(story('wide', ['a', 'b', 'c', 'd']), now);
    const single = toCluster(story('single', ['a']), now);
    expect(wide.score).toBeGreaterThan(single.score);
    expect(wide.independentSources).toBe(4);
  });

  it('limits how many top stories one publisher can lead', () => {
    const articles = new Map<string, NewsArticle>();
    const clusters = Array.from({ length: 6 }, (_, index) => {
      const lead = article({ providerId: index < 4 ? 'dominant' : `other${index}` });
      articles.set(lead.id, lead);
      return {
        ...toCluster({ id: `s${index}`, sharedTerms: [], articles: [lead] }, now),
        score: 10 - index,
      };
    });
    const ranked = rankStories(clusters, articles, 2, 4);
    const leads = ranked.slice(0, 4).map((cluster) => articles.get(cluster.leadId)!.providerId);
    expect(leads.filter((id) => id === 'dominant')).toHaveLength(2);
  });
});

describe('editions and source permissions', () => {
  it('offers Ελλάδα and World to Greek users, World and followed countries to others', () => {
    expect(defaultEditions('el', ['GR'])).toEqual(['gr', 'world-en', 'gr-world']);
    expect(defaultEditions('en', ['US', 'GB'])).toEqual(['world-en', 'us', 'gb']);
    expect(defaultEditions('en', [])).toEqual(['world-en']);
    expect(defaultEditions('en', ['GR'])).toEqual(['world-en', 'gr']);
    expect(defaultEditions('de', ['DE'])).toEqual(['world-en']);
  });

  it('excludes disabled, restricted and unverified sources', () => {
    const registry: ProviderRegistry = {
      version: 1,
      checkedAt: at(0),
      providers: [
        provider('ok'),
        provider('off', { enabled: false }),
        provider('restricted', { terms: { status: 'restricted' } }),
        provider('broken', {
          feeds: [{ url: 'https://b.example/feed', categories: [], verified: false }],
        }),
        provider('world', { editions: ['world-en'] }),
      ],
    };
    expect(usableProviders(registry, 'gr').map((item) => item.id)).toEqual(['ok']);
  });

  it('builds an edition snapshot with clusters, attribution and isolated feed health', () => {
    const items = [
      article({ providerId: 'a', title: 'Crete earthquake 5.2 felt in Heraklion' }),
      article({ providerId: 'b', title: 'Earthquake in Crete: 5.2 tremor, no damage' }),
      article({ providerId: 'a', title: 'Old story', publishedAt: at(100) }),
    ];
    const snapshot = buildEditionSnapshot(
      'world-en',
      items,
      [provider('a'), provider('b')],
      [
        { providerId: 'a', url: 'https://a.example/feed', ok: true, items: 2, checkedAt: at(0) },
        {
          providerId: 'b',
          url: 'https://b.example/feed',
          ok: false,
          items: 0,
          checkedAt: at(0),
          error: 'HTTP 503',
        },
      ],
      now,
    );
    expect(snapshot.articles).toHaveLength(2);
    expect(snapshot.clusters[0].articleIds).toHaveLength(2);
    expect(snapshot.articles.every((item) => item.clusterId === snapshot.clusters[0].id)).toBe(
      true,
    );
    expect(snapshot.providers.map((item) => item.id).sort()).toEqual(['a', 'b']);
    expect(snapshot.health.find((item) => !item.ok)?.error).toBe('HTTP 503');
  });
});

describe('in-site reader permission', () => {
  const site = ['https://world-iptv.lovable.app'];
  it('allows pages without framing restrictions', () => {
    expect(allowsFraming({}, site)).toBe(true);
    expect(allowsFraming({ contentSecurityPolicy: "default-src 'self'" }, site)).toBe(true);
  });
  it('respects X-Frame-Options', () => {
    expect(allowsFraming({ xFrameOptions: 'DENY' }, site)).toBe(false);
    expect(allowsFraming({ xFrameOptions: 'SAMEORIGIN, SAMEORIGIN' }, site)).toBe(false);
    expect(allowsFraming({ xFrameOptions: 'ALLOW-FROM https://example.org' }, site)).toBe(false);
  });
  it('respects CSP frame-ancestors', () => {
    expect(allowsFraming({ contentSecurityPolicy: "frame-ancestors 'none'" }, site)).toBe(false);
    expect(allowsFraming({ contentSecurityPolicy: "frame-ancestors 'self'" }, site)).toBe(false);
    expect(
      allowsFraming({ contentSecurityPolicy: 'frame-ancestors https://*.theverge.com' }, site),
    ).toBe(false);
    expect(allowsFraming({ contentSecurityPolicy: 'frame-ancestors *' }, site)).toBe(true);
    expect(allowsFraming({ contentSecurityPolicy: 'frame-ancestors https:' }, site)).toBe(true);
    expect(
      allowsFraming(
        { contentSecurityPolicy: "frame-ancestors 'self' https://*.lovable.app" },
        site,
      ),
    ).toBe(true);
    expect(
      allowsFraming(
        { contentSecurityPolicy: ['frame-ancestors *', "frame-ancestors 'self'"] },
        site,
      ),
    ).toBe(false);
  });
});

describe('publisher photos', () => {
  it('counts a photo as loading only for a 2xx image answer', () => {
    expect(imageReachable({ status: 200, contentType: 'image/jpeg' })).toEqual({ reachable: true });
    expect(
      imageReachable({ status: 200, contentType: 'image/webp; charset=binary' }).reachable,
    ).toBe(true);
    expect(imageReachable({ status: 403, contentType: 'text/html' })).toEqual({
      reachable: false,
      reason: 'HTTP 403',
    });
    // Hotlink protection often answers 200 with a page, or an SVG placeholder.
    expect(imageReachable({ status: 200, contentType: 'text/html' }).reachable).toBe(false);
    expect(imageReachable({ status: 200, contentType: 'image/svg+xml' }).reachable).toBe(false);
  });
  it('drops photos only for publishers found to refuse them', () => {
    const photo = { url: 'https://img.example.org/a.jpg', source: 'media:content' as const };
    const articles = [
      { providerId: 'open', image: photo },
      { providerId: 'closed', image: photo },
      { providerId: 'unknown', image: photo },
    ];
    const at = '2026-12-11T00:00:00Z';
    expect(
      withoutBlockedImages(articles, {
        open: { reachable: true, checkedAt: at, url: photo.url },
        closed: { reachable: false, checkedAt: at, url: photo.url, reason: 'HTTP 403' },
      }).map((article) => Boolean(article.image)),
    ).toEqual([true, false, true]);
  });
});
