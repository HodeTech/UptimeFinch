# Public status and update polling · 1.0 · Proposed local contract

**22 December 2026 UTC · Integrations.** [Local package evidence](../evidence/phase02-monitoring.md) · [ADR-16](../decisions/16-monitoring-and-reader.md) · [Independent Node 22 example](../../src/release/reader-data/api-client.ts). R14 requires a named consumer to accept replacement, withdrawal and caching behavior before external use.

Use HTTPS on one verified public page host. Send no credentials, cookies or private fields. Keep the application usable while polling is unavailable. Match the exact origin and locale on every request. Refuse redirects. Never use these responses to select a paid route.

## Current state

`GET /v1/status?lang=tr` implements [status v1](contracts.md#public-read) on all offers. The default is `en`. Only `en` and `tr` are supported. Both must be enabled and fully renderable or the reader returns 503. The portal checks compatibility. A valid longer HTML publication can make status unavailable. The reader never truncates impact to fit 50 components, 20 current notices or 1,000 characters per notice.

- The page alias and service keys identify the public scope. Service labels use the approved catalog. Revision identifies the projected generation. Time alone can change the result within that generation.
- Manual services have unknown observed state and do not enter the measured rollup. The simple publisher maps incident to `investigating`, maintenance to `active` and resolution to `resolved`. [Reviewed reports](states.md) carry the actual current stage and one stable key per report. A service can have multiple active reports and an upcoming schedule at once. A time window never closes an incident. General announcements and closed reviewed reports remain available through history and the feed.
- The detail URL returned by the feed opens the latest approved summary and a timeline. Older versions use `part` on that HTML link. Follow the provided links. A labeled original in older history does not grant a new language to the feed. Withdrawal invalidates dependent versions and links.
- Revalidate before reuse with `If-None-Match`. The validator includes host, binding, page, publication version, archive epoch and the effective localized body. Weak tags, a list of tags and `*` use GET comparison. Only fresh notice-free matches with remaining cache life qualify for 304. The private cache ceiling is 30 seconds or the shorter validity. Stale replies and replies with manual states use `no-store`.
- Respect `expires` even when `stale` is false. The page expires at the earlier of generation + 180 seconds and watermark + 240 seconds, subject to host validity. HTML and JSON use the same millisecond evidence deadline. JSON rounds the advertised expiry down to whole seconds. In the last fraction of a second do not reuse the response. Individual evidence expires at 240 seconds. Earlier grant, source, dependency and reported impact deadlines also apply. Reported impact expires independently of observations. Stale or absent measurement watermarks yield unknown observed states. Valid manual text can remain visible.

[Approved service-day percentages](../runbooks/service-monitoring.md#public-percentages-and-removal) are an HTML presentation only. Neither JSON interface exposes a target address, certificate, latency sample, percentage or request count. A client must not infer uptime from a current state.

## Replacement and changes

`GET /v1/updates?lang=tr` is available on Team and Scale. Use an enabled `en` (default), `tr`, `fr`, `de` or `es`. Responses use `no-store`. Request `limit` as a decimal integer from 1 to 50, default 20. Use each parameter at most once. Combining `after` and `snapshot` or adding other parameters returns 400. An invalid limit returns 422.

Each success includes string `version`, string `locale` and nonnegative integer `through`. Sequence numbers and revisions are safe integers. Cursor strings below are symbolic. Copy the returned opaque values unchanged.

1. Start without a cursor. Save the high-water mark, replacement path and matching `next` together. Hide partial results.

```json
{"version":"1.0","locale":"tr","through":40,"snapshot":"/v1/updates?lang=tr&limit=20&snapshot=SNAPSHOT","next":"NEXT40"}
```

2. Follow the same-origin `snapshot` path until `more` is false. Intermediate responses also include the next `snapshot` path. Pages list the latest approved revisions in descending original publication order, then descending report ID. An empty archive returns an empty `reports` array. The final page may include `"catchUp":true` if additions changed the set while paging. Hold the replacement privately and drain changes from the initial `next` until `more` is false before displaying it. Otherwise replace the old collection as a unit and resume from the initial `next`.

```json
{"version":"1.0","locale":"tr","through":40,"reports":[{"report":"r00000000000000000000000000000001","revision":1,"event":"e00000000000000000000000000000001","published":"2026-12-01T10:03:00Z","href":"/history?lang=tr&report=r00000000000000000000000000000001"}],"more":false}
```

3. Read `/v1/updates?lang=tr&after=NEXT40`. Process `events` in ascending sequence order. Store the changes, `through` and `next` atomically. Advance even on an empty page. Drain pages while `more` is true. Present only a complete result.

```json
{"version":"1.0","locale":"tr","through":40,"events":[],"next":"NEXT40","more":false}
```

A `publish` or `correct` event contains the same reference fields plus positive integer `sequence` and string `action`. Report IDs start with `r`, event IDs with `e`, each followed by 32 lowercase hexadecimal digits. A correction or approved translation preserves the report ID, original UTC publication second and relative history link. It advances the positive revision and replaces the event ID. Upsert by report even if the original was missed. Fetch the current approved text at the link when needed.

```json
{"version":"1.0","locale":"tr","through":41,"events":[{"sequence":41,"action":"correct","report":"r00000000000000000000000000000001","revision":2,"event":"e00000000000000000000000000000002","published":"2026-12-01T10:03:00Z","href":"/history?lang=tr&report=r00000000000000000000000000000001"}],"next":"NEXT41","more":false}
```

On count eviction the same identifier-only `remove` action clears the local entry. This changes membership, leaving the editorial record intact. A later return has a higher revision and a new event ID. An open incident outside the window can still be read from the current page and its detail link. After withdrawal, a client resuming at 40 or 41 receives only the removal. Delete all local copies and cached detail for that report. Gaps are expected because superseded revisions disappear.

```json
{"version":"1.0","locale":"tr","through":42,"events":[{"sequence":42,"action":"remove","report":"r00000000000000000000000000000001","revision":3}],"next":"NEXT42","more":false}
```

## Expiry and retry

Cursors bind the host, page, binding, locale, archive policy and sequence. A replacement pins its initial high-water mark. Simple additions and capacity evictions preserve the order of surviving rows. Intermediate delta cursors retain the earlier expiry while removals are pending. Replay covers at most 1,024 sequence positions. Measured history spans up to 90 UTC days on every offer. The public editorial archive holds the newest 512 reports within 90 UTC days by default. Team and Scale can extend the editorial window to 365 days with one approved retention revision for that exact page and binding. Only isolated rehearsals accept this policy in the current package. Unresolved current impact stays visible separately. Age expiry, falling behind replay, a correction or withdrawal during replacement, rebinding, a locale change or a new retention revision can invalidate a cursor. Count eviction alone preserves the epoch. A 410 requires immediate eviction of the checkpoint and all local results. Restart without a cursor.

```json
{"error":"expired","reference":"ref-00000000-0000-4000-8000-000000000001","action":"resync"}
```

Status and updates share 120 requests per rolling minute and 30 per ten seconds per host and client network. Poll in the background. The example waits 30 seconds after a complete read and 400 ms between pages. Coordinate multiple pollers. Honor `Retry-After` on 429 and 503. On network failure or an invalid response retain the last checkpoint and withhold stale output. A missing or incomplete projection returns 503 with unknown status and a safe fallback link. Stop and clear data on loss of scope or a disabled host, locale or feed (403 or 404). For every other non-200 response, including 400, 401, 408 and 422, keep the checkpoint, withhold output and investigate recurring failures. Only 410 restarts replacement. A JSON 503 includes `fallback`, `Link` with relation `help`, `Retry-After: 30` and `X-Status-State: unknown`. Unknown API paths return JSON 404. Report only the safe error reference.

The [portal example](../../src/release/reader-data/api-example.ts) explains this flow in English and Turkish. The [independent example](../../src/release/reader-data/api-client.ts) accepts an isolated SQLite database, exact origin, locale and fetch function. Schedule one call at a time and display only `ready`. The example stores references only.

### Reader capacity

The 8,000 active network entries retain their existing debt. A further 2,048 shared lanes bound overflow. A collision may tighten a limit. HTML and JSON have separate host and process budgets. The [reader](../../src/release/public.ts) coalesces simultaneous reads of one generation. Four cold decodes can run per reader. Each root and history file reserves its serialized bytes before reading, up to 20 MiB in flight across hosts. The process also spends from a 20 MiB burst budget replenished at 20 MiB per second. On saturation, wait at least one second after the 429 response before retrying. A cached generation can still serve requests after the usual authority, version and freshness checks.

Cached files and rendered views share a separate 24 MiB budget and expire after 60 idle seconds. These limits measure serialized sizes. Check actual memory and latency on the approved host before opening.
