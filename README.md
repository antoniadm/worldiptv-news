# WorldIPTV news snapshots

Scheduled headline snapshots for the WorldIPTV website and TV app, served from
GitHub Pages at <https://antoniadm.github.io/worldiptv-news/data/news/index.json>.

## What it does

About every 30 minutes a GitHub Actions job fetches the publisher RSS/Atom feeds listed in
[`data/sources/news-providers.json`](data/sources/news-providers.json), groups reports
of the same story, ranks them and publishes one small JSON file per edition.

- Each publisher is fetched at most as often as its own refresh interval (15–120
  minutes), with conditional requests (`ETag` / `Last-Modified`), at most two requests
  per host at a time, and an identifying User-Agent.
- Only the headline, a short description from the feed (truncated to about 300
  characters) and a link back to the publisher are kept. Full article text
  (`content:encoded`) is never used. Images are linked from the feed, not copied.
- No scraping, no Google News, no CORS proxies, no AI-generated text.
- Once a day per publisher, the response headers of one current article page are read
  (first 8 KB only) to record whether `X-Frame-Options` / CSP `frame-ancestors` allow
  the page inside the WorldIPTV website. Only those publishers get the in-site
  "Read here" view, which shows the publisher's own page unmodified.
- Network access only to public addresses, with redirect, size and time limits.

Source review and per-publisher notes: [`docs/NEWS_SOURCES.md`](docs/NEWS_SOURCES.md).

**Publishers:** if you would like your feed removed or fetched differently, please
open an issue and it will be handled promptly.

## TV programme guide

The same job publishes the programme guide of the Greek and Cypriot channels at
<https://antoniadm.github.io/worldiptv-news/data/epg.json>. The website and the LG app
read it from here, so new listings need no release. The listings source and the channel
ids are in [`data/sources/guide-channels.json`](data/sources/guide-channels.json). It is
asked every six hours; if it fails, the published guide stays.

## Maintenance

The code is exported from the private WorldIPTV repository with
`node tools/export-news-repo.mjs <this checkout>`; edit it there and export again.
The workflow, `tools/restore-previous.mjs` and the TV guide (`tools/guide-sync.ts`, its
channel list and its tests) live only here.
