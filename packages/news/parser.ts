import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { NewsImage, RawFeedItem } from './types';

/** Feeds larger than this are rejected before parsing. */
export const maxFeedBytes = 3 * 1024 * 1024;
const maxItems = 200;

type Node = Record<string, unknown>;

const asArray = <T>(value: T | T[] | undefined | null): T[] =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];

/** Text content of a parsed node, whether it is a string, a CDATA/#text node or a number. */
function text(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return text(value[0]);
  if (typeof value === 'object') {
    const node = value as Node;
    return text(node['#text'] ?? node['__cdata']);
  }
  return undefined;
}

const attr = (node: unknown, name: string) =>
  node && typeof node === 'object' ? text((node as Node)[`@_${name}`]) : undefined;

function number(value: string | undefined) {
  const parsed = value ? Number.parseInt(value, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function isImage(node: unknown, typeAttr = 'type') {
  const type = attr(node, typeAttr) ?? '';
  const medium = attr(node, 'medium') ?? '';
  const url = attr(node, 'url') ?? attr(node, 'href') ?? '';
  return (
    medium === 'image' ||
    type.startsWith('image/') ||
    (!type && !medium && /\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(url))
  );
}

function mediaImages(item: Node): NewsImage[] {
  const images: NewsImage[] = [];
  const credit = (node: unknown) => text((node as Node | undefined)?.['media:credit']) ?? undefined;
  const groups = [item, ...asArray(item['media:group'] as Node | Node[])];
  for (const group of groups) {
    for (const content of asArray(group['media:content'] as Node | Node[])) {
      const url = attr(content, 'url');
      if (url && isImage(content))
        images.push({
          url,
          width: number(attr(content, 'width')),
          height: number(attr(content, 'height')),
          credit: credit(content) ?? credit(group),
          source: 'media:content',
        });
    }
    for (const thumb of asArray(group['media:thumbnail'] as Node | Node[])) {
      const url = attr(thumb, 'url');
      if (url)
        images.push({
          url,
          width: number(attr(thumb, 'width')),
          height: number(attr(thumb, 'height')),
          credit: credit(group),
          source: 'media:thumbnail',
        });
    }
  }
  for (const enclosure of asArray(item.enclosure as Node | Node[])) {
    const url = attr(enclosure, 'url');
    if (url && isImage(enclosure)) images.push({ url, source: 'enclosure' });
  }
  for (const link of asArray(item.link as Node | Node[])) {
    if (attr(link, 'rel') === 'enclosure' && isImage(link)) {
      const url = attr(link, 'href');
      if (url) images.push({ url, source: 'atom:enclosure' });
    }
  }
  return images;
}

function categories(item: Node): string[] {
  return asArray(item.category as unknown)
    .map((value) => attr(value, 'term') ?? attr(value, 'label') ?? text(value))
    .concat(asArray(item['dc:subject'] as unknown).map(text))
    .filter((value): value is string => !!value && value.trim().length > 0)
    .map((value) => value.trim());
}

function atomLink(entry: Node) {
  const links = asArray(entry.link as unknown);
  const alternate =
    links.find((link) => (attr(link, 'rel') ?? 'alternate') === 'alternate') ?? links[0];
  return attr(alternate, 'href') ?? text(alternate);
}

/**
 * Parses RSS 2.0, RSS 1.0 (RDF), Atom and Media RSS into raw items.
 *
 * Hardening: size cap, DOCTYPE/ENTITY declarations rejected outright (no entity
 * expansion attacks), structural validation before parsing, item cap. Text is returned
 * raw; normalisation strips markup.
 */
export function parseFeed(xml: string): { items: RawFeedItem[]; language?: string } {
  if (xml.length > maxFeedBytes) throw new Error('Feed exceeds size limit');
  const body = (xml.charCodeAt(0) === 0xfeff ? xml.slice(1) : xml).trimStart();
  if (/<!DOCTYPE|<!ENTITY/i.test(body.slice(0, 4096)) || /<!ENTITY/i.test(body))
    throw new Error('Feeds with DOCTYPE or entity declarations are not accepted');
  const valid = XMLValidator.validate(body);
  if (valid !== true) throw new Error(`Invalid XML: ${valid.err.msg}`);
  const parsed = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    cdataPropName: '__cdata',
    processEntities: true,
    htmlEntities: true,
    parseTagValue: false,
    trimValues: true,
  }).parse(body) as Node;

  const rss = parsed.rss as Node | undefined;
  const rdf = parsed['rdf:RDF'] as Node | undefined;
  const feed = parsed.feed as Node | undefined;
  if (rss || rdf) {
    const channel = ((rss?.channel ?? rdf?.channel) as Node | undefined) ?? {};
    const items = asArray((rss ? channel.item : rdf?.item) as Node | Node[]).slice(0, maxItems);
    return {
      language: text(channel.language) ?? text(channel['dc:language']),
      items: items.map((item) => ({
        title: text(item.title) ?? '',
        link: text(item.link) ?? attr(item, 'rdf:about'),
        guid: text(item.guid),
        description:
          text(item.description) ?? text(item['media:description']) ?? text(item['dc:description']),
        published: text(item.pubDate) ?? text(item['dc:date']),
        updated: text(item['atom:updated']),
        categories: categories(item),
        images: mediaImages(item),
      })),
    };
  }
  if (feed) {
    const entries = asArray(feed.entry as Node | Node[]).slice(0, maxItems);
    return {
      language: attr(feed, 'xml:lang'),
      items: entries.map((entry) => ({
        title: text(entry.title) ?? '',
        link: atomLink(entry),
        guid: text(entry.id),
        description: text(entry.summary) ?? text(entry['media:description']),
        published: text(entry.published) ?? text(entry.updated),
        updated: text(entry.updated),
        categories: categories(entry),
        images: mediaImages(entry),
        language: attr(entry, 'xml:lang'),
      })),
    };
  }
  throw new Error('Not an RSS or Atom feed');
}
