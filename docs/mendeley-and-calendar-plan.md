# Plan: Mendeley integration and calendar feed

Status: plan only, nothing built yet. Written 2026-12-04.

Two features, built separately:

1. **Mendeley**, a second reference manager next to Zotero, built the same way.
2. **Calendar feed**, a private subscription link for each user that shows their review deadlines in Outlook, Google or Apple Calendar.

Both follow the existing rules. They run silently in the background, show no status cards, take minimal setup, keep secrets encrypted on the server, and reuse existing settings cards.

---

## 1. Mendeley

### What the Mendeley API offers today (checked 2026-12-04)

- The API is still live at `api.mendeley.com`. Apps are registered for free at the [Mendeley Developer Portal](https://dev.mendeley.com/reference/topics/application_registration.html), with no review or approval step.
- Sign-in uses OAuth 2 ([Authorization overview](https://dev.mendeley.com/reference/topics/authorization_overview.html)). The authorization code flow gives long-lived access through refresh tokens, so the app can work in the background.
- Elsevier cut the API back in 2020 and 2021 ([Mendeley is refocusing](https://www.elsevier.support/mendeley/answer/mendeley-is-refocusing-on-whats-important-to-our-users-what-does-it-mean-for-you), [Mendeley API changes](https://www.elsevier.support/mendeley/answer/mendeley-api-changes)). Profiles, followers, public groups and institutions were removed. Documents, folders, files, annotations and **private groups** remain, and those are all we need.
- Risks: the documentation hasn't changed since 2021, Mendeley publishes no rate limits or SLA, and Elsevier no longer develops the API actively. It works, but it could be cut further. The design keeps Mendeley-specific code in one adapter, so losing the API would break only that adapter.

### How it differs from Zotero

| | Zotero (today) | Mendeley (planned) |
|---|---|---|
| Connect | Owner pastes an API key | Owner clicks **Connect Mendeley**, signs in at Mendeley and approves. Nothing to paste. |
| Secret stored | API key | Refresh token, encrypted with `OPENPROJECT_SECRET_KEY`. It is replaced on each refresh when Mendeley sends a new one. |
| Shared library | Group library | Private group (`group_id`), or the owner's personal library |
| Containers | Collections | Folders |
| Change tracking | Library version numbers | `modified_since` / `deleted_since` timestamps on `/documents` |
| Tags | Yes | Yes (document `tags` field) |
| Notes | Child notes | Annotations of type note, plus the document's `notes` field |
| PDFs | Attachments | `/files` (download is a redirect to a signed URL) |

### What sync can realistically cover

The same scope as Zotero, so the two feel identical:

- **Import (Mendeley to SimpleSLR):** pick a folder and import its documents into a database's search, through the existing `importRefs` (dedup, PRISMA counts).
- **Watched folders:** documents added later are imported automatically in the background.
- **Background read:** tags, notes and PDFs of linked documents. PDFs of studies that passed title/abstract screening go into the reading room. This uses the same `ZoteroAutoSync` pattern: at most every 10 minutes, silent, and it never writes.
- **Send (SimpleSLR to Mendeley), on a click in settings:** included studies missing from Mendeley are created. Every linked document gets the `SLR` decision, reason and concept tags, sits in the matching `SimpleSLR` subfolder (Included / Excluded TA / Excluded FT) and carries one SimpleSLR note with codes and excerpts. As with Zotero, only `SLR…` tags and SimpleSLR folders and notes are ever changed.
- **Not covered:** Mendeley highlights back into the reading room (their positions don't map onto our anchors), and Mendeley's own read/starred flags.

### Build outline

- `src/lib/refsync/` holds the provider-neutral parts that are now in `zotero/map.ts` and `zotero/sync.ts`: stage folders, managed tags, note content, state hash, and the import into `importRefs`. Zotero moves onto it unchanged, and its existing tests must still pass.
- `src/lib/mendeley/{api,map,sync}.ts` is the Mendeley adapter, with tests like `zotero/map.test.ts`.
- `src/app/api/mendeley/route.ts` takes the same actions as the Zotero route. `src/app/api/mendeley/callback/route.ts` finishes OAuth: it checks a signed `state` (project + user + expiry), swaps the code for tokens and saves the encrypted refresh token.
- UI: `MendeleyCard` is a copy of `ZoteroCard`, and `MendeleyAutoSync` is a copy of `ZoteroAutoSync`. A review links to Zotero **or** Mendeley, never both, so settings shows one card with a choice of manager until one is connected.
- Migration `0039_mendeley.sql` mirrors 0032 + 0033: `mendeley_links`, `mendeley_items`, `mendeley_watches` and `mendeley_secrets` (RLS on, no policies), plus SECURITY DEFINER functions revoked from `anon`.
- A Guide page at `/guide/mendeley`, written like the Zotero guide but shorter, since setup is a single click.

### Setup for Ryan (one time, about 5 minutes)

1. Register an app at dev.mendeley.com > My Applications, with redirect URL `https://simpleslr.de/api/mendeley/callback`.
2. Add `MENDELEY_CLIENT_ID` and `MENDELEY_CLIENT_SECRET` in Vercel.
3. Run `0039_mendeley.sql` in the SQL Editor.

An app has one redirect URL, so connecting works only on simpleslr.de. It won't work on preview deployments or simple-slr.vercel.app.

### Phases

0. **Spike (half a day):** register the app and check against a test account that folder add/remove, private-group documents, file download, note annotations and refresh-token rotation behave as documented. Anything that fails is cut from scope before building.
1. Connect, import from a folder, and send included studies.
2. Background read (tags, notes, PDFs, watched folders), and full send (tags, subfolders, note).

---

## 2. Calendar feed

### What the user sees

On the dashboard, next to the account section, there is one short **Calendar** block: "Subscribe to your review deadlines in your calendar app." It has three buttons, **Copy link**, **Add to Google Calendar** and **Add to Outlook**, plus a small **Reset link**. There is nothing to configure and no status. Each user gets one link that covers all their reviews.

The project's existing Schedule card gets one line linking there: "Show these deadlines in your calendar".

### What's in the feed

All-day events, from the same data `ScheduleCard` shows:

- the review's overall deadline: "Deadline: <review title>"
- each stage due date assigned to **you** (through the OpenProject team mapping), plus stages with no assignee: "Title/abstract screening due: <review title>"

Stages assigned to other teammates are left out. Each event's description contains the stage's current % complete and a link to the review. Nothing else goes in: no teammate names, no papers, no emails.

Each event has a stable UID (`<project>-<stage>@simpleslr.de`), so a changed date moves the event instead of duplicating it. The feed sets `REFRESH-INTERVAL` / `X-PUBLISHED-TTL` to 6 hours. Outlook usually refreshes within a few hours. Google Calendar decides its own refresh rate, often 12 to 24 hours, and the Guide says so.

### Keeping it current

Today, OpenProject dates refresh only when a teammate opens the review. When the feed is fetched and a linked review's `last_pulled_at` is more than 6 hours old, the feed route pulls the schedule from OpenProject on the server first. It uses the same pull code, run with the service role, time-boxed, and silently skipped on error, so a late OpenProject never breaks the feed.

### Build outline

- Migration `0040_calendar_feed.sql`: table `calendar_feeds (user_id pk → profiles on delete cascade, token_hash text unique, token_ciphertext text, created_at, last_fetched_at)`. RLS is on with no policies. Two SECURITY DEFINER functions, revoked from `anon`, handle it: `calendar_feed_get_or_create()` for the signed-in user, and `calendar_feed_reset()`.
- The token is 32 random bytes (base64url). Lookup goes by SHA-256 hash. The encrypted copy exists only so **Copy link** can show the same link again. **Reset** replaces it, and the old link stops working right away.
- Route `GET /api/calendar/[token]` (`.ics`, `text/calendar`) uses the admin client to find the user and read their current memberships at request time, so a removed teammate stops getting events right away. An unknown token gets a plain 404. The response sends `Cache-Control: private, max-age=900`.
- A small pure `src/lib/ics.ts` builds the iCalendar text (RFC 5545 line folding and escaping), with tests. No new dependency.

---

## Data protection

- **Mendeley:** the owner connects their own Mendeley account, and Mendeley (Elsevier) is their own provider, not our processor. We store only an encrypted refresh token and the IDs needed to avoid duplicates. Disconnecting deletes the token and the item map, and nothing changes in Mendeley. New: when the connecting owner deletes their account or leaves the review, the token is deleted too, because it belongs to them. The privacy page gets a "Mendeley integration" section like the Zotero one.
- **Calendar feed:** the link is a secret, like a password. It's long and random, stored only as a hash plus an encrypted copy, and can be reset in one click. The feed has the minimum data listed above. When users subscribe in Google or Outlook, those companies' servers fetch the feed. The privacy page says this, and that it's the user's choice. The feed route runs in `dub1` like the rest of the API (`vercel.json`). The token appears in the request path, so Vercel's short-lived request logs contain it. That's acceptable at Hobby log retention, and the privacy page notes it.
- Account deletion cascades to `calendar_feeds` and to the Mendeley rows.

## Decisions for Ryan

1. **Deadlines without OpenProject.** Today SimpleSLR has deadlines only for reviews linked to OpenProject, so most teams would get an empty feed. Recommended: add a simple due date and assignee per stage in Project settings (reusing the Schedule card layout). For linked reviews, OpenProject's dates override these and the fields are read-only. The other option is a feed for OpenProject-linked reviews only.
2. **Mendeley scope for the first release.** Recommended: phases 1 and 2 together, so Mendeley matches Zotero on day one. The other option is to ship phase 1 first and add phase 2 later.
