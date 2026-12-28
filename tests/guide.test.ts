import { describe, expect, it } from 'vitest';
import { buildGuide, isFresh, parseGuide, REFRESH_MS, xmltvDate } from '../tools/guide-sync';

const now = Date.parse('2026-12-28T12:00:00Z');
const xml = (programmes: string) =>
  `<?xml version="1.0"?><!DOCTYPE tv SYSTEM "xmltv.dtd"><tv>${programmes}</tv>`;
const programme = (channel: string, start: string, stop: string, title: string) =>
  `<programme channel="${channel}" start="${start}" stop="${stop}"><title>${title}</title></programme>`;

describe('TV guide', () => {
  it('keeps wanted channels, converts times to UTC and drops broken entries', () => {
    const programs = parseGuide(
      xml(
        programme('ert1', '20261228140000 +0200', '20261228150000 +0200', '[K8] Ό,τι &amp; Αξίζει') +
          programme('other', '20261228140000 +0200', '20261228150000 +0200', 'Not ours') +
          programme('ert1', '20261228160000 +0200', '20261228150000 +0200', 'Ends first'),
      ),
      new Set(['ert1']),
    );
    expect(programs).toEqual([
      {
        channelId: 'ert1',
        title: '[K8] Ό,τι & Αξίζει',
        start: '2026-12-28T12:00:00.000Z',
        end: '2026-12-28T13:00:00.000Z',
      },
    ]);
  });
  it('refuses entities and times without a zone', () => {
    expect(() => parseGuide('<!DOCTYPE x [<!ENTITY a "b">]><tv/>', new Set())).toThrow();
    expect(xmltvDate('20261228140000')).toBeUndefined();
  });
  it('drops programmes older than a day and refuses a guide that has run out', () => {
    const at = (start: string, end: string) => ({ channelId: 'a', title: 't', start, end });
    const old = at('2026-12-26T10:00:00Z', '2026-12-26T11:00:00Z');
    const next = at('2026-12-28T13:00:00Z', '2026-12-28T14:00:00Z');
    expect(buildGuide([old, next], 's', now).programs).toEqual([next]);
    expect(() => buildGuide([old], 's', now)).toThrow('No current');
  });
  it('asks the source again only after the refresh interval', () => {
    const guide = { generatedAt: new Date(now).toISOString(), source: 's', programs: [] };
    expect(isFresh(guide, now + REFRESH_MS - 1)).toBe(true);
    expect(isFresh(guide, now + REFRESH_MS)).toBe(false);
    expect(isFresh(undefined, now)).toBe(false);
  });
});
