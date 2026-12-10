# News sources — verified provider registry

Registry: [`data/sources/news-providers.json`](../data/sources/news-providers.json) · Checked: 2026-12-08T21:59:18.458Z

126 providers listed · 308 feed URLs recorded · 301 verified · 278 recommended · 98 providers eligible · 64 enabled (phase 1)

This is evidence for the planned news aggregator: a scheduled GitHub Actions job fetches publisher RSS/Atom feeds server-side and publishes small static JSON snapshots. The app shows **headline + short description + link back to the publisher**, with images only where the feed supplies them. Google News RSS, scraping, and public CORS proxies are out of scope and were not used.

## Method

- **Where the URLs came from.** Every feed URL comes from the publisher. Either the homepage has a `<link rel="alternate" type="application/rss+xml|atom+xml">`, the publisher's RSS index page lists it (BBC, CBS, ABC US, Sky, France 24, CNA, CBC, Ars, NASA, ScienceDaily, The Hindu, HT, Indian Express, Straits Times, The Conversation, Newsbeast, News.gr), or I probed a conventional path (`/feed/`, `/rss`, `/rss.xml`, WordPress `<section>/feed/`, Joomla `?format=feed&type=rss`) and the fetch returned a valid feed. Probed URLs that failed are **not** in the registry. They appear only in provider `notes`.
- **How each feed was fetched.** One `curl` call per feed: `-L --compressed -m 15 --max-filesize 2000000`, User-Agent `WorldIPTV-feed-check/1.0`. I recorded the HTTP status, the final URL, the format, the item count, the newest item date, where images come from, the length and kind of descriptions, `<language>`, and the encoding. I did **not** spoof a browser User-Agent. Sites that block an identified bot are recorded as blocked.
- **Feed fields.**
  - `verified`: HTTP 200, parses as RSS/Atom, has at least 1 item, and the newest item is under 14 days old.
  - `recommended`: verified, at least 5 dated items, newest item under 48 h old, and the description is a summary (not the full article and not empty).
- **Provider fields.**
  - `eligible`: at least one recommended feed, and terms are not `restricted`.
  - `enabled`: eligible **and** in the phase-1 initial set. `phase: 2` means eligible but held back for volume, licensing or editorial reasons.
- **What "descriptions" means.** It is judged on `<description>`/`<summary>` only. Many WordPress feeds also put the full article in `content:encoded`. Those feeds are flagged, and the job must ignore that element.
- **What "images" means.**
  - `media:thumbnail`, `media:content`, `enclosure`: structured image elements (preferred).
  - `inline-html`: an `<img>` inside the description HTML.
  - `inline-html (content:encoded only)`: the only image is inside the full-text body.
  - `non-standard <image>`: CBS only.
  - `partial`: fewer than half the items have an image.
- **Photos that refuse to load elsewhere.** The app loads feed photos straight from the publisher, without a referrer. Once a day the news job tries one current photo per publisher the same way (first 4 KB only, `packages/news/images.ts`). A publisher that answers with an error or a page instead of a photo gets text tiles in the snapshots, so no screen waits on photos that will fail. On 11 Dec 2026 this applied to Japan Times, Cyprus Mail and Hindustan Times (28 publishers with photos checked).
- **Limits.** This is one snapshot from the evening of 8 Dec 2026 (Europe/Athens). Item counts and freshness change. Re-run the check from the CI runner (Linux, OpenSSL) before go-live. One site, eleftheriaonline.gr, failed TLS only because of the Windows/schannel client used here.

## Reuters and AP: no open feeds

- **Reuters.** `https://www.reuters.com/` and `https://www.reuters.com/tools/rss` both return **HTTP 401** to a non-browser client, which is bot protection. `robots.txt` lists only XML sitemaps (`/arc/outboundfeeds/sitemap-index/…`, `news-sitemap-index`, …). These are sitemaps, not syndication feeds, and using them would be scraping. Reuters content is licensed commercially (Reuters Connect).
- **AP.** `https://apnews.com/` returns **HTTP 403** (Cloudflare) to the bot User-Agent. `robots.txt` lists only sitemaps (`ap-sitemap.xml`, `news-sitemap-content.xml`, `hubs-sitemap-content.xml`, …). There is no RSS endpoint, so AP content needs a licence (AP Newsroom / AP API).
- **Consequence.** Both are in the registry with `terms.status: "restricted"`, no feeds, and `enabled: false`. Wire copy still reaches us indirectly. Many enabled publishers (ot.gr, ERTnews, Japan Times, The Hindu, …) publish agency-sourced stories under their own feeds and with their own attribution.

## Terms and licensing

| Status | Providers | Basis |
|---|---|---|
| **permitted** | ScienceDaily, NASA | ScienceDaily's RSS page encourages webmasters to "integrate our RSS feeds into your web site, so long as you do not post our full-text articles" and they credit ScienceDaily with a link. NASA's media guidelines say NASA content is "generally not subject to copyright in the United States" (no implied endorsement). |
| **restricted** | The Guardian, News.gr, Reuters, AP, ΑΠΕ-ΜΠΕ, ΚΥΠΕ (CNA Cyprus) | Guardian feeds page: "for personal, non-commercial purposes". News.gr RSS page: free "only for strictly personal use". Reuters, AP and the two national agencies sell their wire and publish no open RSS. |
| **unclear (with explicit conditions)** | CNA (Channel NewsAsia), CBC, The Hindu | CNA RSS terms allow use only with a direct link to the article. They forbid editing the feed, intermediate pages, ads targeted at feed content, and passing the feed to third parties. CBC invites integrating feeds "into your blog or other interface", but commercial use needs CBC's commercial arrangement. The Hindu's RSS page carries its own T&C, which were not fully extracted. |
| **unclear** | everyone else | The feed is publicly advertised, but no reuse licence was found. Greek publishers' Όροι χρήσης reserve all rights and do not mention RSS. |

What follows from this:
- Headline, short snippet and link-back with visible attribution is the conventional use of a public RSS feed. It is still not an explicit licence for most providers.
- Before any public or commercial launch, send each phase-1 publisher a short notice or permission request.
- Honour removal requests quickly. Add a per-provider kill switch: `enabled: false` in the registry.
- Never show `content:encoded`. Truncate descriptions to about 300 characters.
- Don't place ads against feed content. CNA forbids this explicitly.

## Coverage by edition and category

Each cell shows **enabled / eligible** providers that have a recommended feed tagged with that category. `top` and `latest` come from main feeds, which mix every topic. A category the job cannot fill from a dedicated feed can be filled by keyword- or `<category>`-based classification of main-feed items.

The `gr-world` edition is defined as Greek-language international news. It is built from DW Greek, Euronews Greek, and the **`world`-category feeds** of Greek publishers that list `gr-world` (ERTnews, in.gr, Ναυτεμπορική, NewsIT, ΕφΣυν, Το Βήμα, Τα Νέα, CNN Greece, Newsbeast, ot.gr). The job should use only those publishers' `world` feeds for this edition. Other categories appear in the matrix only because those publishers carry the `gr-world` tag.

| edition | providers on/eligible/listed | top | latest | politics | world | society | business | economy | technology | science | health | environment | sports | entertainment | culture | regional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| gr | 30/54/69 | 14/15 | 14/15 | 8/8 | 10/10 | 9/10 | 3/3 | 11/11 | 8/9 | 4/4 | 3/3 | 4/4 | 10/10 | 1/5 | 9/11 | 14/32 |
| gr-world | 12/12/12 | 10/10 | 10/10 | 8/8 | 12/12 | 9/9 | 2/2 | 10/10 | 7/7 | 4/4 | 3/3 | 4/4 | 9/9 | 1/1 | 8/8 | 1/1 |
| gr-en | 2/3/3 | 2/3 | 1/1 | 0/0 | 0/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| cy | 3/3/9 | 3/3 | 3/3 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| world-en | 28/34/39 | 21/27 | 5/6 | 7/7 | 12/15 | 0/0 | 9/10 | 4/4 | 10/10 | 9/10 | 6/6 | 3/3 | 5/6 | 6/6 | 4/4 | 0/1 |
| us | 8/9/11 | 4/4 | 0/0 | 3/3 | 3/3 | 0/0 | 3/3 | 1/1 | 6/6 | 4/4 | 2/2 | 0/0 | 1/2 | 2/2 | 1/1 | 0/0 |
| gb | 3/3/4 | 3/3 | 0/0 | 2/2 | 2/2 | 0/0 | 2/2 | 1/1 | 2/2 | 1/1 | 1/1 | 1/1 | 1/1 | 2/2 | 1/1 | 0/0 |
| au | 1/1/2 | 1/1 | 1/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| ca | 2/2/2 | 2/2 | 0/0 | 1/1 | 1/1 | 0/0 | 1/1 | 0/0 | 1/1 | 1/1 | 1/1 | 0/0 | 1/1 | 1/1 | 1/1 | 0/0 |
| in | 2/2/3 | 2/2 | 1/1 | 0/0 | 2/2 | 0/0 | 1/1 | 1/1 | 0/0 | 1/1 | 0/0 | 0/0 | 1/1 | 1/1 | 0/0 | 0/0 |
| ie | 1/1/1 | 1/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| sg | 1/2/2 | 1/2 | 0/1 | 0/0 | 1/2 | 0/0 | 0/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/1 | 0/0 | 0/0 | 0/1 |
| jp | 1/1/1 | 1/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| nz | 1/1/1 | 1/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| hk | 0/1/1 | 0/1 | 0/0 | 0/0 | 0/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| pk | 0/0/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| np | 0/0/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| ng | 0/1/1 | 0/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| ar | 0/1/1 | 0/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| br | 0/1/1 | 0/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |
| cr | 0/1/1 | 0/1 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 |

**Gaps called out**
- **gb:** The Guardian is restricted, which leaves BBC, Sky and The Independent. There is no `latest` or `society` feed, and `regional` (England/Scotland/Wales) feeds were not checked. BBC regional feeds exist on the BBC feeds page but were not verified in this pass.
- **au:** only ABC Australia (Just In and Top Stories). Guardian Australia is restricted. The Conversation AU feeds are listed by the publisher but were not checked.
- **cy:** top and latest only. CyBC/RIK and Kathimerini Cyprus have no public feed, ΚΥΠΕ is restricted, and SigmaLive descriptions are full-text. The Greek-language side is thin (Φιλελεύθερος only). Philenews section feeds were not checked.
- **gr-en:** only eKathimerini and tovima.com (Greek Reporter is phase 2). There are no category feeds.
- **gr entertainment:** only Newsbeast is enabled. MEGA, OPEN, Unboxholics and Monopoli are phase 2. MEGA and OPEN feeds are TV-programme promos, not news. ANT1 has no working feed.
- **gr business:** Capital.gr, ot.gr and Ναυτεμπορική cover it. SPORT24, NEWS 24/7 and SDNA are unavailable (blocked or abandoned), so Greek sports rely on Gazzetta plus section feeds.
- **world-en society, regional:** no dedicated feeds. Use main-feed classification.
- **in:** The Indian Express has only a business feed checked, and its items have no description.
- **Thin country editions:** pk, np, ng, ar, br, cr and hk have one outlet each and are phase 2 or off. Dawn has full-text descriptions and Kathmandu Post has undated items. Coverage of Africa and Latin America is thin. Daily Maverick's homepage is behind Cloudflare (feed not checked), Nation (Kenya) returned 403, and Africanews and News24 returned 404 on `/rss`.
- **jp:** NHK World has no feed (JS-only site), which leaves The Japan Times.

## Greek regional coverage

The ERTnews regional-stations feed (`/news/perifereiakoi-stathmoi/feed/`, 35 items, updated every few minutes) is enabled and covers ERT's regional stations nationwide. It is the backbone of the `regional` category. Local publishers by administrative region:

| Region | Enabled (phase 1) | Eligible (phase 2) | No usable feed |
|---|---|---|---|
| Central Macedonia | Τύπος Θεσσαλονίκης | Μακεδονία (emakedonia.gr), Voria.gr, Thesstoday | — |
| Crete | Cretalive | Νέα Κρήτη, Χανιώτικα Νέα, Flashnews.gr | Πατρίς (no feed) |
| Peloponnese | Notospress.gr | — | ArcadiaPortal.gr (feed quality), Ελευθερία Καλαμάτας (no feed) |
| Epirus | EpirusPost | — | — |
| Thessaly | Larissanet.gr | OnLarissa.gr | ThessaliaNews (feed quality), Ταχυδρόμος Μαγνησίας (no feed) |
| Western Greece | Pelop.gr (Πελοπόννησος) | tempo24.news, AgrinioPress | — |
| Western Macedonia | Kozan.gr | — | — |
| Eastern Macedonia and Thrace | Χρόνος Κομοτηνής | Νέα της Θράκης, Παρατηρητής της Θράκης, Alexandroupoli Online | — |
| Ionian Islands | CorfuPress.com | Κέρκυρα Σήμερα, Ημέρα Ζακύνθου | Ενημέρωση Κέρκυρας (no feed) |
| North Aegean | StoNisi.gr (Λέσβος) | Lesvosnews.net, Πολίτης Χίου | — |
| South Aegean | Cyclades24 | — | Κοινή Γνώμη (feed broken/empty) |
| South Aegean (Dodecanese) | Δημοκρατική της Ρόδου | Η Ροδιακή | — |
| Central Greece | Lamia Report | evima.gr | — |

Attica has no dedicated local outlet in the registry, because national outlets cover it. Regional feeds are single feeds and are tagged `regional`. The job should derive the region from `provider.region`.

## Providers

`Feeds rec/ver/total` counts recommended / verified / recorded feeds. Feed-level details are in the JSON: URL, format, HTTP status, item count, newest item, images, descriptions, encoding, notes.

### Greece — national & specialist

| id | Name | Country / region | Type | Editions | Feeds rec/ver/total | Images (best feed) | Terms | Status |
|---|---|---|---|---|---|---|---|---|
| ertnews | ERTnews (ΕΡΤ) | GR | public-broadcaster | gr, gr-world | 9/10/10 | inline-html | unclear | enabled (phase 1) |
| amna | ΑΠΕ-ΜΠΕ | GR | agency | gr | 0/0/0 | — | restricted | off — terms restricted |
| kathimerini | Η Καθημερινή | GR | newspaper | gr | 1/1/1 | media:thumbnail+enclosure | unclear | enabled (phase 1) |
| ingr | in.gr | GR | digital | gr, gr-world | 8/9/9 | inline-html | unclear | enabled (phase 1) |
| news247 | NEWS 24/7 | GR | digital | gr | 0/0/0 | — | unclear | off — no feed |
| protothema | Πρώτο Θέμα | GR | newspaper | gr | 1/1/1 | media:thumbnail | unclear | enabled (phase 1) |
| efsyn | Εφημερίδα των Συντακτών | GR | newspaper | gr, gr-world | 8/8/8 | partial: inline-html (content:encoded only) 15/90 | unclear | enabled (phase 1) |
| tovima | Το Βήμα | GR | newspaper | gr, gr-world | 8/11/11 | inline-html | unclear | enabled (phase 1) |
| tanea | Τα Νέα | GR | newspaper | gr, gr-world | 8/8/8 | partial: inline-html (content:encoded only) 6/50 | unclear | enabled (phase 1) |
| cnngr | CNN Greece | GR | digital | gr, gr-world | 10/10/10 | inline-html | unclear | enabled (phase 1) |
| newsbeast | Newsbeast | GR | digital | gr, gr-world | 10/10/11 | media:thumbnail+enclosure | unclear | enabled (phase 1) |
| newsit | NewsIT | GR | digital | gr, gr-world | 9/9/9 | inline-html | unclear | enabled (phase 1) |
| lifo | LiFO | GR | digital | gr | 1/1/1 | media:content | unclear | enabled (phase 1) |
| iefimerida | iefimerida.gr | GR | digital | gr | 0/1/1 | inline-html | unclear | off — feed quality |
| naftemporiki | Η Ναυτεμπορική | GR | newspaper | gr, gr-world | 11/11/11 | none | unclear | enabled (phase 1) |
| capital | Capital.gr | GR | digital | gr | 1/1/1 | media:thumbnail+media:content | unclear | enabled (phase 1) |
| ot | Οικονομικός Ταχυδρόμος | GR | specialist | gr, gr-world | 6/7/7 | inline-html | unclear | enabled (phase 1) |
| skai | ΣΚΑΪ | GR | broadcaster | gr | 1/1/1 | media:thumbnail+media:content | unclear | enabled (phase 1) |
| mega | MEGA TV | GR | broadcaster | gr | 1/1/1 | none | unclear | eligible (phase 2) |
| ant1 | ANT1 / antenna.gr | GR | broadcaster | gr | 0/0/1 | none | unclear | off — feed broken/empty |
| open | OPEN TV | GR | broadcaster | gr | 1/1/1 | media:thumbnail | unclear | eligible (phase 2) |
| ethnos | Έθνος | GR | newspaper | gr | 1/1/1 | media:thumbnail | unclear | eligible (phase 2) |
| sport24 | SPORT24 | GR | specialist | gr | 0/0/0 | — | unclear | off — no feed |
| gazzetta | Gazzetta | GR | specialist | gr | 1/1/1 | media:content | unclear | enabled (phase 1) |
| sdna | SDNA | GR | specialist | gr | 0/0/1 | none | unclear | off — feed broken/empty |
| newsgr | News.gr | GR | digital | gr | 6/11/11 | none | restricted | off — terms restricted |
| athensvoice | Athens Voice | GR | digital | gr | 1/1/1 | media:thumbnail | unclear | eligible (phase 2) |
| monopoli | Monopoli.gr | GR | specialist | gr | 1/1/1 | inline-html | unclear | eligible (phase 2) |
| techblog | Techblog.gr | GR | specialist | gr | 1/1/1 | media:thumbnail+media:content+enclosure+inline-html | unclear | enabled (phase 1) |
| insomnia | Insomnia.gr | GR | specialist | gr | 0/3/4 | enclosure | unclear | off — feed quality |
| unboxholics | Unboxholics | GR | specialist | gr | 1/1/1 | enclosure | unclear | eligible (phase 2) |

### Greece — regional

| id | Name | Country / region | Type | Editions | Feeds rec/ver/total | Images (best feed) | Terms | Status |
|---|---|---|---|---|---|---|---|---|
| makthes | Μακεδονία (emakedonia.gr) | GR / Central Macedonia | regional | gr | 1/1/1 | media:thumbnail+inline-html | unclear | eligible (phase 2) |
| voria | Voria.gr | GR / Central Macedonia | regional | gr | 1/1/1 | enclosure | unclear | eligible (phase 2) |
| typosthes | Τύπος Θεσσαλονίκης | GR / Central Macedonia | regional | gr | 1/1/1 | media:content | unclear | enabled (phase 1) |
| thesstoday | Thesstoday | GR / Central Macedonia | regional | gr | 1/1/1 | partial: inline-html (content:encoded only) 9/20 | unclear | eligible (phase 2) |
| neakriti | Νέα Κρήτη | GR / Crete | regional | gr | 1/1/1 | media:content | unclear | eligible (phase 2) |
| cretalive | Cretalive | GR / Crete | regional | gr | 1/1/1 | media:thumbnail+media:content | unclear | enabled (phase 1) |
| haniotika | Χανιώτικα Νέα | GR / Crete | regional | gr | 1/1/1 | media:content | unclear | eligible (phase 2) |
| flashnews | Flashnews.gr | GR / Crete | regional | gr | 1/1/1 | media:thumbnail+inline-html (content:encoded only) | unclear | eligible (phase 2) |
| notospress | Notospress.gr | GR / Peloponnese | regional | gr | 1/1/1 | inline-html | unclear | enabled (phase 1) |
| arcadiaportal | ArcadiaPortal.gr | GR / Peloponnese | regional | gr | 0/1/1 | inline-html | unclear | off — feed quality |
| eleftheriaonline | Ελευθερία Καλαμάτας | GR / Peloponnese | regional | gr | 0/0/0 | — | unclear | off — no feed |
| epiruspost | EpirusPost | GR / Epirus | regional | gr | 1/1/1 | inline-html | unclear | enabled (phase 1) |
| thessalianews | ThessaliaNews | GR / Thessaly | regional | gr | 0/1/1 | partial: inline-html 4/20 | unclear | off — feed quality |
| onlarissa | OnLarissa.gr | GR / Thessaly | regional | gr | 1/1/1 | media:content+inline-html (content:encoded only) | unclear | eligible (phase 2) |
| larissanet | Larissanet.gr | GR / Thessaly | regional | gr | 1/1/1 | media:content+enclosure+inline-html (content:encoded only) | unclear | enabled (phase 1) |
| taxydromos | Ταχυδρόμος Μαγνησίας | GR / Thessaly | regional | gr | 0/0/0 | — | unclear | off — no feed |
| pelop | Pelop.gr (Πελοπόννησος) | GR / Western Greece | regional | gr | 1/1/1 | inline-html (content:encoded only) | unclear | enabled (phase 1) |
| tempo24 | tempo24.news | GR / Western Greece | regional | gr | 1/1/1 | media:thumbnail | unclear | eligible (phase 2) |
| agriniopress | AgrinioPress | GR / Western Greece | regional | gr | 1/1/1 | partial: inline-html (content:encoded only) 4/20 | unclear | eligible (phase 2) |
| kozan | Kozan.gr | GR / Western Macedonia | regional | gr | 1/1/1 | none | unclear | enabled (phase 1) |
| xronos | Χρόνος Κομοτηνής | GR / Eastern Macedonia and Thrace | regional | gr | 1/1/1 | media:content | unclear | enabled (phase 1) |
| thrakinea | Νέα της Θράκης | GR / Eastern Macedonia and Thrace | regional | gr | 1/1/1 | inline-html (content:encoded only) | unclear | eligible (phase 2) |
| paratiritis | Παρατηρητής της Θράκης | GR / Eastern Macedonia and Thrace | regional | gr | 1/1/1 | inline-html (content:encoded only) | unclear | eligible (phase 2) |
| alexpolisonline | Alexandroupoli Online | GR / Eastern Macedonia and Thrace | regional | gr | 1/1/1 | media:thumbnail+inline-html | unclear | eligible (phase 2) |
| corfupress | CorfuPress.com | GR / Ionian Islands | regional | gr | 1/1/1 | inline-html | unclear | enabled (phase 1) |
| kerkyrasimera | Κέρκυρα Σήμερα | GR / Ionian Islands | regional | gr | 1/1/1 | none | unclear | eligible (phase 2) |
| imerazante | Ημέρα Ζακύνθου | GR / Ionian Islands | regional | gr | 1/1/1 | media:content | unclear | eligible (phase 2) |
| enimerosi | Ενημέρωση Κέρκυρας | GR / Ionian Islands | regional | gr | 0/0/0 | — | unclear | off — no feed |
| stonisi | StoNisi.gr (Λέσβος) | GR / North Aegean | regional | gr | 1/1/1 | none | unclear | enabled (phase 1) |
| lesvosnews | Lesvosnews.net | GR / North Aegean | regional | gr | 1/1/1 | enclosure | unclear | eligible (phase 2) |
| politischios | Πολίτης Χίου | GR / North Aegean | regional | gr | 1/1/1 | media:content | unclear | eligible (phase 2) |
| cyclades24 | Cyclades24 | GR / South Aegean | regional | gr | 1/1/1 | inline-html | unclear | enabled (phase 1) |
| koinignomi | Κοινή Γνώμη | GR / South Aegean | regional | gr | 0/0/1 | none | unclear | off — feed broken/empty |
| dimokratiki | Δημοκρατική της Ρόδου | GR / South Aegean (Dodecanese) | regional | gr | 1/1/1 | media:content+enclosure | unclear | enabled (phase 1) |
| rodiaki | Η Ροδιακή | GR / South Aegean (Dodecanese) | regional | gr | 1/1/1 | inline-html | unclear | eligible (phase 2) |
| lamiareport | Lamia Report | GR / Central Greece | regional | gr | 1/1/1 | inline-html | unclear | enabled (phase 1) |
| evima | evima.gr | GR / Central Greece | regional | gr | 1/1/1 | enclosure | unclear | eligible (phase 2) |
| patris | Πατρίς | GR / Crete | regional | gr | 0/0/0 | — | unclear | off — no feed |

### Greece — English-language

| id | Name | Country / region | Type | Editions | Feeds rec/ver/total | Images (best feed) | Terms | Status |
|---|---|---|---|---|---|---|---|---|
| ekathimerini | eKathimerini | GR | newspaper | gr-en, world-en | 1/1/1 | media:thumbnail | unclear | enabled (phase 1) |
| tovimacom | To Vima (English) | GR | newspaper | gr-en | 1/1/1 | inline-html | unclear | enabled (phase 1) |
| greekreporter | Greek Reporter | GR | digital | gr-en | 1/1/1 | media:content+enclosure | unclear | eligible (phase 2) |

### Greek-language international

| id | Name | Country / region | Type | Editions | Feeds rec/ver/total | Images (best feed) | Terms | Status |
|---|---|---|---|---|---|---|---|---|
| dwgreek | Deutsche Welle (Ελληνικά) | DE | public-broadcaster | gr-world | 1/1/1 | none | unclear | enabled (phase 1) |
| euronewsgr | Euronews Ελληνικά | FR | broadcaster | gr-world | 1/1/1 | none | unclear | enabled (phase 1) |

### Cyprus

| id | Name | Country / region | Type | Editions | Feeds rec/ver/total | Images (best feed) | Terms | Status |
|---|---|---|---|---|---|---|---|---|
| philenews | Φιλελεύθερος | CY | newspaper | cy | 1/1/1 | enclosure | unclear | enabled (phase 1) |
| incyprus | In-Cyprus (Philenews English) | CY | newspaper | cy, world-en | 1/1/1 | enclosure | unclear | enabled (phase 1) |
| cyprusmail | Cyprus Mail | CY | newspaper | cy, world-en | 1/1/1 | media:thumbnail+enclosure | unclear | enabled (phase 1) |
| sigmalive | SigmaLive | CY | broadcaster | cy | 0/1/1 | enclosure | unclear | off — feed quality |
| politis | Πολίτης | CY | newspaper | cy | 0/1/1 | enclosure | unclear | off — feed quality |
| rik | ΡΙΚ Ειδήσεις | CY | public-broadcaster | cy | 0/0/0 | — | unclear | off — no feed |
| reporter | Reporter | CY | digital | cy | 0/0/1 | none | unclear | off — feed broken/empty |
| kathimerinicy | Η Καθημερινή Κύπρου | CY | newspaper | cy | 0/0/0 | — | unclear | off — no feed |
| cnacy | ΚΥΠΕ | CY | agency | cy | 0/0/0 | — | restricted | off — terms restricted |

### International & national English

| id | Name | Country / region | Type | Editions | Feeds rec/ver/total | Images (best feed) | Terms | Status |
|---|---|---|---|---|---|---|---|---|
| bbc | BBC News | GB | public-broadcaster | world-en, gb | 10/10/10 | media:thumbnail | unclear | enabled (phase 1) |
| reuters | Reuters | GB | agency | world-en | 0/0/0 | — | restricted | off — terms restricted |
| ap | Associated Press | US | agency | world-en, us | 0/0/0 | — | restricted | off — terms restricted |
| guardian | The Guardian | GB | newspaper | world-en, gb, us, au | 13/13/13 | media:content | restricted | off — terms restricted |
| npr | NPR | US | public-broadcaster | world-en, us | 8/8/8 | inline-html (content:encoded only) | unclear | enabled (phase 1) |
| cbs | CBS News | US | broadcaster | us, world-en | 8/9/9 | non-standard `<image>` | unclear | enabled (phase 1) |
| abcus | ABC News (US) | US | broadcaster | us, world-en | 9/9/9 | media:thumbnail | unclear | enabled (phase 1) |
| sky | Sky News | GB | broadcaster | gb, world-en | 8/8/8 | media:thumbnail+media:content+enclosure | unclear | enabled (phase 1) |
| france24 | France 24 | FR | public-broadcaster | world-en | 11/11/11 | media:thumbnail+enclosure | unclear | enabled (phase 1) |
| dw | Deutsche Welle | DE | public-broadcaster | world-en | 6/6/6 | none | unclear | enabled (phase 1) |
| euronews | Euronews | FR | broadcaster | world-en | 1/1/1 | none | unclear | enabled (phase 1) |
| politico | POLITICO Europe | BE | digital | world-en | 1/1/1 | partial: inline-html (content:encoded only) 2/10 | unclear | enabled (phase 1) |
| aljazeera | Al Jazeera English | QA | broadcaster | world-en | 1/1/1 | none | unclear | enabled (phase 1) |
| cna | CNA (Channel NewsAsia) | SG | broadcaster | sg, world-en | 6/6/7 | media:thumbnail | unclear | eligible (phase 2) |
| nhk | NHK World-Japan | JP | public-broadcaster | world-en | 0/0/0 | — | unclear | off — no feed |
| japantimes | The Japan Times | JP | newspaper | jp, world-en | 1/1/1 | media:thumbnail+media:content | unclear | enabled (phase 1) |
| abcau | ABC News (Australia) | AU | public-broadcaster | au, world-en | 2/2/2 | media:thumbnail+media:content | unclear | enabled (phase 1) |
| cbc | CBC News | CA | public-broadcaster | ca, world-en | 9/9/9 | inline-html | unclear | enabled (phase 1) |
| verge | The Verge | US | specialist | world-en, us | 1/1/1 | inline-html (content:encoded only) | unclear | enabled (phase 1) |
| ars | Ars Technica | US | specialist | world-en, us | 2/2/2 | media:thumbnail+media:content | unclear | enabled (phase 1) |
| techcrunch | TechCrunch | US | specialist | world-en, us | 1/1/1 | none | unclear | enabled (phase 1) |
| sciencedaily | ScienceDaily | US | specialist | world-en | 5/5/5 | none | permitted | enabled (phase 1) |
| physorg | Phys.org | GB | specialist | world-en | 2/2/2 | media:thumbnail | unclear | enabled (phase 1) |
| nasa | NASA | US | specialist | world-en, us | 2/2/2 | inline-html (content:encoded only) | permitted | enabled (phase 1) |
| rte | RTÉ News | IE | public-broadcaster | ie, world-en | 1/1/1 | media:content | unclear | enabled (phase 1) |
| thehindu | The Hindu | IN | newspaper | in, world-en | 7/7/7 | media:content | unclear | enabled (phase 1) |
| hindustantimes | Hindustan Times | IN | newspaper | in | 3/3/3 | media:content | unclear | enabled (phase 1) |
| indianexpress | The Indian Express | IN | newspaper | in | 0/1/1 | media:thumbnail+media:content | unclear | off — feed quality |
| dawn | Dawn | PK | newspaper | pk, world-en | 0/1/1 | media:thumbnail+media:content | unclear | off — feed quality |
| kathmandupost | The Kathmandu Post | NP | newspaper | np | 0/1/1 | none | unclear | off — feed quality |
| premiumtimes | Premium Times | NG | newspaper | ng, world-en | 1/1/1 | inline-html | unclear | eligible (phase 2) |
| mercopress | MercoPress | UY | agency | world-en | 1/1/1 | enclosure+inline-html | unclear | eligible (phase 2) |
| batimes | Buenos Aires Times | AR | newspaper | ar, world-en | 1/1/1 | media:content+enclosure+inline-html | unclear | eligible (phase 2) |
| ticotimes | The Tico Times | CR | newspaper | cr | 1/1/1 | media:content+enclosure | unclear | eligible (phase 2) |
| riotimes | The Rio Times | BR | digital | br | 1/1/1 | none | unclear | eligible (phase 2) |
| rnz | RNZ | NZ | public-broadcaster | nz, world-en | 1/1/1 | none | unclear | enabled (phase 1) |
| conversation | The Conversation | AU | specialist | world-en | 1/1/1 | inline-html (content:encoded only) | unclear | eligible (phase 2) |
| independent | The Independent | GB | newspaper | gb, world-en | 1/1/1 | media:content | unclear | enabled (phase 1) |
| globalnews | Global News | CA | broadcaster | ca | 1/1/1 | media:thumbnail+media:content+enclosure | unclear | enabled (phase 1) |
| nytimes | The New York Times | US | newspaper | us, world-en | 1/1/1 | media:content | unclear | enabled (phase 1) |
| scmp | South China Morning Post | HK | newspaper | hk, world-en | 1/1/1 | media:content+enclosure | unclear | eligible (phase 2) |
| straitstimes | The Straits Times | SG | newspaper | sg, world-en | 3/3/3 | none | unclear | enabled (phase 1) |
| espn | ESPN | US | specialist | us | 1/1/1 | none | unclear | eligible (phase 2) |

### France, Italy and Spain

National editions `fr`, `it` and `es` (checked 2026-12-10). Each feed URL is on the publisher's own domain: linked from its home page, listed on its RSS page, or (where that page is built by script or refuses automated fetches) a conventional path confirmed by fetching. Story grouping and topic matching know French, Italian and Spanish function words and section names; dates such as "10/12/2026" are ignored when grouping, so same-day programme listings do not merge.

| id | Name | Country / region | Type | Editions | Feeds rec/ver/total | Images (best feed) | Terms | Status |
|---|---|---|---|---|---|---|---|---|
| francetvinfo | franceinfo | FR | public-broadcaster | fr | 1/1/1 | enclosure | unclear | enabled (phase 1) |
| france24fr | France 24 | FR | public-broadcaster | fr | 1/1/1 | media:thumbnail+enclosure | unclear | enabled (phase 1) |
| rfifr | RFI | FR | public-broadcaster | fr | 1/1/1 | media:thumbnail+enclosure | unclear | enabled (phase 1) |
| lemonde | Le Monde | FR | newspaper | fr | 1/1/1 | media:content | unclear | enabled (phase 1) |
| lefigaro | Le Figaro | FR | newspaper | fr | 1/1/1 | media:content | unclear | enabled (phase 1) |
| liberation | Libération | FR | newspaper | fr | 1/1/1 | none | unclear | enabled (phase 1) |
| 20minutesfr | 20 Minutes | FR | newspaper | fr | 1/1/1 | enclosure | unclear | enabled (phase 1) |
| huffpostfr | HuffPost France | FR | digital | fr | 1/1/1 | media:content | unclear | enabled (phase 1) |
| ouestfrance | Ouest-France | FR | regional | fr | 1/1/1 | enclosure | unclear | enabled (phase 1) |
| ladepeche | La Dépêche du Midi | FR | regional | fr | 1/1/1 | enclosure | unclear | enabled (phase 1) |
| rainews | Rainews | IT | public-broadcaster | it | 1/1/1 | media:content | unclear | enabled (phase 1) |
| ilsole24ore | Il Sole 24 Ore | IT | newspaper | it | 1/1/1 | enclosure | unclear | enabled (phase 1) |
| repubblica | la Repubblica | IT | newspaper | it | 1/1/1 | none | unclear | enabled (phase 1) |
| lastampa | La Stampa | IT | newspaper | it | 1/1/1 | enclosure | unclear | enabled (phase 1) |
| ilfatto | Il Fatto Quotidiano | IT | newspaper | it | 1/1/1 | none | unclear | enabled (phase 1) |
| internazionale | Internazionale | IT | digital | it | 1/1/1 | none | unclear | enabled (phase 1) |
| agi | AGI | IT | agency | it | 0/3/3 | media:content+enclosure | unclear | off — feed quality |
| ansa | ANSA | IT | agency | it | 1/1/1 | none | restricted | off — terms restricted |
| corriere | Corriere della Sera | IT | newspaper | it | 0/0/1 | none | unclear | off — feed stale |
| elpais | EL PAÍS | ES | newspaper | es | 1/1/1 | media:content | unclear | enabled (phase 1) |
| elmundo | El Mundo | ES | newspaper | es | 1/1/1 | media:content+media:thumbnail | unclear | enabled (phase 1) |
| 20minutoses | 20minutos | ES | newspaper | es | 1/1/1 | media:content+enclosure | unclear | enabled (phase 1) |
| lavanguardia | La Vanguardia | ES | newspaper | es | 1/1/1 | media:content+enclosure | unclear | enabled (phase 1) |
| europapress | Europa Press | ES | agency | es | 1/1/1 | enclosure | unclear | enabled (phase 1) |
| eldiario | elDiario.es | ES | digital | es | 0/1/1 | media:content+media:thumbnail+enclosure | unclear | off — feed quality |
| abces | ABC | ES | newspaper | es | 0/1/1 | media:content | unclear | off — feed quality |
| rtve | RTVE Noticias | ES | public-broadcaster | es | 0/0/1 | none | unclear | off — feed stale |

Euronews has French, Italian and Spanish feeds (`fr.euronews.com/rss` etc., verified, no images); they are pan-European rather than national and are left for language-specific world editions once those interfaces ship.

## Publishers not eligible (no feed, broken feed, poor feed quality, or restricted terms)

- **ANSA** (`ansa`) — terms restricted. Its RSS page allows the feeds only for non-commercial use by individuals and non-profit organisations; any other use needs ANSA's written authorisation.
- **AGI** (`agi`), **elDiario.es** (`eldiario`), **ABC** (`abces`) — feed quality. Descriptions carry the full article (median 2,400–6,400 chars); held back like other full-text feeds.
- **Corriere della Sera** (`corriere`) — feed stale. The homepage feed answers but its newest item is from May 2024.
- **RTVE Noticias** (`rtve`) — feed stale. The feed answers but its newest item is from June 2022; no current feed found.
- **Il Post** — no feed. `/feed/` returns 403 to an identified bot User-Agent.
- **Sky TG24** — feed quality. Its feed has no item dates.
- **Adnkronos**, **El Confidencial**, **L'Express** — feed rejected. Their feeds declare a DOCTYPE, which the parser refuses (XML entity safety).
- **ΑΠΕ-ΜΠΕ** (`amna`) — terms restricted. News agency whose wire is sold to subscribers. Site is a JavaScript single-page app (3 KB HTML shell); no `<link rel=alternate>` feed, /rss, /feed, /rss.xml return the same SPA shell. No public RSS found.
- **NEWS 24/7** (`news247`) — no feed. No `<link rel=alternate>` on homepage. /feed/ and /rss return HTTP 403 to an identified bot User-Agent (WAF). Not usable without publisher allow-listing.
- **iefimerida.gr** (`iefimerida`) — feed quality. Description contains the FULL article HTML (median ~4,000 chars). Must strip to first ~300 chars or keep disabled.
- **ANT1 / antenna.gr** (`ant1`) — feed broken/empty. ant1news.gr redirects to antenna.gr/news. https://www.antenna.gr/rss.xml exists (UTF-16LE with BOM, self-link https://www.ant1news.gr/rss) but its channel has ZERO items; ant1news.gr/rss returns 500. No working feed.
- **SPORT24** (`sport24`) — no feed. No `<link rel=alternate>`. /feed/ and /rss return 403 to an identified bot UA; /rss.xml 404. Not usable.
- **SDNA** (`sdna`) — feed broken/empty. Site behind Cloudflare challenge. /rss.xml returns a feed whose only item is ~5.7 years old (abandoned). No working feed.
- **News.gr** (`newsgr`) — terms restricted. RSS page states feeds are provided free "only for strictly personal use" (μόνο για αυστηρά προσωπική χρήση) and may be discontinued at any time.
- **Insomnia.gr** (`insomnia`) — feed quality. Invision Community forum feeds behind Cloudflare. Descriptions are the FULL post (median 12–15 KB) and feeds are slow (newest 2–60 days old).
- **ArcadiaPortal.gr** (`arcadiaportal`) — feed quality. Items carry NO pubDate — the job must use first-seen time.
- **Ελευθερία Καλαμάτας** (`eleftheriaonline`) — no feed. Not checked: TLS handshake failed from the check host (schannel SEC_E_UNSUPPORTED_FUNCTION). Re-test from a Linux runner.
- **ThessaliaNews** (`thessalianews`) — feed quality. Descriptions contain the full article (median ~2,200 chars).
- **Ταχυδρόμος Μαγνησίας** (`taxydromos`) — no feed. No feed found: no alternate link; /feed/ and /rss redirect to the homepage.
- **Ενημέρωση Κέρκυρας** (`enimerosi`) — no feed. No alternate link; /rss/ returns 403 to the bot UA. No working feed.
- **Κοινή Γνώμη** (`koinignomi`) — feed broken/empty. /rss.xml returns a valid but EMPTY channel. No working feed.
- **Πατρίς** (`patris`) — no feed. No alternate link; /feed/ and /rss return 403 to the bot UA. Not usable.
- **SigmaLive** (`sigmalive`) — feed quality. Description contains the full article (median ~1,850 chars); declares en-gb although Greek.
- **Πολίτης** (`politis`) — feed quality. /feed/ returns only 1 item. Not useful.
- **ΡΙΚ Ειδήσεις** (`rik`) — no feed. No alternate link on rik.cy or news.rik.cy; /feed/ and /rss 404. No public feed found.
- **Reporter** (`reporter`) — feed broken/empty. /feed returns an empty channel (title "null").
- **Η Καθημερινή Κύπρου** (`kathimerinicy`) — no feed. No alternate link; /gr/rss redirects to a not-found page. No feed found.
- **ΚΥΠΕ** (`cnacy`) — terms restricted. Subscription news agency. JS app; /feed, /rss, /rss.xml return the app shell. No public feed.
- **Reuters** (`reuters`) — terms restricted. No open RSS. reuters.com returns HTTP 401 (bot protection) to the homepage and to /tools/rss; robots.txt only lists news/sitemap XML (not syndication feeds). Reuters content is licensed commercially (Reuters Connect). Do not scrape sitemaps.
- **Associated Press** (`ap`) — terms restricted. No open RSS. apnews.com returns 403 (Cloudflare) to the bot UA; robots.txt lists only sitemaps (ap-sitemap.xml, news-sitemap-content.xml, …). AP content is licensed commercially (AP Newsroom/API). Do not scrape sitemaps.
- **The Guardian** (`guardian`) — terms restricted. Feeds page: "You can use these feeds ... for personal, non-commercial purposes in accordance with our terms of service." An aggregator serving many users is outside that; the Guardian Open Platform (content API with key) is the licensed route.
- **NHK World-Japan** (`nhk`) — no feed. Site is a 2 KB JS bootstrap; no alternate feed link found on /nhkworld/ or /nhkworld/en/news/. No feed recorded.
- **The Indian Express** (`indianexpress`) — feed quality. Feeds listed at https://indianexpress.com/rss/. Business feed items have no description.
- **Dawn** (`dawn`) — feed quality. Description contains full article text.
- **The Kathmandu Post** (`kathmandupost`) — feed quality. Items have no pubDate and no images.

## Image availability

By the best feed of each eligible provider:

- **inline HTML only** (23): ertnews, ingr, tovima, cnngr, newsit, ot, monopoli, tovimacom, notospress, epiruspost, pelop, thrakinea, paratiritis, corfupress, cyclades24, rodiaki, lamiareport, npr, cbc, verge, nasa, premiumtimes, conversation
- **structured (media:*/enclosure)** (53): kathimerini, protothema, newsbeast, lifo, capital, skai, open, ethnos, gazzetta, athensvoice, techblog, unboxholics, makthes, voria, typosthes, ekathimerini, greekreporter, neakriti, cretalive, haniotika, flashnews, onlarissa, larissanet, tempo24, xronos, alexpolisonline, imerazante, lesvosnews, politischios, dimokratiki, evima, philenews, incyprus, cyprusmail, bbc, abcus, sky, france24, cna, japantimes, abcau, ars, physorg, rte, thehindu, hindustantimes, mercopress, batimes, ticotimes, independent, globalnews, nytimes, scmp
- **partial** (5): efsyn, tanea, thesstoday, agriniopress, politico
- **none** (16): naftemporiki, mega, dwgreek, euronewsgr, kozan, kerkyrasimera, stonisi, dw, euronews, aljazeera, techcrunch, sciencedaily, riotimes, rnz, straitstimes, espn
- **non-standard `<image>`** (1): cbs

Notes:
- **Structured images.** `media:thumbnail`, `media:content` and `enclosure` are safe to use as supplied.
  - CBS supplies only a 60×60 thumbnail, in a non-standard `<image>` element.
  - Newsbeast and Kathimerini give both a `media:thumbnail` and an `enclosure`.
- **Inline HTML.** The ERTnews, in.gr, Το Βήμα, CNN Greece, NewsIT, ot.gr and CBC feeds carry the image only as an `<img>` in the description HTML. It is in the feed, so taking the first `<img src>` is reasonable. Strip all other HTML.
- **Body-only images.** NPR, The Verge, NASA and Pelop have the image only inside the full-text body. Treat these as no-image, or take the first `<img>` and never show the body.
- **No images.** Ναυτεμπορική, DW, Euronews, Al Jazeera, TechCrunch, ScienceDaily, RNZ, Straits Times, DW Greek and Euronews Greek supply none. Fall back to a publisher logo or a typographic card. `logo` is `null` in the registry, so logos still need sourcing.
- **Hotlinking.** Show images from the publisher URL rather than re-hosting them.

## Handling notes for the fetch job

- **Ignore `content:encoded`.** It carries the full article in ERTnews, ΕφΣυν, Τα Νέα, NewsIT, MEGA, Philenews, Cyprus Mail, POLITICO, Ars, NASA, The Conversation, and several regional WordPress sites.
- **Truncate long descriptions.** Iefimerida (about 4,000 chars), Insomnia (12–15 KB), SigmaLive, ThessaliaNews and Dawn put the **full article in `<description>`**, so they are not recommended. Newsbeast descriptions are long excerpts of about 1,000 chars. Strip HTML and truncate everything to about 300 chars.
- **Parse dates defensively.**
  - Skai and The Hindu wrap `pubDate` in CDATA.
  - Newsbeast uses ISO-8601 instead of RFC-822.
  - ArcadiaPortal and Kathmandu Post have no dates, so use first-seen time.
- **Don't trust `<language>`.** Voria declares `en` (it's Greek), eKathimerini and Cyprus Mail declare `el` (they're English), and SigmaLive declares `en-gb` (it's Greek). Use `provider.language` instead.
- **Encoding.** All verified feeds are UTF-8. ANT1's `rss.xml` is UTF-16LE with a BOM, and it is empty. Let the XML parser handle the BOM and declared encoding. No windows-1253 feeds were found.
- **Dedupe.** Section feeds overlap their site's main feed. ERTnews `/feed/` and `/news/eidiseis/feed/` are almost identical, and NASA `/feed/` equals `/news-release/feed/`. Dedupe by canonical link or GUID within a provider, then cluster across providers.
- **Partner content.** ot.gr includes `Partners` items, so filter by `<category>`.
- **Load.** Phase 1 is 220 feeds. At the listed `refreshMinutes` that is about 17,700 requests a day. Use conditional GET (ETag/If-Modified-Since). Spread requests over each run. Keep the identified User-Agent with a contact URL. Back off on 403, 429 and 5xx.
- **Fragile hosts.** Several hosts sit behind Cloudflare but currently serve the feed to our UA: OPEN, Unboxholics, Insomnia, TyposThes, Νέα Κρήτη, Χρόνος, CorfuPress, Ροδιακή, Greek Reporter, Rio Times, SCMP and Japan Times. These can start failing without notice. The job should record per-feed health and auto-disable after repeated failures.
- **Redirects.** Some feeds redirect: Guardian sections to `/uk/…`, France 24 business/earth/health, ABC US `feeds.abcnews.com` to `abcnews.com`, Cretalive `/feed/` to `/feed/rss.xml`. The registry stores the final URL where the old one only redirects. `listedAs` keeps the publisher-listed URL.

## Risks

1. **Licensing.** 96 of 98 eligible providers have unclear terms (only ScienceDaily and NASA are explicitly permitted). A public, monetised app should get written permission at least from the phase-1 Greek publishers, which are the core of the product.
2. **Bot blocking.** NEWS 24/7, SPORT24, Πατρίς, Ενημέρωση and parts of Kathimerini/eKathimerini (the index pages) return 403 to an honest bot UA. More sites may follow. Do not work around blocks by spoofing a browser UA. Ask the publisher to allow-list the job instead.
3. **Feed rot.** Abandoned or empty feeds exist: SDNA (5 years stale), ANT1 (empty), Κοινή Γνώμη (empty), Reporter (empty), Newsbeast politics (15 months stale), Politis (1 item). The job needs freshness alarms.
4. **Low-volume feeds.** Several section feeds carry 1–4 items (in.gr health, Το Βήμα science/green/health, ot.gr energy). The ERTnews world feed was inconsistent: 30 items on one fetch, 4 on the next. These are marked not recommended.
5. **GitHub Actions scheduling.** Cron runs can be delayed or skipped under load. Treat `refreshMinutes` as a target, not a guarantee.
6. **Single-snapshot evidence.** Freshness and item counts are from one evening. Re-verify in CI on a schedule and fail softly.

## Recommended initial enabled set (phase 1)

These are the providers with `enabled: true` in the registry. All are verified, fresh, summary-only, and have terms that are not restricted.

- **gr (national):**
  - General news: ERTnews (all sections incl. regional stations), Η Καθημερινή, in.gr, Πρώτο Θέμα, ΕφΣυν, Το Βήμα, Τα Νέα, CNN Greece, Newsbeast, NewsIT, LiFO, ΣΚΑΪ.
  - Business: Ναυτεμπορική, Capital.gr, ot.gr.
  - Sports: Gazzetta.
  - Technology: Techblog.
- **gr (regional, one or two per region):** Cretalive (Crete), Notospress (Peloponnese), EpirusPost (Epirus), Larissanet (Thessaly), Pelop.gr (Western Greece), TyposThes (Central Macedonia), Kozan.gr (Western Macedonia), Χρόνος (EMTh), CorfuPress (Ionian), StoNisi (North Aegean), Cyclades24 (South Aegean), Δημοκρατική της Ρόδου (Dodecanese), Lamia Report (Central Greece).
- **gr-world:** DW Ελληνικά, Euronews Ελληνικά, plus the `world` feeds of the Greek publishers above.
- **gr-en:** eKathimerini, tovima.com.
- **cy:** Φιλελεύθερος, in-cyprus (Philenews English), Cyprus Mail.
- **world-en:**
  - General news: BBC News, NPR, France 24, DW, Euronews, Al Jazeera English, POLITICO Europe.
  - Science and technology: ScienceDaily, NASA, Phys.org, Ars Technica, The Verge, TechCrunch.
- **National English editions:**
  - us: CBS News, ABC News, The New York Times (+ NPR)
  - gb: Sky News, The Independent (+ BBC)
  - au: ABC Australia
  - ca: CBC, Global News
  - in: The Hindu, Hindustan Times
  - ie: RTÉ
  - sg: The Straits Times
  - jp: The Japan Times
  - nz: RNZ

**Phase 2**, eligible but held back:
- More Greek regional outlets: Νέα Κρήτη, Χανιώτικα Νέα, Flashnews, OnLarissa, tempo24, AgrinioPress, Νέα της Θράκης, Παρατηρητής, Alexandroupoli Online, Κέρκυρα Σήμερα, Ημέρα Ζακύνθου, Lesvosnews, Πολίτης Χίου, Ροδιακή, evima, Voria, Thesstoday, Μακεδονία.
- Greek entertainment and TV: MEGA, OPEN, Έθνος, Athens Voice, Monopoli, Unboxholics.
- Other outlets: Greek Reporter, CNA (pending its RSS conditions), SCMP, The Conversation, Premium Times, MercoPress, Buenos Aires Times, Tico Times, Rio Times, ESPN.

**Not enabled:**
- Terms restricted: The Guardian (use the Open Platform API if wanted), News.gr, Reuters, AP, ΑΠΕ-ΜΠΕ, ΚΥΠΕ.
- Full-text or undated feeds: iefimerida, Insomnia, SigmaLive, ThessaliaNews, ArcadiaPortal, Dawn, Kathmandu Post, Indian Express business. Iefimerida could join once the job reliably truncates descriptions and the publisher agrees.
- Blocked, broken or without a feed: NEWS 24/7, SPORT24, SDNA, ANT1, Πατρίς, Ενημέρωση, Ταχυδρόμος, Ελευθερία Καλαμάτας (re-test), Κοινή Γνώμη, RIK, Reporter, Kathimerini Cyprus, Politis, NHK World.
