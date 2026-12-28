/**
 * Refreshes the TV programme guide that the WorldIPTV website and the LG app read from
 * GitHub Pages (data/epg.json). It runs with the news job, but contacts the listings
 * source only when the published guide is older than REFRESH_MS. If the source fails or
 * has nothing current, the published guide stays as it is.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { retry, safeGet } from './safe-network';

export interface Programme {
  channelId: string;
  title: string;
  start: string;
  end: string;
  description?: string;
}
export interface Guide {
  generatedAt: string;
  source: string;
  programs: Programme[];
}

const HOUR = 3_600_000;
export const REFRESH_MS = 6 * HOUR;
/** Finished programmes stay for a day, so the guide can still page back a little. */
export const KEEP_PAST_MS = 24 * HOUR;

function cleanText(value: unknown): string {
  return String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);
}
function textValue(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value;
  return cleanText(
    typeof first === 'object' ? (first as { '#text'?: string } | null)?.['#text'] : first,
  );
}

/** XMLTV times carry their own zone; one without a zone is ambiguous and refused. */
export function xmltvDate(value: string): string | undefined {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4}|Z)$/.exec(value);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second = '00', zone] = match;
  const offset = zone === 'Z' ? 'Z' : `${zone.slice(0, 3)}:${zone.slice(3)}`;
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${offset}`);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : undefined;
}

export function parseGuide(xml: string, wanted: ReadonlySet<string>): Programme[] {
  const body = xml.replace(/<!DOCTYPE\s+tv\s+SYSTEM\s+["']xmltv\.dtd["']\s*>/i, '');
  if (/<!DOCTYPE|<!ENTITY/i.test(body)) throw new Error('XML entities and DTDs are not accepted');
  if (XMLValidator.validate(body) !== true) throw new Error('Invalid XMLTV document');
  const parsed = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    processEntities: true,
    isArray: (name) => ['channel', 'programme', 'display-name', 'title', 'desc'].includes(name),
  }).parse(body);
  if (!parsed.tv || typeof parsed.tv !== 'object') throw new Error('XMLTV root is missing');
  const programs: Programme[] = [];
  for (const item of parsed.tv.programme ?? []) {
    const channelId = cleanText(item['@_channel']);
    const start = xmltvDate(String(item['@_start']));
    const end = xmltvDate(String(item['@_stop']));
    const title = textValue(item.title);
    if (!wanted.has(channelId) || !start || !end || end <= start || !title) continue;
    const description = textValue(item.desc);
    programs.push({ channelId, title, start, end, ...(description && { description }) });
  }
  return programs.sort((a, b) => a.start.localeCompare(b.start));
}

export function buildGuide(programs: Programme[], source: string, now: number): Guide {
  const kept = programs.filter((program) => Date.parse(program.end) > now - KEEP_PAST_MS);
  if (!kept.some((program) => Date.parse(program.end) > now))
    throw new Error('No current or upcoming programmes');
  return { generatedAt: new Date(now).toISOString(), source, programs: kept };
}

export const isFresh = (guide: Guide | undefined, now: number) =>
  !!guide && now - Date.parse(guide.generatedAt) < REFRESH_MS;

async function main() {
  const file = path.join(process.env.GUIDE_OUTPUT_DIR ?? 'site/data', 'epg.json');
  const now = Date.now();
  const published = await readFile(file, 'utf8')
    .then((text) => JSON.parse(text) as Guide)
    .catch(() => undefined);
  if (isFresh(published, now)) {
    console.log(`TV guide: keeping the one from ${published!.generatedAt}.`);
    return;
  }
  const { source, channels } = JSON.parse(
    await readFile('data/sources/guide-channels.json', 'utf8'),
  ) as { source: string; channels: string[] };
  try {
    const { body } = await retry(() =>
      safeGet(source, { maxBytes: 24 * 1024 * 1024, timeoutMs: 45_000 }),
    );
    const xml = (
      body[0] === 0x1f && body[1] === 0x8b
        ? gunzipSync(body, { maxOutputLength: 64 * 1024 * 1024 })
        : body
    ).toString('utf8');
    const guide = buildGuide(parseGuide(xml, new Set(channels)), source, now);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(guide));
    const count = new Set(guide.programs.map((program) => program.channelId)).size;
    const until = guide.programs.reduce((last, { end }) => (end > last ? end : last), '');
    console.log(`TV guide: ${count} channels, ${guide.programs.length} programmes until ${until}`);
  } catch (error) {
    // Never fail the news job over the guide; the annotation keeps the problem visible.
    console.log(`::warning::TV guide refresh failed, the published guide is kept: ${error}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
