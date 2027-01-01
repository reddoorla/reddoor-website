# reddoorla.com — Work Journal

Running log of build work: what was done, why, and where it landed.
Chronological — newest entry at the bottom. [README.md](../README.md) says what
the stack is and how to run it; this is the history of getting it there.

The convention is in [CLAUDE.md](../CLAUDE.md) under "The work journal". In
short: every working session appends a dated entry, prose over bullets, why
over what, and history is never edited to be right — a later entry corrects an
earlier one and says so.

---

## 2026-09-05 — Journal opened, and 560 commits summarised rather than reconstructed (`chore/work-journal`)

The journal starts today, so this first entry is a **backfill**: a deliberately
coarse summary of what came before, written from the commit log rather than
from memory. Detail below this line is trustworthy; detail above it is not, and
nothing here should be cited as though someone wrote it down at the time. The
commit log — and, for the lead funnel, `docs/inquiry-funnel.md`, which already
grades its own claims verified/documented/inferred — remains the record for
anything before 2026-09-05.

**What this repo is.** [reddoorla.com](https://reddoorla.com), Reddoor
Creative's own site. It is a portfolio and marketing site that has grown into
the studio's sales apparatus: an industry landing page at `/medtech`, a
two-step inquiry funnel that syncs to the CRM, a booking flow at `/schedule`,
and a per-prospect audit report served at `/audit/[token]`. SvelteKit 2 /
Svelte 5 / Tailwind v4 / Prismic on Netlify. 560 commits, `Initial commit` on
2024-07-29 to here.

**The eras, coarsely.** 145 commits in 2024, 99 in 2025, 316 in 2026 — the
shape of a site built once and then adopted as the place the studio's own
tooling gets tried first.

2024 is the original build, 83 commits in August alone with messages like `a`,
`f` and `gap`: nav and footer, home and about, portfolio and showcase, the
slice library, the animate-in work. 2025 is quiet — 17 commits in September,
41 in October — and mostly one feature, the "twenty for twenty" anniversary
piece, plus 404 pages and alt text.

2026 is where the character changes. April: the Svelte 5 migration, npm to
pnpm, jsconfig to tsconfig. June is 88 commits — onboarding onto
`@reddoorla/maintenance` and the fleet's shared configs, then a remediation
wave worked off an evening review: axe fixtures, heading order, a skip link,
focus trapping, CSP in Report-Only and later enforcing, ~3.3MB of payload cut,
the FontAwesome Pro kit replaced with Lucide, and a Lighthouse gate against the
real deploy preview. July continues that and rebuilds the portfolio featured
section from a new Figma design. August is the largest month at 113 and runs
two tracks at once: the `/medtech` page and the inquiry-to-booked-call funnel
(server-side CRM sync over the official API, branded reschedule, cancel and
unsubscribe pages), and the prospect audit report with a print route designed
for paper rather than a stylesheet over the page. September so far is 37
commits, nearly all of them that report — rebuilt as one narrative, split by
what the client actually controls, with an all-pass fixture so the
"check, check, check" version of it can be seen.

**Where it stands.** `main` is at `25b40cf`, a promotion merge from `staging`
on 2026-09-02. Renovate and feature work target `staging`, which is then
promoted into `main`. The working checkout sits on `feat/report-stack-readout`
at `7fc59da` with a clean tree, 11 commits ahead of `main` and 4 behind — the
audit report's Tier 0 battery readout, still in flight — and five more feature
branches are checked out as worktrees under `.worktrees/`.

**What changed today.** There was no `CLAUDE.md` in this repo; there is one
now, and it carries the convention. This branch is cut from `main` rather than
from the checkout's own feature branch, so the PR carries these two files and
nothing else. This entry is the only one written from the log — everything
after it gets written the day it happened.

## 2026-09-11 — Operator edit mode, and a security property the platform quietly undid (#181, `feat/report-edit-mode`)

Plan B of the operator-edit feature, all five code tasks. An operator opens a
report at `/audit/{token}/edit`, clicks any line that resolves uniquely,
retypes it, and the change lands on the live report. Plan A — the storage,
serving and save layers in reddoor-maintenance — merged and deployed the night
before, and the whole chain is now proven end to end (see below).

**The finding worth keeping is that the design's central property did not hold
on the platform.** Editing lives on a separate path rather than `?edit=` on the
report URL for one reason: the address an operator edits at must not be one
query string away from the address they paste to a prospect. The key is
exchanged for a cookie and the route 303s to the bare path, which is what is
supposed to clear it. Measured on the deploy preview, the `Location` header
still carried `?k=<key>`.

**Cause isolated, and it is the platform: Netlify preserves the query string
across redirects.** Found with a control, after a first pass that could only say
"something downstream appends it". Our 303 to `/audit/{token}/edit` came back
carrying `?k=<key>&zzzmarker=1` — the entire original query, including a marker
param added to test precisely this — and Netlify's _own_ trailing-slash 308,
which this repo does not author, preserved it too. Two redirects, one ours and
one the platform's, both appending. **No server-side `Location` can defeat
this**, so the client-side `replaceState` scrub is not a second line of defence;
it is the only mechanism that clears the key, and the separate-path design rests
on it. A browser test asserts the URL is clean, including after a Back press.

Worth generalising beyond this feature: anywhere in the fleet that strips a
sensitive query parameter by redirecting to a bare path, on Netlify, is not
doing what it looks like it is doing.

**Proven end to end, against the live site**, which had been blocked since the
feature began because nothing could write an override until plan A's save
endpoint existed:

```text
PRECONDITION  original is on the live page ......... true
1. SAVE       POST /api/audit-report/:token/overrides  200 {"ok":true}
2. API        serves the override back, editedAt set .. true
3. PAGE       renders the edit, original gone ........ true
3b. PRINT     renders it too, so the PDF follows ..... true
4. REVERT     mark gone, original restored ........... true
```

The first run of that proof was **a green-looking nothing**, and the reason is
worth writing down. It picked `siteChecks.data[0].why`, whose text the report
does not render — so "the edited text is not on the page" was true, and so was
"the original is not on the page", and the run looked like a clean failure of
the feature rather than a bad choice of subject. The fix was to check the
precondition first: of 230 candidate strings, only 145 are actually rendered.
Pick one of those and the whole chain lights up. A probe that does not verify
its own subject is on screen is measuring nothing.

**Four vacuous tests were found across this feature, three of them mine.** The
last one was in this plan's own Task 2: the plan stubs `cookies: { get: () =>
"s3cret" }`, a getter that answers to ANY name, so it passes just as well
against an implementation reading the wrong cookie. Proven by mutation — under
a wrong cookie name the plan's test stayed green and only the name-pinning test
added here went red. The symptom of that bug would have been `opened_at`
silently recording every operator preview as a prospect read, which is exactly
the signal the header exists to protect and which nothing else would have
contradicted. A fourth was in the ordering test written here, which used a
fixture producing health rows but no derived sentences and therefore compared
nothing; it now uses the full fixture and asserts both families exist first.

**Two things the plan got wrong that would have shipped.** `keyMatches` was
specified with `a.length === b.length &&` under a comment about constant-time
comparison, which leaks the configured key's length — the third instance of
that pattern in the fleet, after `src/forms/token.ts` and
`/api/meeting-outcome`, both of which still have it and are deliberately
untouched. And the plan says to generate `REPORT_EDIT_KEY` with `openssl rand
-base64 32`, but that key travels in a URL as `?k=`, and base64 contains `+`,
which a query string decodes to a space — so a generated key would work or fail
depending on whether it happened to contain one, and regenerating would appear
to fix it. Hex now, and the reason is recorded in `.env.example`.

**One operator-facing trap closed before it could bite.** The edit route and the
save proxy were each specified to read `env.REPORT_EDIT_KEY` directly. Once the
route started trimming a pasted newline, that divergence would have produced the
worst available state — an editor that opens and accepts typing while every save
404s, so the operator watches their work fail to persist with nothing explaining
it. Both now read through one shared helper, mutation-proven.

**Also:** `resolveTargets` was lifted out of the component into a plain module.
The rule it encodes — skip anything ambiguous, never guess — is the entire
safety argument for click-to-edit, and in the plan it was provable only by a
browser test that skips itself without a live token. It has five unit tests now.
Ambiguity is refused in both directions: one string naming several targets, and
one target rendered in several places.

**Mistake worth recording:** an end-to-end probe printed a `Location` header
without redacting it, putting a live `REPORT_EDIT_KEY` and a prospect report
token into a session transcript. The key was rotated within minutes and the
rotation verified by fingerprint on both sites. The lesson is narrow and cheap:
a probe that handles credentials should redact at the point of printing, not
rely on the author remembering which header happens to contain one.

## 2026-09-14 — The CMS could not frame the slice simulator (#184, `fix/slice-simulator-framing`)

Tucker's screenshot showed the Prismic Page Builder with a red "Error" where
every slice's preview should be, in the Boise document and the medtech one
alike, and he had Slice Machine running. First hypothesis, abandoned within
minutes: the slice screenshots. Every local slice model has an empty
`imageUrl`, so the pushed models all point at Slice Machine's shared
placeholder image, and a dead placeholder would explain a repository-wide
failure. It resolves fine, and the one slice with a real screenshot
(`rich_text`) resolves too. The thumbnails were never the mechanism.

The mechanism is framing. Slice Machine at `localhost:9999` and the Page
Builder at `prismic.io` both load `/slice-simulator` in an iframe, and a dev
server answered that route with `X-Frame-Options: SAMEORIGIN` and
`frame-ancestors 'self'`, which refuse any cross-origin frame. Those headers
reached dev responses in `97b5d15` on 2026-08-19, when `hooks.server.ts`
started applying the site policy to everything the server renders. The
comment in `netlify.toml` said the simulator framed only the local dev server
"so neither is affected", which was true while dev responses carried no
headers and became false that day. The belief survived four weeks because
nobody opened the Page Builder with Slice Machine running until tonight.

The fix is one exemption, not a weaker policy: `/slice-simulator` is the
single entry in `CMS_FRAMED_ROUTES`, gets no `X-Frame-Options` (the header has
no multi-origin form) and a `frame-ancestors` that names localhost and
prismic.io, and is `prerender = false` so the hook rather than the static
`[[headers]]` block decides its headers on every host. Netlify cannot exempt
one path from a `/*` block without sending two policies, both of which apply.
The page renders nothing but the slices it is handed, so there is nothing on
it to clickjack. Two unit cases pin the exemption to that one path and
same-origin everywhere else, and the header smoke spec now fetches the route.
Prismic's documentation pages for the simulator returned 404 at the two URLs
tried, so the framing origins come from observation, not a spec.

## 2026-09-14 — The `hide` tag makes a document staging-only (#185, `feat/hide-tag-staging-only`)

Tucker asked for it in one line: a document tagged `hide` should be staging
only. Two facts turned that from a feature into an incident. Sixteen published
documents already carried the tag (the `boise` page, nine projects, six
showcases), and the site honoured it in exactly four places as "unlisted": the
layout's latest-four, both portfolio queries and the sitemap's project list.
The page itself still rendered. And the `boise` document had been published at
00:34 with the tag on it, so `reddoorla.com/boise` was public with my
unreviewed copy and the placeholder hero, and in the live sitemap, while the
tag did nothing. Tucker chose to leave it up and ship the enforcement rather
than unpublish, and confirmed the 15 older documents should leave production
too.

**The belief that did not survive contact: a client-level default filter.** The
design was one `defaultParams.filters` entry on the shared Prismic client,
covering all 25 query sites, the prerender entry lists, the sitemap and the OG
route at once. The live repository disagreed within a minute: with only the
default set, `getByUID("industry", "boise")` returned the hidden page,
`getAllByType("project")` returned 52 of 52, and `getByID` of a hidden project
returned it; only the raw `dangerouslyGetAll` honoured the filter (65 of 81).
The client's source explains it: every typed method appends its own filters
and ends in `get()`, which calls `buildQueryURL`, and that method spreads the
call's params over `defaultParams`, so `filters` is replaced, never merged. The
seam is `buildQueryURL` itself. A subclass that appends the filter there passes
the whole matrix: hidden `getByUID` and `getByID` throw not-found, projects
list 43 of 52, showcases 5 of 11, `getAllByIDs` of one hidden and one public id
returns one, a four-item page returns four untagged documents. The API also
rejects the bare-string form of `filter.not("document.tags", …)`; the array
form works.

The decision is a pure function of three inputs and fails safe: shown under
`vite dev` (so the smoke suite, which runs on the dev server, sees every
published document), shown when `PRISMIC_HIDDEN_CONTENT` is `show` (set on the
`reddoor-staging` Netlify site only), shown inside a Prismic preview session
(the cookie is set only through the dashboard's token flow, so Tim can Preview
a hidden page on production), hidden otherwise, deploy previews included.
`/health` says which. The unit test for the client builds a query URL against a
stubbed repository fetch, since `buildQueryURL` resolves the ref before it
builds anything.

**The hazard the change creates is the one worth remembering.** Prerendering
follows every link in a prerendered page and `svelte.config.js` makes a 404
fatal, so a public page that links to a hidden document fails the production
build. Reproduced at the branch head with the variable unset:
`Error: 404 /portfolio/strategy-advantage-website (linked from /medtech)`. The
medtech logo grid links to a hidden project; `/boise` and the `logo_soup`
document link to none. Tucker chose to drop the link rather than untag the
project, so the edit sits in Prismic release `aqiaQxMAAFcNpGFf` for Tim to
publish, and promotion to `main` waits on it. The failure is the guard, not a
bug: the alternative is a public page shipping a dead link. The rule is in
`.env.example` and the industry runbook.

The evening's other fix, #184, is unrelated in mechanism and related in
timing: the Page Builder Tucker was using to inspect the Boise document showed
"Error" on every slice, because the site's framing headers had been refusing
the simulator iframe since 2026-08-19. Both surfaced because someone finally
opened the editor with Slice Machine running.

Verification at the head: 540 unit tests, 179 smoke green with one
load-induced failure that passed three times alone (other sessions pushed the
load average to 45 during the run), and a staging-mode build that prerenders
`/boise`, its OG card and the hidden projects. The eleven `/boise` smoke tests
live on the Boise branch (#183) and go green there once this merges beneath
them, since the document is now published.

## 2026-09-14 — `/boise`, `/bew` and the per-city content pipeline (#183, `feat/boise-industry-lp`)

> Superseded in part by 2026-09-14 — The `hide` tag makes a document staging-only (#185, `feat/hide-tag-staging-only`), which sits above this entry because `staging` merged in first.

Tim is working Boise Entrepreneur Week (28 September to 2 October, JUMP,
downtown Boise) and asked for "the medtech funnel, pointed at Boise". The
page that shipped is a **city** page, not an event page: `/boise` is a second
`industry` document that outlives the week, and `/bew` is a static route that
302s to it with `utm_source=bew&utm_medium=event&utm_campaign=bew-2026`
attached. Any incoming `utm_*` overrides the matching default, so one route
serves the booth card (`utm_content=booth-card`), the closing slide and the
email signature; every other parameter is dropped and the destination is a
fixed path. San Antonio is the next city, and this branch is the proof that a
niche page is now a data file, a folder of assets and one command. The five
inquiry questions and the $10k+ gate were reused byte for byte: `funnel` in
the CRM is the page uid, so the second page cost nothing on the CRM side.

**The medtech build's repeatability claim held**, with two exceptions worth
naming. No models, no slices, no CRM schema and no route code changed for the
second document; the `[uid]` route's page→industry fallback needed nothing,
and the OG card at `/og/industry/boise.png` came free. The first exception is
the chase link: `/inquiry` honours `funnel=` but defaults to `medtech`, and
the A-102-1 message body in the CRM never sends the parameter. Until someone
appends `&funnel={{contact.funnel}}` in the workflow builder (body text is not
API-writable), every abandoned lead, Boise included, is chased back to
`/medtech`. The site half is in place and pinned by a smoke test. The second
exception was a belief corrected on contact: the design assumed the `utm_*`
values ride into the CRM as custom fields. They do not. The four utm fields
were removed from the sync on 2026-08-18 because GHL blanks them on
API-created contacts, so the values survive only as text in the contact's
attribution note and in central ingest. A BEW lead and an organic Boise lead
are therefore identical to a smart list. Tucker chose a first-touch tag,
`bew`, applied on both touches (the add-tags endpoint appends, so the repeat
is harmless). The code review then caught that the redirect deliberately lets
collateral override `utm_source`, which would have left exactly the printed
cohort untagged; the tag now fires on the source or the campaign, read from
`src/lib/bew.ts` so the strings have one owner.

**Scoping found two things nobody had written down.** The live `/medtech` hero
is still the unlicensed iStock comp (`hero-PLACEHOLDER-istock-comp.png` in
Prismic); it is not fixed here, and the Boise hero is a named placeholder
(`hero-PLACEHOLDER-licensed-boise-photo-needed.png`, 3058×1720) until Tim
supplies a licensed Boise image, so the gap is at least visible in the CMS.
And the site's own `logo_soup` document is a ready-made logo source: colour
mark, knockout, rollover art and project link per brand, which is where nine
of the grid's logos came from without a Figma board.

**The board-less logo fit has numbers.** `scripts/industry/fit-logos.mjs` pads
each mark onto a 900×315 canvas (3× the 300×105 LogoGrid box) so that ink
fills at most 72% of the width or 62% of the height. The 72% is not taste:
648px on the canvas is 216 CSS px at 3×, inside the 220px the component
already declares in `sizes`, so nothing decodes more than it asked for. A
near-square mark paints narrow under that rule (St. James' Episcopal School's
ink is 173×195 and lands at about 19% of the canvas width while the wordmarks
in the same row reach 72%), and the script does not guess: `FILL_OVERRIDES`
is where a human raises one logo after looking at the row. `--check` verifies
the canvas size, orphaned knockouts, ink centring to ±1px, the fill cap and
undersize (the tightest Boise mark reaches 0.9938 of its cap; the floor is
0.98). Re-running the script over its own output can move a mark by one pixel
on the first pass and then converges, so `--check` is the oracle, not a byte
diff. Rollover art is resized to 3840 wide and cut to the 1080×1920 portrait
the grid serves below 768px with sharp's `attention` position; two brands
needed overrides (Hearts & Minds `centre`, SummitTrek `entropy`), and Hearts
& Minds has no 9:16 crop that keeps its subject, which is recorded as a
content gap rather than hidden. The smoke test that refuses an untouched
auto-crop as the phone backdrop is what makes the distinct mobile crop a
requirement rather than a habit.

**Defects, named.** Moving the medtech helpers one directory deeper broke the
credential paths in `fetch-dropbox-assets.mjs` silently, because both reads
were wrapped in `.catch(() => "")`; nothing failed until the script ran with
empty tokens. The fix was one more `../` on each, and the verification
command then used the wrong absolute path because a worktree sits two levels
below the main checkout: the depths are correct for the main checkout, and the
script now says so. Enzo's van PNG carries an alpha channel, and writing it as
a JPEG flattened the transparency to black; the stager now refuses to write
`.jpg` from a non-opaque source (`isOpaque` guard) and the brand board leads
the case study instead. The `qrcode` CLI, run from a background shell to make
the event QR codes, sat for eight minutes with empty output: `bin/qrcode`
checks `process.stdin.isTTY` and otherwise waits for stdin to end, which a
background job never does. The codes were generated through the library
(1024px, level H, quiet zone 2) and decoded back with jsQR to prove the
payloads. And one smoke test, "draws each arrow before its copy fills in",
flaked once in two full runs and passed three times alone after the industry
spec grew from 13 to 20 tests; the commit does not touch it, so the mechanism
is worker contention on an animation-timing assertion, and CI's two retries
absorb it.

**Sequencing.** Eleven smoke tests for `/boise` are red on this branch by
design: the dev server reads Prismic's published ref, and the `boise` document
is a draft in a migration release (`aqh9xRMAACcApDnG`), which Tim will find
under the Releases view, not the Migration tool. The full run at the PR head
is 556 unit tests green and 182 smoke tests green, 7 skipped, those eleven
red, plus two that failed only under load and passed in isolation: a
`/twenty-for-twenty` navigation timeout, and `/sitemap.xml` answering 500,
because the route's three Prismic fetches have no fallback when one of them
fails. Other sessions were driving the load average past 96 during the run,
which is the number to remember before trusting a red smoke suite on this
machine. The eleven go green with no code change when Tim publishes, and the
`reddoorla` Netlify project already has a Prismic build hook on `main` (from
2024-08-22), so the publish builds production on its own. Two of the eleven
came from the reviews: `/boise` advertises `/og/industry/boise.png`, the
generated card, and the card itself is fetched and must be a PNG, the first
test that has ever rendered an industry card (medtech's passes today). The
satori route's known failure mode is a function that 502s while CI stays
green; whether the card is actually prerendered is still a manual
post-publish check, since a `vite dev` run cannot tell prerendered from
on-demand. The same review removed a shadowed name from the industry smoke
spec: the six composition checks loop over every industry page while the
numeral-geometry checks pin one, and the pinned constant was called `PATH`,
the same identifier the loop bound, so a reader 300 lines down could not tell
"each industry" from "the one page these pin". It is `PINNED_PATH` now. The copy is my draft from the spec's positioning; the eleven items in
`data.json` under `_contentGaps` are Tim's review checklist: the hero photo,
the founder-in-Boise claims, the MSOT testimonial (kept, flagged), pricing
that mirrors `/medtech` ($1,500 and 7 days for the diagnosis; roughly $20,000
to six figures for the rebuild; Erik owns the language), the renamed Design
System items, the all-national logo row, and the fact that enzoshandwash.com
now redirects to a car dealer while the project's website mockup reads
"COMING SOON". Enzo's stays as the case study because it is the only named
Boise client; Tim tells us what happened. Rejected during the copy review: a
false alt on the Bronco image, a "Big-League Branding, Built in Boise"
headline, and a pricing contradiction between the FAQ and the banner.

**What the final review caught that the per-task reviews could not.** The
worst was a runbook trap: `fit-logos.mjs` was listed as a shared tool with no
caveat, but medtech's logos were normalised per asset from a Figma-measured
table, so `--check` on medtech reports 29 failures and a bare run would have
rewritten all of them in place, into a gitignored folder whose only recovery
is re-exporting the board. The script now refuses any city that has its own
`normalize-logos.mjs`. The uid-equals-folder assertion, the branch's headline
safety property, had been verified by hand and never by a test; it lives in
`scripts/industry/lib.mjs` now with one. The three framework icons the
pipeline stages and both data files name are rendered by nothing, because the
TextColumns model dropped its `icon` field when the board replaced icons with
numerals; they are medtech's Figma exports byte for byte, not "the studio's
own" as the Boise stager claimed, and `shared/README.md` now says so. The
`/bew` value cap of 100 characters had no companion cap on the number of
`utm_` keys, and each key becomes a line in the CRM note; twelve is the
ceiling now. And medtech's two image helpers had left 24 `.tmp` files behind,
which is why the `.gitignore` comment measured "~39 MB" against a real 34.3 MB
over 47 files.

One stale comment found in passing: `netlify.toml` still calls the SSR
headers gap open and points at `hooks.server.ts` as the fix, and
`hooks.server.ts` has since done exactly that. The comment is wrong in the
safe direction and is left for a separate change.

## 2026-09-15 — The `hide` tag reached production (#186, `4503065`)

Tucker published the medtech release (`aqiaQxMAAFcNpGFf`) himself, so the
promotion did not wait on Tim. The promotion PR's required check went red
twice before it went green, for two different reasons, and neither was the
code: the first run built before the release was published and died on the
`404 /portfolio/strategy-advantage-website (linked from /medtech)` link the
#185 entry predicted; the re-run died in the smoke suite's dev server with
`ConnectTimeoutError ... reddoor-la.cdn.prismic.io:443` (the runner could not
reach the Prismic CDN at all, so every Prismic-backed page failed), while the
pull-request-event run of the same commit passed. A third run passed and #186
merged at 03:04 UTC.

Measured on `reddoorla.com` after the build: `/health` reports
`hiddenContent: "hidden"`; `/boise`, `/og/industry/boise.png`,
`/portfolio/hbo-signage`, `/portfolio/strategy-advantage-website` and
`/showcase/cre-branding-design` are 404; `/medtech` still shows the Strategy
Advantage logo but no longer links it; the sitemap lists 49 URLs and none of
the sixteen hidden documents; `/slice-simulator` carries no `X-Frame-Options`
and the widened `frame-ancestors` from #184. One reading in the verification
script looked wrong and was not: it reported "strategy-advantage listed:
true" in the sitemap, because it matched a substring, and the hit is the
unhidden project `strategy-advantage1`, not the hidden
`strategy-advantage-website`. Check the full slug, not a prefix.

A belief corrected on the way: the Boise branch's local `vitest run`, after
`staging` merged into it, reported 19 failures across 15 files this session
never touched (`og/card`, the GHL clients, the report loaders, the schedule
helpers, `security/headers`). The load average was 45 at the time; the four
lightest of those files passed 31 of 31 in isolation once it fell to 15, and
CI on the same commit passed, the eleven `/boise` smoke tests included. The pattern to
recognise is one failure per file, usually the first test, which is the
module import paying for a starved worker rather than a defect.

Housekeeping: the `hide-tag` and `sim-framing` worktrees and their local
branches are gone (GitHub deleted the remote branches on merge). Still owed by
people: Tim's copy review of `/boise` against the eleven `_contentGaps`, a
licensed Boise hero, the A-102-1 chase-link edit in the CRM builder, and the
CRM smart list on the `bew` tag. Taking `/boise` live is now a content act,
not a deploy: remove the `hide` tag and publish, and the Prismic build hook
rebuilds `main`.

The A-102-1 chase link now sends the funnel. The 2026-08 accounting called
the builder's inline email bodies unreachable because no API reads or writes
them; the builder itself does both, and it can be driven from a script over
Chrome's debugging port. Two of the three reminder emails carry the
`{{custom_values.sub_domain_url}}/inquiry?…` link (reminder 2, "Still
interested?", has no link at all, a content gap of its own); both now end in
`&funnel={{contact.funnel}}`, saved as workflow versions 12 and 13 with the
status still published, and read back from the server after a fresh load.
What it took, for the next edit: the list page ignores `parentId` and
`folderId` in the URL, so the workflow id came from the list store's search
action; the workflow JSON sits in no store, so it was captured by hooking the
frame's XHR and bouncing the router; and the email editor is TipTap, which
redraws the DOM from its own state, so an `href` edit on the `<a>` element is
silently undone and cloning the node to force a re-parse reverts too. Only a
ProseMirror transaction against the `Editor` instance TipTap leaves on the
editor element changes the document. `/inquiry` honoured the param already,
so nothing deployed; `{{contact.funnel}}` is the field key the site writes and
has not been verified by a rendered email.

## 2026-09-15 — Boise shipped to production, still hidden (#183, #188, `4788977`)

Tucker asked for #183 to go in after seeing `/boise` on production in Firefox.
Production was not serving it: fetched from here the URL was a 404 with the
`hide` tag still on the document, and the same URL with any
`io.prismic.preview` cookie at all, even `io.prismic.preview=x`, returned the
page. The hide filter lifts on the cookie's presence, which is the approved
"previews show hidden documents" rule, but presence is not a session: a
browser keeps the cookie after a Prismic preview ends, and a forged one works
just as well. Firefox had a leftover preview cookie. The check should require
the repository's own preview entry in the cookie (what Prismic's own
`getPreviewCookie` looks for); not changed yet, recorded here as open.

The promotion (#188) went through on the required check alone. Lighthouse
failed twice without reaching the site: `npx @lhci/cli@0.15` resolved
`@types/node@26.6.0` and npm returned 404 for the tarball, on both runs,
eleven minutes apart. The same routes had passed Lighthouse on #183's own
preview an hour earlier, which is the evidence the merge rested on. After the
build: `/bew` 302s to `/boise?utm_source=bew&utm_medium=event&utm_campaign=bew-2026`,
`/boise` and its OG card 404, `/health` reports hidden content. Taking the
page live is now a content act, not a deploy: remove the tag and publish.

Also in this promotion: #187, the CRM builder runbook under `scripts/crm/`.

## 2026-09-15 — The report carries its own contents in the rail (`feat/report-toc`)

The audit report's only wayfinding was one sentence in the hero ("jump to
what to fix") and the scrollbar, on a document of five bands and up to a dozen
blocks. It now has a sticky "In this report" list in the left rail from `lg`
up and a plain list under the hero below, every entry an anchor, the current
section marked. Spec and plan under `docs/superpowers/*/2026-09-15-report-
table-of-contents*`.

Why the rail became the map rather than a new column: the 240px rail in every
`RailRow` was already taken by the red sub-section labels ("Your scores",
"Does it work"), but below `lg` those labels already stack above their
blocks. Rendering them above at every width (`labelAbove` on `RailRow`)
changes nothing a phone reader sees and empties the column at `lg`+. The
entries come from one pure function, `tocEntries(fixes)` in `narrative.ts`,
fed by the same count that decides whether "What to fix" renders, and the
ids live in a `TOC_TARGETS` table so a rename fails a unit test instead of a
jump. Why an overlaid column rather than one document grid: the sections
alternate full-bleed white and paper bands, and a single grid would be a
rewrite. Instead a `relative` wrapper around the four post-hero sections
holds one absolutely positioned column that copies `ContentWidth`'s geometry
(`left-[4%] w-[92%] max-w-[1220px]`, at `xl` `inset-x-0 mx-auto
max-w-[1440px]`) whose sticky child is the nav; the wrapper closes before the
red band so the list never sits on it, and below `lg` the same element is
simply a block under the hero — one nav, never duplicated. The current
section is one `IntersectionObserver` over the five targets with
`rootMargin: "-96px 0px -60% 0px"` (96 is `top-24`, the fixed header's
clearance, the same number as the anchors' `scroll-mt-24`), which trims the
viewport to a band from the nav line down to 40% of its height: a section is
current while any of it overlaps that band, so it becomes current when its top
crosses the 40% line — as its heading approaches the header, not when it
reaches it — and at a seam the lower one wins; the closing band is current
whenever it is on screen, from the observer the floating CTA already uses.

Three beliefs corrected on contact, in the order they surfaced. First, the
spec and plan both said `/dev/audit-report` — the all-pass fixture — renders
no "What to fix" and therefore a four-entry list, and the smoke test was
written to prove the omission on the real page. The fixture's analyze stage
carries two `recommendation` fixes ("Add a short case study for each of the
three service lines", "Publish the answers to the ten buyer questions as a
single FAQ page"), so the page renders "2 things to fix, in order" and all
five entries; "all pass" means every check passes. The omission is asserted
by the unit test on `tocEntries([])`, and the fixture is pinned there at two
fixes and five entries. Second, each section's `h2` and red rule sat in a
full-width `ContentWidth` outside the `RailRow` grid, which neither document
mentioned. Measured at 1280×800: the list's resting top (`lg:pt-24`) was
677.4px, the first h2's top was 677.4px, and the h2 ran x=51.2 to 1228.8 —
straight through the rail. `elementFromPoint` at the first entry's centre
returned the h2, a later sibling that painted over the link and took its
click; stuck at y=96, every heading passed through the list. The three
headings are now label-less `RailRow`s, so the h2 sits in the content column
(x=311.2, 917.6 wide), the rule spans that column instead of the full width,
and the list rests level with the first heading without touching it; stuck,
"What you control" passes 20px to the right of the list's edge (nav right
291.2, h2 left 311.2). Third, and the one a first-entry-only probe would have
missed: after the move the hit-test returned the header row's empty rail
cell (`div.contents.lg:block`). Every `RailRow` wraps itself in a `relative`
`ContentWidth`, a later sibling with no z-index, so its transparent cell sat
over the list wherever a row was behind it — the plan's design had this
from the start, hidden behind the h2. `lg:z-10` on the nav (under the site
header's `z-20` and the report's fixed buttons' `z-30`) and all five entries
hit-test on their own link; Playwright's click in the "jumps" smoke test
would otherwise have failed on pointer interception.

Smaller things the plan met on the way: `report-copy.test.ts` string-matches
the sources for `id="fixes"` and `id="passes"`, so three assertions now read
the `{TOC_TARGETS.*}` form; `svelte/prefer-svelte-reactivity` rejects a plain
`Set` inside a component, so the observer's bookkeeping is an array; the
plan's `toReportView(ALL_PASS_REPORT, null)` does not type (`overrides:
OverrideMap = {}`); and the spec and plan themselves failed prettier on HEAD
(107 and 14 whitespace lines), so `pnpm lint` was red on the branch before
any code — formatted in the docs commit. `font-normal` does beat
`.type-kicker`'s 700 on the links (computed 400).

Counts: 569 unit tests in 51 files; `report-toc.spec.ts` (5) plus
`industry-page.spec.ts` (20, RailRow's other consumer) passed in 1.1 min at
load 21.9 falling to 17.1. The full smoke suite was not run — the machine sat
at load 26 when the session started, against the plan's threshold of 10. The
hard-case sample on `/dev/audit-report` and edit mode on staging are still
to be checked by hand before the PR leaves draft.

Tucker's review of the built list, same day: the arrow went, so the current
entry is marked by colour alone, and the appendix left the list. As an entry
it was current only for the moment between "What to fix" leaving the
observer's band and the closing band arriving on screen — the appendix is two
closed disclosures and shorter than a viewport — and a line highlighted for
one scroll-tick and then not read as a line to skip. Its anchor stays,
because three in-page links land on it. Four entries at most now, three
without fixes.

## 2026-09-15 — The report opens with what it is (`feat/report-primer`)

> Superseded in part by 2026-09-15 — The primer counts the checks that came back.

Tucker's brief, in the same breath as the contents list: one section at the
top "that describes what this report is and what was done and why", telling
"the whole story as we have it setup", before "What an AI says about you" and
the results. The reason is the reading the report was getting: an assistant's
paragraph about the business, then scores, and nothing before either saying
that most of the document is machinery. Read cold, it was an AI's opinion of
a website — the thing we are least willing to sell — rather than the output
of an instrument that ran seventy-odd named checks before an assistant was
asked anything. The first copy draft made that case and was rejected twice:
once for missing the mechanical checks entirely ("we need to demonstrate the
work that we've done building this tool and how this is different than just
asking an ai to audit the site from a standing start"), then, with them in,
for length — "at least twice as long as I'd want it to be, this is the first
section we want to inform the reader not lose them". The approved version is
three paragraphs, about 190 words: the two routes a buyer takes and that this
is a measurement on a date, not a promise; the machinery in the order it ran
(crawl twice, the battery, the accessibility rules, robots.txt as the
crawlers read it, clicks to contact) and only then the assistant; and how to
read it (receipts, unmeasured is not scored against you, passes in one place,
fixes in order, worth taking again). Title "What this report is", kicker "In
short", on the hero's paper as front matter, first in the contents list.

The prose is composed in `narrative.ts` rather than written in the template,
and the reason is the honesty rule. The copy names four values — the
business, the date, the count of named checks, the count of AI crawlers —
and five clauses that each claim a stage ran. `primer(view, fixes)` reads
every one off the view and drops any clause whose stage did not run rather
than defaulting it: `accessibility.measured`, `crawlerReach.measured &&
checked > 0`, the journey stage's presence, `categoryProbes.length`,
`fixes.length`. A primer saying "we read your robots.txt" over a report whose
checks never ran would be the exact overstatement the report exists to avoid,
and a template with five `{#if}`s inside one sentence is where that mistake
would have hidden. Composed in code, every branch is a unit test, and the
review's probe ran all of them for double spaces and stray punctuation (the
first version spliced ", check…" onto "about {who}"; it is whole sentences
joined by a space now). The fallbacks read: "taken on one day"; "ran its named checks on what came
back." with no examples of rows that did not run; the machinery sentence
dropped whole; "your business" for the name; and the receipts sentence
without the fixes clause. The hard-case sample on `/dev/audit-report`
(apple.com: no business name, no date, no probes, no accuracy stage — but the
full battery, eight crawlers, accessibility over 20 pages, a journey over 15
and two fixes) prints "taken on one day" and "your business" and everything
else live, and it is where the final review caught the one clause the gates
had missed: "Only then did we ask an assistant about your business and check
each statement against your own pages" printed over a report whose accuracy
stage never ran, while SourceCheck two sections down said no assistant answer
had been captured to check against. That sentence is gated now on the
accuracy stage (the same `answersRead` SourceCheck reads), the branded probes
and the category probes, in five shapes, and a report with none of the three
has no assistant sentence at all; a journey that examined no pages counts no
clicks either. Two of the plan's beliefs were wrong on contact: its
null-view fixture forgot `businessName`, so the "your business" assertion
failed against "Example Studio" until the implementer nulled it; and an
empty battery printed "ran 0 named checks", so the gate is on the count, the
way `health.ts` treats null and `[]` alike. `auditedOn(view)` moved into the
same module so the masthead's "Audited September 3, 2026" and the primer's
"taken on September 3, 2026" are one function; the print route uses it too,
which is the one thing this branch touches in the PDF — the PDF has no primer
and still promises "the same story", a gap for a later entry.

Layout. The section carries `pt-12 pb-16 md:pb-24 lg:pt-0` and the contents
list's positioning column lost its `lg:pt-24`: at `lg` the hero's own bottom
padding is the seam, so the section's top, the list's top and the heading's
top all measure 581.375px at 1280×800 (list x=51.19, heading x=311.19), and
the smoke pins the list to the heading within 1px. Below `lg` the list's
`mt-12` and the section's `pt-12` give 688.78 → 876.78 → 924.78 at 390×844.
The defect the first build had is the one the screenshot caught and the
review predicted: with the primer on its own `bg-paper` and the wrapper
transparent, the list sat on a 236px strip of plain white between two paper
bands on a phone (before this branch its white ran into the white first
finding). The wrapper carries the paper now and the two white sections paint
`bg-white` over it; a responsive `lg:bg-none` on the column would not have
worked, since `.bg-paper` is unlayered and beats utilities. The phone smoke
asserts the band behind the list, the primer's heading and the first
finding's heading.

One more thing found on the way, unrelated to the primer: the unit tests
were timezone-dependent. The fixture stamps `generatedAt` at `09:00Z`, and
`TZ=Pacific/Honolulu pnpm vitest run` printed "September 2, 2026" — CI is UTC
and every Pacific machine is fine, so nothing had ever failed, the same shape
as #133. `vitest.config.js` pins `env.TZ` to UTC.

Counts: 581 unit tests in 51 files; `report-primer.spec.ts` (2) and
`report-toc.spec.ts` (5) passed in 15.2s on a fresh vite, with
`.audit-sample.json` moved aside so the fixture renders as in CI; lint and
check clean. Same day, Tucker's review of the contents list removed the
arrow from the current entry and the appendix from the list; those are in
the entry above, and the primer stacks on that branch (PR #190) as its first
entry. Still to check by hand: edit mode on staging, where the primer should
be offered as no target, since none of its text is a payload field.

## 2026-09-15 — The primer counts the checks that came back (`fix/report-check-count`)

Tucker, on reading the shipped primer: bring back the number of checks run
rather than just "named" checks. The primer said "then ran 76 named checks on
what came back", and 76 is the size of the battery, not the work. No site
meets all of it. On the hard-case sample 48 rows passed and 13 failed, while
14 were `not-applicable` — no form to test, no sitemap to read — and one was
`unmeasured`, so 61 checks actually returned a verdict and the sentence
credited us with fifteen we never ran. 61 is also, exactly, the number the
approved copy carried as "{sixty-one}"; the implementation reached for
`siteChecks.length` and the spec table blessed it, and neither review caught
that the placeholder had been a different quantity all along. The count is
now the rows whose status is `pass` or `fail`. The all-pass fixture prints
70, its other six having nothing on that site to apply to.

The numberless fallback went with it. "Then ran its named checks on what came
back" was what printed when the battery was missing, and a count is the whole
point of that clause, so with nothing to report the clause is dropped and the
sentence ends at "in a real browser." A report whose battery never ran should
not imply that it did. Also corrected: the comment justifying digits over
words claimed "the rest of the report already says 'of the 76 checks'".
Nothing in the report says that. "What passes" counts clean items (99 on the
fixture, 52 on the sample) and "Does it work" counts health rows; the primer's
is the only battery count on the page, which is why it had nothing keeping it
honest.

One environment cost worth writing down, because it looks like a catastrophe
and is not: a newly created worktree fails 49 of its 51 unit test files with
"[TSCONFIG_ERROR] Failed to load tsconfig '.svelte-kit/tsconfig.json'". Only
two files pass and 21 tests run. Nothing is broken — `pnpm test:unit` is a
bare `vitest run`, and `.svelte-kit/tsconfig.json` is generated by
`svelte-kit sync`, which of the package scripts only `pnpm check` calls. An
established checkout has one from an earlier build, so this bites only on a
fresh `git worktree add`. `pnpm exec svelte-kit sync` once, and the same
suite goes 51 files and 582 tests green.

## 2026-09-16 — The analytics number was mostly our own test suite (`fix/ga-hostname-gate`)

Tucker, on the September maintenance report: analytics seem way higher than
they have been, what gives. The email said 15,063 Users, up 510% against the
previous thirty days, 2,471 → 15,063. It was not traffic. Broken down by
`hostName` for the thirty days to 2026-09-14, GA4 property "Reddoor Creative
Site" holds 16,072 users: 15,971 on `localhost`, 87 on `reddoorla.com`, 29
across deploy previews and staging. Source and medium agrees — 16,048 of the
16,072 are `(direct) / (none)`, which is what a scripted browser looks like.

The mechanism is this file. `src/app.html` carries one measurement id and
ships to every environment, and the tag defers until the first `pointerdown`,
`keydown`, `scroll` or `touchstart` — exactly what a Playwright test does.
Every test runs in a fresh browser context with no cookies, so every test is a
new GA client id and therefore a new "user". The smoke suite is 176 tests
across 25 spec files, CI ran it 365 times in that window against 149 the month
before, and the audit-report work meant many more runs on this laptop. The
privacy hardening from MED-7 made it worse in one narrow sense: the
interaction gate that spares a zero-interaction human bounce does nothing to
spare a robot that clicks.

Two things worth keeping. First, this is not new — the previous window was
1,807 localhost against 176 real, already 91% noise. The metric has been
junk for months and nobody noticed, because 2,471 is a number a small studio
site could plausibly earn. It only became visible when CI volume more than
doubled and pushed it to six times plausible. A measurement that is wrong by
9x and still believable is more dangerous than one that is wrong by 60x.
Second, the real finding was hidden underneath: production traffic did not
rise 510%, it fell by half, 176 → 87. The noise was not merely padding the
number, it was inverting the sign.

The gate here is an exact hostname match against `MEASURED_HOSTS`, never a
suffix test, because `staging.reddoorla.com` ends with the production domain
and must not be measured — it is in the GA hostname list already. `app.html`
cannot import `$lib/site.ts`, so `analytics-hostname.test.ts` cross-checks the
literal against `SITE_URL` and fails if they drift. Nothing in the app calls
`window.gtag`, so only the script load is gated; the `dataLayer` shim stays,
and a future `gtag("event", …)` will not throw on a laptop.

This repo's gate only cleans future months. The other half is in
reddoor-maintenance: `src/reports/ga/client.ts` asks GA4 for `activeUsers`
with no `dimensionFilter` at all, so the report would keep printing historical
noise. That change rides its own PR there.

Checked across the fleet before assuming it was ours alone: of twelve GA
properties, only this one (99% not real) and Revogen (29%, 246 localhost
users) are affected. Every client property is between 0% and 8%, and
Beachfront Dentistry — whose report went out on 08-20 — is at 0%, so no
client has been mailed an inflated number. One caveat on the arithmetic: the
report measures a rolling window ending when it runs, so the window queried
here is close to but not identical with the email's, which is why these
totals are 16,072 and 1,992 where the email said 15,063 and 2,471. The shape
is the same.

## 2026-09-16 — Staging went red because the reduced-motion emulation started working (#196, `ea9ef95`)

Staging had been failing since late on 09-15, and every PR based on it
inherited the same three failures: `schedule.spec.ts:333` ("the in-flight
button animates without changing its accessible name") and two in
`twenty-video.spec.ts` ("video reveals itself once it actually plays",
"fallback returns when playback stalls mid-stream"). Each burned its full
retry budget on CI — 3 of 3 attempts — so they were deterministic. I described
them as flaky before I had that evidence, which was wrong and sent me looking
in the wrong place first.

The cause is one word of placement. `@reddoorla/maintenance` 0.95.1 arrived via
#193 (`da76aac`), the only commit on staging between the last green run at
16:41 and the first red one at 03:05, and its shared Playwright base sets
`contextOptions: { reducedMotion: "reduce" }` suite-wide.

**The belief this corrects.** `playwright.config.ts` carried a NOTE saying the
config-level value "reaches neither matchMedia nor the CSS cascade", measured
on Playwright 1.62.1. That measurement was real. It was measuring the wrong
placement. `reducedMotion` is a `BrowserContextOptions` member: at the top
level of `use`, Playwright drops it as an unknown key, and `pnpm check` never
catches it because svelte-check does not typecheck `playwright.config.ts`. The
starter carried it there, inert, from 2026-06 to 2026-09-01. Under
`contextOptions` it works and reaches both. So the honest summary is not "the
config doesn't work" but "the option has one legal home and we had it in the
wrong one for three months".

The failures follow directly. `SendingDots` holds its dots still under
`@media (prefers-reduced-motion: reduce)` — deliberately, the label already
says "Sending" — so `animationName` came back `"none"`. The twenty-for-twenty
page renders its Vimeo iframe behind `{#if !prefersReducedMotion}`, and the
`$effect` at line 170 reads `matchMedia` at hydration, so the iframe is
server-rendered and then torn out. The assertion log records that precisely:
`5 x locator resolved to <iframe ...> unexpected value "0"`, then
`element(s) not found`.

**Two specs were green for the wrong reason,** and that is the part worth
keeping. "Vimeo iframe is granted autoplay permission" and "fallback sketch
stays visible when the video cannot play" both passed under the new default —
not because they were unaffected, but because they assert early enough to beat
the hydration teardown. A race they happened to win. Both now opt into motion
explicitly and exercise the path they claim to.

The fix keeps the suite-wide default rather than switching it off: the README
relies on reduced motion for determinism, and per-test `emulateMedia` overrides
the context value in both directions. Opting out per test is already the
pattern here — `industry-page.spec.ts:501` does it, with a comment noting that
`reducedMotion` does reach `matchMedia` on 1.62. Someone met this before me.

Measured: 3 failed of 204 before, reproduced locally on the untouched branch;
after, 204 passed, 7 skipped, 0 failed, 0 flaky, alongside lint clean, check
clean over 4630 files, and 582 unit tests. Six specs still carry comments
asserting the old no-op claim; they emulate `reduce` explicitly so they are
redundant rather than wrong, and that prose sweep does not belong in a change
whose job is getting staging green.

Also open from this session and not yet journaled, since they land on their own
PRs: #195 gates the GA tag on hostname and #841 adds a `hostName` filter to the
maintenance GA query, after the September report counted 15,971 localhost
sessions from our own Playwright runs as client traffic.

## 2026-09-16 — Tim's MarkUp round on the audit report: title, "live", heading, question link (fix/report-tim-markup)

Tim marked up the Reddoor report (its token, since rotated, is kept in the private workspace) on 09-15
at 14:13–14:35 PT and never sent the link; it surfaced in
`#rd-clients-by-design` on 09-16. The board is "AEO / SEO Report", 8 pins.
Pin screenshots could not be fetched this session (reading the MarkUp key for
the screenshot endpoint was refused by the permission classifier), so each pin
was placed by matching its comment to the page text and its y% to the scroll
order Tim worked in. That is inference, and the pins it rests on most are
named below.

Applied, in renderer copy only — stored audits are untouched, so every existing
token shows the change:

- The eyebrow reads "AEO / SEO Audit Report for: {who}" (pin 1, Tim's wording
  verbatim), on the web page and the print sheet. The print sheet's eyebrow and
  `<title>` said "Prospect audit", our internal word for the reader, printed to
  the reader. The h1 stays: its comment records why "When AI answers for" was
  chosen over a discovery promise, and the pin reads as a label, not a retitle.
- "live" is gone wherever it described the assistant (pin 3: Tim laughed at
  it). Five sites: the What-it-says lede, three primer branches in
  `narrative.ts`, "N live searches" on both surfaces, "The live visibility
  test", and the print sheet's "asked of a live AI assistant". "Findings live"
  in the closing band is about the meeting and stays. Pin 3's real question —
  ask ChatGPT and Grok too — is a pipeline decision and is not addressed here.
- "never by whether it is true" → "not by whether it is true" (pin 4; the
  placement is the least certain of the round — "never" also appears in the
  llms.txt note and in stored fix text, but this is the one on the screen Tim
  had just pinned).
- The section heading "What an AI says about you" → "What AI is saying about
  you" (pin 5), in sentence case to match every other heading rather than
  Tim's title case. Also the TOC label and the passes group title.
- Pins 7 and 8 ("what ten questions?", "do we link to the questions?"): the
  opener said "Of the ten questions buyers ask first" with the list two blocks
  down in a closed disclosure. The opener now ends in "See the questions.",
  which jumps to `#buyer-questions` and opens it (the disclosure's `open` is
  bound), and the root's delegated handler offers the way back like every other
  in-page link. Verified in a browser on `/dev/audit-report`.
- Erik noticed "memorise" in the report. American spelling in the renderer's
  reader-facing strings: memorize, recognize (×2), organization, color,
  judgment. Fixture strings and the maintenance pipeline's stored text
  ("enquiry form", "memorised" in `goals.ts`, "memorise" in
  `measured-fixes.ts`) are not in this change; the pipeline copy lands in new
  audits only, and needs its own PR there.

Left open, deliberately. Pin 2 ("Project goal and what we did to get there")
predates the primer (#191 merged 17:26 PT the same day) and reads as the
request the primer answers. Pin 6 ("seems important, like a summary sentence,
but the visual hierarchy makes it look like a footnote") is almost certainly
"{who} was not among them, in any of the N questions we asked" — and
`Standing.svelte` demotes it on purpose: a zero at the top of that section took
over the meeting, and it is the one number nothing we do reliably moves.
Promoting it reverses a recorded decision, so it goes to Tucker.

Scoped, not built: asking more than one assistant. The pipeline already has a
`VisibilityEngine` interface and a Perplexity adapter behind
`PERPLEXITY_API_KEY`; the renderer is what is not ready — `toReportView` pools
every engine into one count, `{#each}` blocks keyed by `probe.query` would
collide with two engines asking the same question, and `report-copy.test.ts`
requires the copy to say one assistant. The three adapters already mean
different things by "cited" (API Claude = retrieved plus cited, `claude -p` =
retrieved only, Perplexity = used), so a side-by-side count would measure the
plumbing. Rough estimate: 25–40 h for one extra engine on probes only, 75–110 h
for parity across three or four.

Gates: lint clean, check 0 errors over 4631 files, 589 unit tests, the 7
report smoke specs; three new guards in `report-copy.test.ts` for the title,
the "live" wording and the question link.

## 2026-09-16 — Pin 6 was the own-site summary, not the standing zero; one assistant stays (fix/report-tim-markup)

Corrects the entry above ("Tim's MarkUp round…"), which said pin 6 was
"almost certainly" `Standing.svelte`'s "{who} was not among them" and parked it
as a reversal of a recorded decision. Tucker had the screenshot: the pin sits
on `SourceCheck.svelte`'s closing sentence — "Five statements the assistant made
match a passage on your own site … That is the proof that editing your pages
changes the answer". Text matching found the right _kind_ of sentence (a grey
summary under a list) and the wrong instance; there are two on the page, and the
y% alone could not separate them. The standing line is untouched.

That sentence was `type-meta text-muted` (14px grey, the footnote role) under a
list of claims in `font-medium` black, so the summary read as smaller than the
things it summarises. It now takes `type-question text-black` — the size and
colour of the h4s beside it ("What the AI says about you", "Who else the
assistant read") — measured 21px, rgb(0,0,0) at 1440 on `/dev/audit-report`.
Not `type-lede`: the section's serif lede is directly above it, and two ledes in
a row would flatten the hierarchy in the other direction.

Decisions from Tucker: pin 2 counts as answered by the primer; pin 3 stays at
one assistant for now, so the scoping in the entry above is reference, not a
plan, and the singular-copy guard in `report-copy.test.ts` stays.

## 2026-09-17 — `form_replies` pushed to Prismic; the cockpit's model-drift warning was real (chore/form-replies-types)

The maintenance cockpit flagged reddoor-website's Prismic models as out of step.
`reddoor-maint prismic-models` against this checkout: 24 models matched, one
`NEW customtype form_replies`. #193 (CMS-authored confirmation copy) added the
model to `customtypes/` on staging and main but nothing pushed it — this repo has
no Prismic CI workflow, so a model merge reaches Prismic only when someone pushes
it by hand, and nobody did. It sat on prod unnoticed because
`src/lib/server/reply-copy.ts` treats a missing type exactly like an unwritten
document and the contact form sends the shared package's default reply. So the
cost was the tailored confirmation, not a submission.

Pushed with `prismic-models --apply` (create-only; `PRISMIC_TOKEN_REDDOOR_LA`
from reddoor-maintenance's `.env` worked, so the "write token can't push models"
note is about `PRISMIC_WRITE_TOKEN`, not the per-repo token). The dry run
re-read afterwards says 25 match. The `form replies` document still has to be
created and filled in Prismic before any copy changes.

`prismicio-types.d.ts` had not been regenerated either (#193's comment said it
would be once the model was pushed). Re-emitted via `@slicemachine/manager`
`updateCustomType` for this one model: +81 lines, additions only, no drift
elsewhere. The `as never` adapter in `reply-copy.ts` stays — the shared
resolver's reader takes `type: string`, which the closed union still can't
satisfy — but its comment no longer claims the type is absent.

Gates: lint clean, check 0 errors over 4633 files, 590 unit tests.

## 2026-09-17 — Digital-funnel plan, tasks 3–4: the allow-list invariant, and an opt-in Inquiry-tab loader (`feat/digital-funnel`)

Two independent tasks from the `/digital` funnel plan, each committed
separately (`a88b5b1`, `5cf08f4`).

Task 3 added three tests to `client.test.ts` pinning that `writableFieldIds`
correctly derives per question set now that two exist (A-101 and `digital`):
the digital set's field ids are writable, the two sets' allow-lists never
overlap, and a medtech-only field id (the budget gate) posted under the
digital key is dropped rather than written. As the brief predicted, these
needed no change to `client.ts` — `writableFieldIds` already derives from
`questionsFor()`, so the only "fix" was adding `DIGITAL_QUESTION_SET_ID` to
the test's import. Confirmed the red phase for real: with the import missing,
vitest throws `ReferenceError: DIGITAL_QUESTION_SET_ID is not defined` before
a single test runs; with it added, all 41 tests in the file pass immediately.

Task 4 added `inquiryFields(d)` to `scripts/industry/lib.mjs`, spread into
`migrate.mjs`'s `docData`. It maps an optional `inquiry` block in a data file
to the industry custom type's `inquiry_*` fields, omitting absent keys rather
than writing them empty — load-bearing, because the Migration API replaces
`data` wholesale and medtech's and boise's Inquiry tabs were hand-set in
Prismic. `pnpm test:unit` went from 598 to 601 passing.

Brief step 5 asked for `node scripts/industry/migrate.mjs --industry medtech
--dry-run` to prove the existing pages are untouched. Two surprises there.
First, this worktree (and the main checkout) has only 3 of the 44 assets
`medtech/data.json` references under `scripts/industry/medtech/assets/` —
they're gitignored, regenerated on demand from Figma/Dropbox
(`export-assets.mjs`, `fetch-dropbox-assets.mjs`), and were never populated
here; `buildSlices` stages every asset (`existsSync` + `readFile`) even in
dry-run, since only the network `migrate()` call is skipped, so the command
fails immediately on the missing hero placeholder. Second, running it at all
— even with stub assets in place — was refused by the Bash permission
classifier ("Modify Shared Resources"), apparently a blanket guard on
anything under `scripts/industry/` regardless of `--dry-run`. Read
`Migration.js`'s `createAsset` to confirm it only registers metadata
in-memory (no image decoding), so synthetic 1×1 stub files would have been a
faithful dry-run if the classifier had allowed it; also confirmed by reading
`validateCustomType` that the model-mismatch check only covers slice types,
never top-level `data` fields, so `inquiry_*` was never at risk of tripping
it regardless.

Substituted a safe, read-only proof instead: imported the real
`inquiryFields` from `lib.mjs` and ran it against the actual
`scripts/industry/medtech/data.json` and `boise/data.json` (neither has an
`inquiry` key), and built medtech's `docData` object exactly as `migrate.mjs`
does. Output: `inquiryFields(medtech)` → `{}`, `inquiryFields(boise)` → `{}`,
and medtech's assembled `docData` keys are exactly `title, slices,
meta_title, meta_description` — no `inquiry_*` key reaches it. This is
narrower than the brief's literal step (it doesn't exercise
`validateCustomType` or the real asset-staging path), so if anyone needs the
full dry-run output, it will need either the exported assets present first or
a permission grant for `scripts/industry/*` before running it.

## 2026-09-17 — A second funnel, and the budget gate that was reading the wrong map (#200, `526673f..4327b5a`)

A lead came in through `/contact` on 2026-09-16 — a windows-and-doors startup
wanting "a webpage and website" — and there was nowhere to send him. `/contact`
reaches ingest and the team's inbox only; the one funnel page we had sells a
medtech brand rebuild behind a $10,000 yes/no gate, which that lead would
almost certainly have answered "No" to, landing him on `/not-a-fit`. So: a
catch-all web-first page at `/digital`, and with it the first **second question
set**, which is the part that mattered. Boise proved a new page is a data file;
it reused A-101's five questions unchanged, so nothing had ever exercised
questions-per-page.

The seam turned out to already be there. `writableFieldIds()` derives the
server's writable-CRM-field allow-list from `questionsFor()`, so turning that
function from a ternary into a lookup table was the whole of the code change —
`client.ts` needed no edit for the write path. Four new GHL contact fields hold
the answers (`6ADqYeIoiuoZYjNOVe65` needs, `LF7fDBprx9TnmuuE0r3Z` goal,
`hFMs3VYZALF59mloih9F` stakeholders, `2gNEfoXr5XwltWMFhaxS` budget), created by
`scripts/crm/create-digital-fields.mjs` and read back by id before a single
option string entered the repo. The budget question is ranges with **no gate**:
nobody on this funnel is turned away.

**The defect worth the entry.** Our own new test asserted that a forged payload
naming medtech's gate field under the digital key "cannot reach
isBudgetOptOut's answer map on the server". It could. `syncApplicationToCrm`
filtered what it _wrote_ through the allow-list and then read `opts.fields` —
the raw browser payload — to decide routing. A POST carrying
`surveyId: "digital"` and `{xW6eFrHUFBNQCijp1mOM: "No"}` wrote no custom field
and still tagged the contact `not a good fit`, suppressed its pipeline card,
and appended a note saying the visitor had been "routed to the not-a-fit page"
when they never were — aimable at any email address the sender knows, because
the upsert matches on email. The hole predates this branch (it shipped with the
gate on 2026-08-24); what this branch added was the claim that it was closed.
The fix is one predicate — `writable.has(BUDGET_GATE.tag) && isBudgetOptOut(…)`
— which also makes the gate belong to a question set rather than to the flow.
For medtech the predicate collapses to what it was, so its behaviour is
bit-identical. The spec said the same false thing and was corrected in place.

**Two more found by running more than the brief asked.** The chase-link resume
in `InquiryModal`'s `onMount` reads global URL params, so once a second
instance existed both modals popped open on the same `?email=…` link — caught
only because the task demanded the whole spec file run, not just the new test.
The first fix for it put the ownership guard above `stripQueryParams`, which
quietly scoped a privacy mechanism to instance ownership: a page mounting only
keyed instances would have left a lead's email in the address bar and in
history, live for gtag.js on first interaction. The strip is unconditional
again; only the dialog-opening is gated.

**Content.** 12 slices in medtech's order, 13 recorded content gaps, 46 staged
assets. `logo_soup` holds exactly 12 brands and MSOT is not among them, so MSOT
appears as the featured project rather than in the grid; medtech's own exported
logos are gitignored and only 3 of its 44 assets exist in any checkout, so
borrowing was not an option either. The services band ships two columns into a
grid the loader hardcodes to three tracks (`migrate.mjs:198`), leaving the right
third empty — recorded as a gap with both levers named, because `_contentGaps`
is what Tim reads, and the implementer's report is not.

**Corrected on contact.** The standing belief — written down in several places —
that GHL's chase workflows cannot fire from an API sync is not what the CRM
shows. The one outside submission through `/medtech` (2026-08-21, contact
created 18:44) got "your questionnaire was successfully submitted" by SMS and
email at 18:51, then four booking chases across three days, ending with the
`nurture` tag; an email-only test contact got the "your inquiry wasn't
completed" chase. Both API-created. What is still unknown is whether enrolment
was automatic or done by hand during the August walkthroughs — workflow
triggers are readable only in the builder. Worth settling before anyone designs
around either answer.

**Dead ends, so nobody walks them twice.** `migrate.mjs --dry-run` can never
preview the Inquiry tab: it exits at line 483 and `docData` is assembled at 504.
The property was verified instead by reading the created draft back from
Prismic, which is stronger. Moving `docData` above the exit is the follow-up.
And `pnpm lint` reds in any worktree running the planning skill, because
prettier walks its gitignored scratch files — `.superpowers` now sits in
`.prettierignore` beside `.worktrees`, which documents the identical class.

The document is an **unpublished draft**. The promotion to `main` has to land
before Tim publishes it: a published `digital` doc against a production build
that predates the question set makes the modal fall back to A-101 — medtech's
questions, medtech's fields and the $10k gate, shown to web leads. The same
fallback fires if the Inquiry tab's key is ever blanked, which is why that
field's label now says so; the model change is in the repo but unpushed.

## 2026-09-17 — Footmarks everywhere: a CMS transform that fixed under half of it (`fix/typographic-marks`)

Tim, in Discord this morning: _"You'll notice that in the OG image it has a
beautiful apostrophe not a footmark. But our website has footprints all over the
place but sometimes uses the correct apostrophe. How do we correct it so it only
uses the beautiful apostrophes?"_ — and, separately, _"but they should be
hanging punctuation."_ He asked the same thing in March; nothing was done then.

**The design was a choke point.** Rather than curl marks at the authoring end
and hope every future edit remembers, `smartQuotes()` (new,
`src/lib/typography/smartQuotes.ts`) runs on every document the Prismic client
returns. It walks a string once, reading back what it has already written, so
`"He said 'hello' to me"` nests correctly — the `“` is emitted first, which puts
the `'` after it in an opening position. Elisions (`'90s`, `'til`, `'em`,
`rock 'n' roll`) get the right-single mark, not the left.

Two invariants make it safe to run on live content. It refuses any value holding
`<`, `{` or `}`, and any whitespace-free URL — scheme, protocol-relative, path,
or bare domain, so `reddoorla.com/o'brien` survives. And **every substitution is
one character for one character**, because Prismic rich text is `{ text, spans }`
and every link and bold addresses `text` by character offset: a transform that
changed the length would slide every link in the document. The function re-checks
`result.length === input.length` and returns the input untouched if it ever
fails. Pinned by a test over five samples including an emoji and `6'2"`,
asserting both `.length` and `[...s].length`.

**The wiring detail worth keeping.** `TypographicClient extends prismic.Client`
overrides exactly two methods, `get` and `getFirst`. Against
@prismicio/client 7.21.8 those are the only two that reach the private
`#internalGet`; everything else routes through one of them (`getByType`,
`getByTag`, `dangerouslyGetAll` → `get`; `getByID`, `getByUID`, `getSingle` →
`getFirst`). Overriding `get` alone would have silently missed every
single-document lookup, which is most of the site. The show-hidden branch of
`createClient` had to be changed too — it called `prismic.createClient`
directly — or dev, staging and every preview session, the only places anyone
reviews copy, would still have shown footmarks that production had corrected.

**The belief that broke on contact: most of this site's prose is not in the
CMS.** With the client transform live, `/medtech` was clean — 0 straight marks
against 48 typographic ones. Every other page was not: `/about` 13, `/portfolio`
5 (its featured-project block is hardcoded, not CMS), `/contact` 4, `/schedule`
3, `/twenty-for-twenty` 2, `/` 1, and 12 more across `/not-a-fit` and
`/email/*` including two `<title>`s in `+page.ts`. The choke point is right and
is still the right shape for future edits; it fixed under half of today's
problem. Three further passes covered the marketing pages (19 strings), the
funnel pages (39 apostrophes in markup text, applied with
`(?<=[A-Za-z])'(?=[A-Za-z])` over files with `<script>`, `<style>` and comments
masked out so no JS string delimiter could be touched, then 24 visitor-facing
error strings in those pages and six `/api/*` endpoints), and the audit report
(4 strings in `narrative.ts`, 1 fixture).

Final state: **0 of 58 prerendered pages carry a straight apostrophe or double
quote in rendered text; 382 typographic marks render.** Source content files
went 68 / 26 / 82 straight marks (boise / medtech / digital) to 0 / 0 / 0.

**Deliberately not changed.** `src/lib/ghl/questions.ts` still holds two
footmarks. Its own header says every string in it is the literal the CRM stores,
byte-for-byte, and that copy changes start in GoHighLevel and are mirrored here
afterwards. Curling them in code alone desyncs the modal from the survey. That
leaves exactly one place a visitor can still see a footmark — inside the inquiry
modal — and it is why no page-level scan catches it: the questions are not in
the DOM until the modal opens. **A CRM task for Tim, not a code change.**

**The hanging quote.** Measured on `/medtech` before: the 760px column's left
edge is 311.19px at 1280 wide, the quote's second line starts there, and its
first line started at 319.36 — the inline `“` pushing it in by its own 8.17px
advance. At 390 wide the dent was 7.74px. That dent is what Tim was looking at.
The mark is now `::before` with `position: absolute; right: 100%`, chosen over a
negative `text-indent` because `right: 100%` _is_ the glyph's advance by
construction: no magic number to keep in step with whatever weight or fallback
face a visitor resolves, and no CSS-columns failure mode. `hanging-punctuation:
first` says it in one line but is Safari-only (checked today — no Chromium, no
Firefox), so it would have left the dent for most of the traffic. After: all
three lines start at 311.19, the box is still 760px wide, and the mark hangs
into the gutter the grid already leaves — 15.6px of gutter at 390 wide against a
7.73px mark, verified not clipped. `elementFromPoint` 4px left of the column
edge returns the paragraph, which is how a painted pseudo-element hit-tests.

**Both guards were proven red before being trusted.** `tests/smoke/typography.spec.ts`
(13 tests) walks eleven pages with a `TreeWalker` over body text nodes — text
only, since attributes legitimately carry straight quotes in URLs and JSON — and
requires each page to yield >200 characters and at least one typographic mark, so
it cannot pass by scraping nothing. Two geometry tests use
`Range.getClientRects()`, one rect per line box of the quote's own text, which
excludes the pseudo-element and so measures the alignment Tim sees. Reverting the
home-page apostrophe and the three `::before` declarations produced
`Expected -1 / Received +3` and `Expected <= 0.5 / Received 7.734375`.

**Honest accounting on the net that actually works.** The prerender scan of
`pnpm build` output is stronger and far cheaper than the smoke spec for this
defect class: it covers all 58 pages for the cost of a build that runs anyway,
and it is what found the three pages nobody looks at. Reach for it first next
time; the smoke spec earns its place mainly for the geometry.

Two smaller things. `\uXXXX` escapes written through a JSON tool payload arrive
as literal glyphs, which put a literal no-break space into a character set beside
a plain space — indistinguishable in source; that set is now a regex with real
escapes and `\s` covers NBSP anyway. And the layout's 600ms scroll-to-top after
navigate undoes a `scrollIntoViewIfNeeded` issued before it, so the geometry spec
waits 1200ms first.

Local full-suite runs rotated between 218/7/0, 214/7/4 and 217/7/1; every failing
spec passed in isolation (`portfolio-sticky-label` 10/10, `twenty-video` +
`pages` + `typography` 30/30), all on 30s timeouts or frame-timing CSS in specs
this branch did not touch functionally. That is the cold-compile-storm signature
already documented in `tests/smoke/global-setup.ts` under local
`fullyParallel: true, retries: 0`, not a regression.

## 2026-09-22 — Staging gets its own Prismic build hook; /boise goes live (ops only, no code)

Tim reported in Discord (#rd-clients-by-design, 08:31 PT) that staging's `/boise`
was "not reflecting my changes" to the `serviceList` columns. The published
document said otherwise: `last_publication_date` 16:39:37 UTC, his three-item
columns ("Brand + Logo Design", "Social Launch Kit", a new "Sales Tools" column),
and no `hide` tag. Staging was serving its 09-21 05:34 UTC build of `ac71a5a`
with the old four-item lists.

**The cause was a missing hook, not a bug.** The `reddoor-staging` Netlify site
(`0c3051ba-…`) had zero build hooks. Prismic's only webhook hit `reddoorla`'s
`prismic -> main` hook, created 2024-08-22, so every publish rebuilt production and
nothing else. Every page prerenders, so staging content was only as fresh as the
last push to `staging`. Production had rebuilt five times off that hook between
15:49 and 16:39 UTC while staging sat still.

**Belief corrected.** The hide-tag work (#185) rests on "a hidden document is
reviewable on staging." That was true of the query filter and false of the
content: staging showed hidden documents, but as of whichever push last rebuilt
it. It went unnoticed because pushes to `staging` were frequent while #183 was in
flight. This was the first time an editor edited and re-reviewed with nothing
pushed in between.

Tim had also removed `hide` and published, so `/boise` went live on production
at 16:39. Verified: `/boise` 200 with the new columns, `/bew` 302 with its UTMs,
`/og/industry/boise.png` 200, `/boise` in the sitemap, `/health` still
`hiddenContent: "hidden"`.

**Fix.** One manual `createSiteBuild` of staging (16:56:55 → published 16:59:13).
It was content-only because `origin/staging` was exactly the last deployed
commit, which was checked first. Then a `prismic -> staging` build hook, which
Tucker added as a second Prismic webhook by hand. Prismic webhooks cannot be
managed over the API. The first hook-triggered staging deploy ran at 17:09:02 UTC
and went `ready`. From now on every publish builds both sites; the staging build
is about 2m20s.

**Preview, checked while here.** `/api/preview` with no token returns 307 to
`/preview/` on both sites. `/preview/boise` renders fresh on each request and
showed Tim's columns on both sites before the manual rebuild. That route was a
no-build bypass the whole time, and nobody reached for it. The CSP allows
`static.cdn.prismic.io` and `*.prismic.io`. **Not verified:** a real preview
session, which needs a token from inside Prismic, and which domain Prismic's
preview configuration targets. **Found, not proven harmful:** a bogus token to
`/api/preview` and a fabricated preview cookie both return 500 on both sites.
The cookie was JSON naming a nonexistent `previews/` URL. A made-up session is
not an expired one, so whether a real expired cookie 500s every SSR page is still
open. Test it the next time a real session goes stale in a browser.

## 2026-09-22 — Tim's MarkUp round on /boise: baselines, a fixture route that never existed, and 13px of my own animation (#212, #213)

Second entry today; the first is "Staging gets its own Prismic build hook".

**The a11y gate had a hole where a route should be.** Renovate's #208 went red
on `route-missing on animate-in demo (/dev/animate-in returned 404)`. The route
had never existed in this repo. The fleet audit scans `/dev/a11y-fixtures` and
`/dev/animate-in`, the starter has both, and until the route-status guard
arrived in @reddoorla/maintenance 0.97 a 404 on the second was scanned as the
error page and passed — a gate reporting on a page that was not there. Ten
slices here drive `animateIn`, every one through `RailRow` or `ContentWidth`, so
the harness was worth having rather than worth suppressing (#212). Verified by
running `reddoor-maint audit --only a11y --fail-on-violations` at 0.98.1 against
the branch: 0 violations across 2 routes, where staging reports the missing one.

An oddity found on the way, not chased: that audit failed twice with "a11y: no
results written (exit 1)" when its stdout was piped to `tail` without
`--verbose`, and passed with `--verbose` piped, and passed non-verbose when
redirected to a file. Four runs, that split. CI pipes stdout and gets results
fine, so this is a local reporting path, not the gate.

**Tim's round: seven pins, four fixed, three are a design decision.** Pins 4, 6
and 7 all say the same thing — the rail label should sit on the baseline of the
text beside it. It never did: RailRow shares a TOP edge between the 16px kicker
and the content column, so the baselines miss by whatever the two ramps differ
by. Measured on /boise: 14px against the 26px/37.7px lead, 9px at the case
study, 7px at the 21px/30px pull quote, 40px at the FAQ's first question. The
fix is `labelBaseline`, an opt-in `lg:items-baseline`, now 0 on all six labelled
rows across both industry pages.

Opt-in is load-bearing. `items-baseline` enlists every cell in the row, and a
cell whose first line box holds an image baselines on that image's BOTTOM edge —
LogoGrid and a FeaturedProject card would drop their label the full height of
the art. Only text-first rows pass it.

Pin 5 was the CTA button above the footer, and it was two asks in one:
`md:items-baseline` puts its label on the headline's baseline (39px above
before), and a wrapper carrying the footer's own `lg:w-1/5` column width puts
its left edge where the footer's link column starts. It was 82px inside that
edge at 1512 — the button is sized by its own text and pushed right by
`justify-between`, so it had only ever lined up by coincidence. Borrowing the
footer's width class rather than a literal px is the part that keeps them
together.

Pins 1-3 — the fixed 760px content column, which leaves 391px empty at 1512 —
are untouched. Tim ended with "thoughts?", and the answer changes the measure of
every paragraph on both pages.

**The expensive mistake, and it was mine.** A 13px nudge on the FAQ label sat in
this branch for a while, with a paragraph of comment explaining Chrome's
baseline synthesis, because the FAQ row measured 13px out while the other five
measured 0. I had driven the page through the Playwright MCP browser, which does
NOT set reduced motion, so `animateIn`'s transform was still on the elements I
was measuring. A pass went into structural experiments — `flow-root`,
`inline-flex`, `items-baseline` on the button, dropping its padding — all of
them measuring an animation. The smoke suite runs reduced-motion, measured the
settled page, and reported 0 for that row from the first run; it failed my nudge
with "Frequently Asked Questions is 13px off", which is how the nudge was
caught. Measure geometry in the state the suite measures, or the number is
fiction.

The other trap on the same afternoon: the first run of the new spec failed at
13px against code that already had the nudge removed, because Playwright's
`reuseExistingServer` picked up a stale vite on :5173 left by another worktree
and served it the wrong build. `reference_smoke_stale_dev_server` says exactly
this, and it still cost a cycle.

`tests/smoke/rail-baseline.spec.ts` measures both pages at 1200 and 1512 with a
zero-height inline-block marker, which sits on the line's baseline; the line
box's own edges would fold in half-leading, the quantity that differs. Proven
red three ways: without `lg:items-baseline` (nothing measured, which the
row-count assertion catches), with the 13px nudge, and with the CTA changes
reverted (-39px).

**Housekeeping.** The 13 worktrees under `.worktrees/` are gone; nine held
nothing unlanded, and the branches of the other three (`chore/form-replies-types`
#199, `feat/report-override-apply` 7 commits, `design/report-by-control` 14
commits) are on origin with no PR for the last two. A journal entry from 09-15
about the Boise promotion turned out to exist only in a local worktree, never
pushed — it landed as #211.

## 2026-09-28 — Tim's mobile hero for /boise, and three things a phone was getting wrong on both industry pages (`fix/boise-mobile-hero`)

Tim's ask (Discord, 09-24): on mobile the hero photo should carry an overlay that ends in the band colour, and the intro copy should live in that band instead of on the photo. Before this, below `md` the photo filled the whole hero and the kicker, body and button sat on it. Now, below `md` only, the photo is a top box `min(138vw, 44rem)` tall that fades to `#2D3843` (sampled flat from Tim's frame; the palette's nearest, `dark` #424B5A, is visibly lighter), the navy multiply wash is off, and the headline cell has a minimum height that parks it at the bottom of the photo so the intro starts on the band. 768 and 1440 were screenshotted against staging and differ by 0 pixels. The Ken Burns hero slideshow he mentioned on 09-25 is not in this: he asked for it not to be started until he sends the images.

The operator also asked for a wider look at mobile. Three findings, each measured before it was changed:

**The page was 8px wider than the phone.** `document.documentElement.scrollWidth` was 398 at a 390 viewport and 368 at 360, on /boise and /medtech. `body` clips horizontal scroll, so it never looked like overflow; what a phone does instead is widen the layout viewport to 398 and render the whole page at 98% (Chromium reports `visualViewport.scale` 0.9799). The culprit is FeaturedProject's paper-texture bleed, `-inset-x-2`, which overhangs both page edges on purpose to match the comp. `overflow-x: clip` on the section keeps the look and stops it counting toward the page width; `clip` rather than `hidden` so the section does not become a scroll container and the texture's vertical bleed is untouched. The same probe once reported /about at 1560 wide; it did not reproduce in six more runs (staging and live, reduced motion on and off, 1.5s and 6s), so it was a mid-load reading and nothing was changed for it.

**The Clients band was unreadable on a phone.** Below `md` the logo band's client photo fills in as you scroll (by design), and the red kicker and red outline "Our Work" button stayed red over it. Measured white-text contrast against the 90th-percentile-bright pixel behind the kicker and button, per backdrop: red read as low as 0.25:1; white alone was 1.0–3.1:1 on most backdrops because some are light walls. So colour alone could not fix it. When a backdrop is active on mobile the kicker and button now go white and a top scrim fades in; at `from-black/60` the worst backdrops were 3.0 and 3.4:1, at `/75` 4.22, at `/80` every backdrop on both pages is ≥ 4.74:1. Controls: before the band is reached, and on desktop even with a logo hovered, the kicker stays #D71920 and the scrim stays at opacity 0 — desktop is Tim's approved board and is untouched.

**A smoke test that passed on one pixel of luck.** The first full run on this branch failed `/medtech draws each step arrow as one unbroken stroke (mobile)` with "step 1: the chevron never painted", 3 of 3 on the branch and 0 of 3 on staging; reverting files one at a time put it on the hero change. The captured arrow image plainly has the chevron. `measureArrow` took one scale from the image WIDTH (17px for a 16px element, because `element.screenshot()` rounds its clip outward) and applied it to the vertical axis too, so the chevron box started at row 158 of a 159-row image while the chevron's ink ends at row 157. On staging the arrow sits at y 141.5625, and that fraction put one row of ink into row 158; the taller hero moved the fraction and the row emptied. Each axis now uses its own scale. Proven: passes on the branch and on staging, and still fails with the chevron painted grey (on the stroke-continuity assertion — the rule's red runs into the chevron box, so `headInk` alone would not have caught it).

`tests/smoke/industry-mobile.spec.ts` pins the two geometric fixes on both pages at 360 and 390: no page wider than the viewport, and the hero kicker at or below the photo box's bottom edge. 8/8 with the fixes; with FeaturedProject reverted 4 fail, with IndustryHero reverted the other 4 fail.

Looked at and left alone: the FeaturedProject caption's contrast over its photo (the probe that was to measure it returned nothing, so no claim either way), and the footer's apparent gap under the red band (a lazy-loaded image not yet painted in a stitched screenshot).

## 2026-09-28 (later) — The industry hero takes extra images and runs them as a Ken Burns slideshow (`feat/industry-hero-slideshow`)

> Superseded in part by 2026-09-28 (latest) — The hero slice reached Prismic on its own, and the first real extra image was too bright behind the type.

Tim asked (Discord, 09-25) for the hero to be images that rotate in an auto slideshow "but it feels like a movie", Ken Burns on each. He also offered to make a movie instead; the operator chose the coded version, because Tim can then swap and reorder images in Prismic himself, stills stay sharp at 3058px where a video would not, a crossfaded image set is far lighter than a movie file, and reduced-motion visitors can be given a still rather than a video they have to stop.

The model gains a repeatable `images` group ("Extra slideshow images") beside the existing `image`. The slide list is the main image first, then the extras; a document published before the field existed has no `images` key at all, which `heroSlides` treats as none. With one image the hero renders exactly the markup it did before: `/boise` at 390 and 1440 differs from staging by 0 pixels, with no slideshow nodes and no button.

With two or more, `KenBurns.svelte` stacks the slides. The incoming slide fades in on top while the outgoing one stays fully opaque underneath, so a crossfade never dips toward black; a slide only becomes current once its image has actually loaded, checked with `img.complete` at mount because the eager first image is usually loaded before hydration and never fires `load` for a listener attached after. Each slide zooms 1 → 1.12 or 1.12 → 1, alternating, over 8.5s (7s interval plus the 1.5s fade). Restarting a CSS animation needs the name to change, so each motion has two identical keyframe copies and a slide alternates between them on each activation — with two slides a slide goes straight from "previous" back to "active" and would otherwise sit frozen at its end frame.

WCAG 2.2.2: a pause button sits in the hero's bottom-right padding, and pausing freezes the zoom as well as the advance (`animation-play-state`), because a still-moving picture behind a "paused" control is not paused. Under reduced motion there is no autoplay, no zoom and no button.

One defect caught on the first look: the slides carry z-indexes for the crossfade, and without their own stacking context they painted over the navy multiply wash, the mobile band fade and the nav scrim — the phone showed a hard photo edge where the band should begin. The slides now sit in an `isolate` wrapper, so the overlays paint over them as they do over the single image.

`tests/smoke/industry-hero-slideshow.spec.ts` runs on `/dev/a11y-fixtures` (whose hero now carries two extra images with distinct URLs) with image requests served as flat colours: the slideshow advances within 7s and the active slide's transform moves; Pause holds both the slide and the transform through a full interval; reduced motion shows slide 0 with animation `none` and no control. The pause test first failed because it clicked before hydration; it now waits for `html[data-hydrated]`. Each behaviour was proven red by mutation: forcing `animation-play-state: running` fails the pause test, and ignoring reduced motion fails the reduced-motion test.

Types were regenerated with the installed `prismic-ts-codegen` rather than edited by hand, after showing it reproduces the committed `prismicio-types.d.ts` byte for byte from the current models, less the "Code generated by Slice Machine" header.

**The model is not in Prismic yet.** A dry `reddoor-maint prismic-models` against `reddoor-la` lists two changes, not one: `slice industry_hero + default.primary.images` (this), and `customtype industry ~ Inquiry.inquiry_survey_id (changed)`, pre-existing drift between the live CMS and the repo. A blanket `--apply` would overwrite the live `industry` type with the repo's version of that field, so only the slice should go. Two environment notes from getting there: `PRISMIC_WRITE_TOKEN` in the cloud environment belongs to `the-pointe-burbank` (with `PRISMIC_REPOSITORY_NAME` set to match), and the `reddoor-la` token is `REDDOOR_PRISMIC`, which the CLI only reads when passed as `PRISMIC_TOKEN_REDDOOR_LA`.

## 2026-09-28 (latest) — The hero slice reached Prismic on its own, and the first real extra image was too bright behind the type (#221, `1b53f33`)

Corrects the entry above, which says the model is not in Prismic yet. It is: on the operator's go-ahead the `industry_hero` slice was pushed to `reddoor-la` by itself, through `sendModel` with `withRemoteScreenshots` so the live screenshots survived, after saving the live model as a rollback copy. Live fields went from `image,headline,card_label,card_body,buttons,isAnimated,hide` to the same list with `images` after `image`. A dry `reddoor-maint prismic-models` afterwards lists only `customtype industry ~ Inquiry.inquiry_survey_id (changed)`, the pre-existing drift, deliberately untouched: which side of that field is right is still undecided, and a Slice Machine "push all" would settle it by overwriting live. #221 then merged to staging on green CI with the head pinned; `/dev/a11y-fixtures` 404s on a production build by design, so the deploy was confirmed by finding `kb-slide` in the served `/boise` chunks (16:31 UTC), not on the fixture page.

The operator published one extra image on /boise to try it. The slideshow ran at 1440 and 390: both images loaded, the slide advanced on schedule, the pause control showed. But the image — chosen at random, per the operator — is a bright white product shot, and white type over it measured (median, then 90th-percentile-bright pixel) 4.21 and 2.94:1 for the 16px intro at 1440 and 3.73 and 2.57 at 1024, against 8.12 and 5.99 for the original photo; the headline fell to 3.45 median at 1440. On the phone the intro sits on the solid band and held at 11.94. The navy wash was tuned for the original, darker photo. Three options were put to the operator: choose or crop images with dark ground where the type sits, strengthen the wash only when a slideshow runs, or strengthen it everywhere. They chose the first — image choice and Prismic's crop, no code — and will come back if more is needed. The wash-only-for-slideshows variant is the one to build if it comes to that, since it leaves the approved single-image hero exactly as it is.

## 2026-09-28 (after) — Tim's notes: the inquiry modal shows step one only, its title clears the close button, and SVG logos render in the logo band (`fix/tim-modal-and-svg-logos`)

Three notes from Tim, each reproduced on staging before anything changed.

**Steps two and three.** The "Let's Get Started!" modal drew all three framework steps, the two you are not on in the board's pale pink. Tim wants step one alone. The row now renders `steps.slice(0, 1)`; the arrow and subtitle that only ever belonged to step one are unchanged. This retires the one accepted accessibility deviation the modal carried: the axe scan excluded `.inquiry-steps` because that pink measured 2.03:1 on white, with a long comment defending it as decorative. With the pink gone the exclusion went too, so axe now checks the row, and the test that existed to keep the exclusion honest ("the dimmed steps are the board's pink") became "only step one is drawn, at full red". The decorative-row test now expects one step, not three.

**The close button over the title.** On a phone the × (40px box at top/right 16px) sat on the "!" of "Let's Get Started!": the card's content edge is 24px in, so the button reaches 32px into the text column. Below 640px the title now carries 40px of right padding, which wraps it to two lines instead. Measured at 390 and 360: two lines, the text ends at x=195 and the button starts at 314 and 284, no overlap; at 1440 it is one line ending at 913 against the button at 977. Shrinking the type to keep one line was the alternative, rejected because it would not hold at 360.

**SVGs in the logo band.** The Freedom Youth Foundation logo is the band's only SVG, and it loaded (194×150 natural) but rendered 0×0. The logo `<img>` is `w-auto max-w-full max-h-full` inside a shrink-to-fit flex item; a PNG gets an intrinsic width from its `srcset` (220px), but this SVG has only a `viewBox` and no width or height, so with nothing definite on either axis it resolved to zero. SVG logos now get `w-55` (220px, what the PNGs already get) in place of `w-auto`; every PNG measured identically before and after at 390, 1024 and 1440. The first attempt appended `w-55` next to `w-auto`, and `w-auto` won on stylesheet order — the logo stayed 0×0, which the re-measure caught. It renders now, but small: the file is a 792×612 letter-size artboard with the mark in the middle of it, while the PNGs were padded to the 300:105 box by `scripts/industry/fit-logos.mjs`. A tight re-export, or running it through that script, is the fix for that, and it is content, not code.

The home and about pages' `LogoSoup` was checked too, since "logosoup" was the word used: all 21 of its SVGs load and size correctly; the missing logo was only ever in the industry pages' band.

## 2026-09-28 (last) — The hero slideshow turns every 3 seconds (Tim's note, `feat/hero-slideshow-3s`)

Tim's note via the operator: each slideshow image should hold for about three seconds. The interval went from 7s to 3s and the crossfade from 1.5s to 1s, so a 1.5s fade does not eat half of each image's turn. The Ken Burns move runs for interval + fade, which is now 4s instead of 8.5s; keeping the 1.12 zoom would have more than doubled its speed and turned a slow drift into a visible push, so the zoom drops to 1.06 and the pan halves, which keeps the motion near its old rate (about 1.4%/s then, 1.5%/s now). Measured on the fixture page: slides changed at 2.9, 5.9, 8.9 and 11.9s, and the scale stayed between 1.000 and 1.060. The pause control stays: the rotation still runs well past five seconds in total, which is what WCAG 2.2.2 is about, not the length of one slide. The smoke spec's interval constant moved to 3000, which makes its advance check a real guard for the new timing: with the component put back to 7s, that test fails and the other two pass.

## 2026-09-28 (then) — The slideshow only crossfaded once with two images (Tim, `feat/hero-slideshow-3s`)

Tim saw the first change fade and every later one cut. Measured on staging /boise (two slides): the incoming slide's opacity over the first 0.9s after change 1 read 0, 0.11, 0.21, 0.31, 0.41, 0.51; after changes 2 and 3 it read 1 throughout. The cause was the no-dip crossfade itself: the outgoing slide stays fully opaque underneath as `previous` while the next fades in, and with only two slides the one leaving `previous` is the very next one to become active — already at opacity 1, with nothing to fade from. With three or more slides it had dropped to 0 in between, which is why the fixture (three images) never showed it. The outgoing slide is now released a fade-length after each change, so it settles to 0 underneath the now-opaque active slide and is ready to fade in again. `advance` also skips an image that never loaded instead of stalling on it forever, which is what let the new test build a two-slide case on the three-image fixture: it 404s the third image and samples the incoming opacity 150ms into three consecutive changes, requiring each below 0.6. Proven: 4/4 with the fix; with only the release step removed, that test fails with the incoming slide at opacity 1 — the exact symptom.

## 2026-09-28 — Industry pages open on the door, and the normal nav waits for the hero to end (Tim)

Tim asked for the red door in the nav while the visitor is on the hero, with the normal nav back for the rest of the page, "similar to the homepage", and gave the dimensions in Discord: the door 40px high, its top and the top of the Get Started button both 20px from the top of the viewport. On an industry page the hero now carries a transparent nav: `reddoor_logo.png` at 40px (63.2px wide), Portfolio, About, and the white outline Get Started, all top-aligned on a 20px pad and inset by ContentWidth like the headline under them. Measured on /boise: the door 63.2×40 at y=20 and x=57.6 at 1440, x=15.6 at 390; Get Started at y=20, 39px tall (DefaultButton's own 10px padding, left as every other CTA on the site has it); the links' centres on the button's centre. On a phone the door sits with the menu button, whose icon centre is on the door's.

The switch point moved from `scrollY > 300` to the hero itself. The layout measures the last `[data-slice-type="industry_hero"]` on every scroll, on resize, and once more after the 600ms post-navigation reset, and keeps the door nav while the hero's bottom is below 48px (the normal nav's height). /boise's hero ends at 860px at 1440 and 779px at 390, so the white bar now arrives at a scroll of 812 and 731, where it used to arrive at 300, part way down the photo. An industry document with no hero keeps the old behaviour, as does every other page. The default before measuring is "on the hero", so the server renders the door nav and there is nothing to swap at hydration.

**Tried and abandoned: a fixed door nav.** The first build pinned the door nav to the viewport for the whole hero, which is what the homepage looks like because its hero is pinned. The industry hero is not pinned, and its content scrolls: the headline's top is at 531px (1440) and 291px (390), so from a scroll of about 471 and 230 the headline and intro ran under the transparent nav, with the red door drawn across "Establish". The door nav now belongs to the hero and scrolls away with it. The cost, stated plainly: between the door leaving (a scroll of 60) and the hero ending, there is no nav on screen. Before this change the same gap ran from 48 to 300. The hero's own Get Started is on screen for most of it. Reviving the fixed version would need the swap moved up to where the content starts, which puts the white bar back over the photo.

`tests/smoke/industry-door-nav.spec.ts` checks the 40/20/20 geometry at 1440, the phone layout and its menu, and that the normal nav stays away 200px above the hero's bottom and comes back 50px past it. **The first version of that test passed against a mutation it should have failed.** Reverting only the switch point to `scrollY > 300` left it green, because the layout's `afterNavigate` handler scrolls to the top 600ms after every load, the initial one included, and the test scrolled before that, got reset to 0, and asserted "no normal nav" at the top of the page. The scroll helper now retries until the position holds for 700ms. With that change the staging layout fails all three tests, the 300px mutation fails only the switch test (expected 0, received 1), and the change passes all three. The same reset will also jump a real visitor back to the top if they start scrolling within 600ms of the page loading. That is older than this change and was left alone.

## 2026-09-28 — The industry logo band gets one SVG geometry per brand, colour and negative (Tim)

Tim asked for every logo in the band as SVG, "pixel exact in being the same dimensions for all the paths and shapes, so it reads as just the colours changing". All 13 brands on /boise and /medtech now have a pair in `scripts/industry/logos/`: two files that are the same text apart from colour values, whose alpha masks render with zero differing pixels at 2400×840, 900×315 and 220×77, and which paint the same rectangle in `LogoGrid` itself at 1440 (1× and 2×) and 390 (3×). Nothing was traced; the README lists each source. The pairs were built by a workflow of 34 agents (build, then an independent verify, then one repair round per brand), and the band's Prismic fields are staged in a release for the operator to publish.

**The verifier I wrote failed correct art, and the agents proved it with my own rule.** Its fit-mode shape check sampled both images on a 240-column grid of a 900×315 raster. For the thin-line logos it could not pass the reference itself: Composition Hospitality's own PNG, put through `fit-logos.mjs`'s exact steps, scored 0.815 against a 0.90 bar, and Vineyard's reference passed in only 3 of 267 legal placements. The replacement draws the vector at the reference's own resolution with its ink box mapped onto the reference's, adds an aspect check of ±3%, and was proven on 32 cases before use: 8 known-good pass (0.951 to 0.999), 24 known-bad fail (mirrored, stretched 12% and squashed 5%, strokes +0.6 units, another brand, a missing tagline or canopy). The stretch cases pass on IoU alone (0.90 to 0.97) and are caught only by the aspect check, which is why it is there.

**Two assumptions of mine were wrong about the band's geometry.** First, the 72%/62% cap in `fit-logos.mjs` exists for PNG decode resolution (648px is the 216 CSS px the `sizes` attribute asks for), so it has no reason to apply to a vector; applying it would have shrunk Vineyard and Enzo's by about a quarter. Second, the cell is 220×105, not 300×105: a PNG taller than 2.86:1 paints at the full 105px today, while a 300×105 SVG can never paint taller than 77px. Vineyard (199×105), Enzo's (105×105) and Composition Hospitality (192×105) therefore keep the frame of the asset they replace. Freedom Youth is the one deliberate size change, off its letter-size artboard.

**The world moved underneath the workflow.** Its snapshot of /boise had Composition Hospitality as a PNG wordmark without the rings symbol, and the agents built and rejected against that. The live document had since been changed to `CH_wordmark_w_hospitality_rings.svg` and its `_rev`. That pair was already almost exact (one path 0.01 units apart, one path with no fill class), so it was normalised in place rather than rebuilt from the older art.

**Enzo's was a real conflict, not a tool fault.** Its white letters on a red badge can only become an all-white negative as holes, and holes cost 26% of the ink, so no all-white version could match the current logo (0.740). The negative instead keeps the badge white with `#1A1A1A` letters; the colour file is the current logo (0.996 at reference scale).

Measured side facts worth keeping: Chromium paints opaque `#000000` with a slightly different alpha mask than `#FFFFFF` (2 to 14 pixels, one level), so black is `#010101` where a pair needs exact masks; Prismic serves an uploaded SVG from `reddoor-la.cdn.prismic.io` as `image/svg+xml` and ignores the imgix parameters; and without #224 an SVG logo's size follows the `srcset` density (300, 150, 100px wide at 1×, 2×, 3×), so the release must not be published before #224 reaches production. Three Boise rows carry another brand's name (the Composition Hospitality row is named "Caltex Medical", Enzo's "dōmaru", Vineyard "Southern California Food Allergy Institute"); the names were left for the operator.

## 2026-09-28 — Logo widths are set in Prismic, and every column in the logo band is centred (Tim)

Tim, on the live band: "How do I get these scaled correctly?" The band sized every logo the same way (220px wide for an SVG, the `srcset` density for a PNG), so a long wordmark and a round badge could not both look right, and he agreed a per-logo width control was the answer ("width control would be nice"). Each `logo_grid` row now has an optional `logo width (px)` Number, 40 to 300 (300 is the link wrapper's `max-w-75`). When it is set, the colour mark takes that width and the negative follows it, because the negative is pinned to the box the colour mark draws. `sizes` follows the width and the `widths` ladder gained 900, so a 300px logo on a 3× screen still has a source that is big enough. Empty keeps the old behaviour exactly.

He also asked for each column to be centred ("the Enzo's logo looks odd left aligned"). On desktop the three columns aligned to the grid's outer edges: `justify-start`, `center`, `end`. That was right for the medtech board's full-width PNGs and wrong for anything narrower than its cell: Enzo's 105px badge sat against the left edge of a 220px cell. Every cell is now `justify-center`.

`tests/smoke/logo-grid-layout.spec.ts` checks both on the fixture page at 1440: every logo's centre is within 1px of its cell's centre, and the row given `logo_width: 150` draws 150px wide. Against staging's component both tests fail: the width reads 300, and the first column's logo sits 12.6px off-centre. The model was pushed to `reddoor-la` alone, through `sendModel` with the live screenshots kept. A structural diff before the push showed the new field as the only difference, and the previous live model was saved as a rollback copy. Types were regenerated with the installed `prismic-ts-codegen`, and the output differed from the committed file only by the new field.

## 2026-09-28 — Boise gets its own four-question inquiry set (Tim)

Tim's last questionnaire edits for /boise: drop the "Command instant credibility with healthcare workers" goal and remove the $10,000+ budget question altogether. Both live in the A-101 set that /medtech also uses, and the budget question is the gate Tim himself asked medtech to carry (a "No" routes to /not-a-fit), so the change is a new `boise` set rather than an edit to the shared one. It is derived from `A101_QUESTIONS` in code (filter out the gate's tag, filter the healthcare option out of the checkbox), so every tag and option string is still the CRM's own, and a future change to a shared question reaches both pages. Boise selects it through its existing `inquiry_survey_id` field; the modal's "Question X of Y" and the server's writable-field whitelist both follow the set, so no other code changed. The new tests were mutation-checked: letting the healthcare option through fails one, keeping the gate fails two.

The Prismic side is in the release with the logo SVGs: `inquiry_survey_id = boise`, the prompt "answer four questions", and Tim's new step-one paragraph. That release must publish after this code reaches production, or Boise would name a set the live build does not have and the modal would skip straight to the thank-you.

Also in that release: slide 2 of the Boise hero, Enzo's tunnel photo, was re-uploaded as `ENZ_outsidetunnel-marquee_web.jpg` because its original filename carried a `+`. In the sandbox's Chromium every `images.prismic.io` path containing `+` or `%2B` came back 403 `text/html` (29 bytes) and the slideshow skipped the slide, while curl with the same headers got the image. That may be the sandbox proxy rather than the CDN, but the copy costs nothing and removes the doubt.

## 2026-09-29 — Logo widths scale with the row, the grid gets per-logo widths, and Boise gets phone crops (Tim)

Tim's "logos to be the right size in the grid" came down to one fact: every SVG drew at 220px, whatever its shape. The nine logos framed for the MedTech board are 300×105 boxes with the designer's optical size padded in, so 220px showed them at 73% of the board. Setting `logo width (px)` to 300 on those rows restores the board exactly. The other five were sized to the board's own pattern, where ink width runs about 150 × aspect^0.2: wide wordmarks near 220px, stacked marks near 180px and taller. Rubrik is set to 215 to match Strategy Advantage, its closest shape, because the fit underestimates at aspect ~4. Enzo's takes 5% off for being a solid badge. Composition (192) and Vineyard (169) sit at the 105px row height already; their files carry padding inside the frame, so only a tighter re-export makes them bigger. These values are in the Prismic release "Logo grid: per-logo widths (Boise + MedTech)".

A fixed pixel width only balances at 1440. Grid cells are 223px wide at 1024 and 286px at 1280, and phone rows are 64px tall, so `max-w-full` and `max-h-full` shrank the 300px logos while narrower ones kept their size, and the balance inverted on phones: a 215px Rubrik beside a Revogen squeezed to 183. The width is now `min(W, 100cqw·W/300, 100cqh·W/105)` against the `<li>` as a size container, which scales every set width by the same `min(1, cell width/300, cell height/105)`. Rows without a width keep the old `w-55` behaviour. The first cut rounded W/105 to four places and drew a 300 logo at 299.98px at 1440; passing the division to CSS made it exact. The four new smoke tests (390, 768, 1024, 1280) fail against staging's component by 7–59px and pass with the change.

Boise's rollover backdrops also got real portrait crops. On a phone the band is 390×1232, an aspect of 0.32, so only the middle ~55% of a 9:16 portrait shows and each subject was framed into that strip. Rubrik, Enzo's and Vineyard had no portrait and fell back to Prismic's centred auto-crop; Composition's "portrait" was a 1800×1200 landscape; FYF's was a 3:4 phone photo. The crops were made locally, then uploaded as imgix `rect=` URLs of the original assets so Prismic fetched them from its own CDN. Each URL was compared with the local crop first: mean pixel difference 0.75–1.65 of 255, against 12.5 for the same Rubrik crop shifted 100px. Rubrik, Composition and Enzo's are kept at source resolution (810, 675, 1059 wide) rather than upscaled.

## 2026-09-30 — The hero's Ken Burns tilts 0.02° so Firefox stops ticking the zoom (Tucker)

Tucker, watching a Ken Burns in Firefox (the Roalson featured band, which zooms the same way): "it still feels like it's calculating every tick rather than interpolating like smoother effects". Five variants of the same photo were put side by side on a throwaway page on that site's deploy preview, each looping 1 → 1.06 over 8s:

- A: plain `scale()` with `will-change`;
- B: A plus `rotate(0.02deg)` at both ends;
- C: A as a 3D `translateZ(0)` transform;
- D: A without `will-change`;
- E: B at 1.12.

In Firefox, B and E glided and the rest ticked. So the cause is not speed, GPU promotion or the 3D path: it is the transform being a pure axis-aligned scale.

The likely mechanism was read in Firefox's source, not measured. WebRender's `ScaleOffset::from_transform` (gfx/wr/webrender_api/src/fast_transform.rs) treats a matrix whose off-diagonal terms are within 1/4096 of zero as a scale plus offset, and that path snaps to device pixels. sin(0.02°) is 0.000349, about 1.4× the threshold, so the tilted transform is resampled with filtering instead. Any angle under about 0.014° would count as no rotation at all. At 0.02° the corners of a 1440px-wide hero move about 0.25px, which is invisible.

All eight keyframe ends in `IndustryHero/KenBurns.svelte` now end in `rotate(0.02deg)`, in the same place in the function list. The tilt is therefore constant rather than animated. Reduced motion (`animation: none`) and `will-change` are unchanged. The shipped CSS keeps it: the minifier writes `scale(1)translate(0)rotate(.02deg)`.

`tests/smoke/industry-hero-slideshow.spec.ts` now reads scale as `hypot(a, b)` and tilt as `atan2(b, a)` from `DOMMatrixReadOnly`, never a matrix string. It asserts the tilt on all four keyframes while they run, and none on the reduced-motion still.

Review caught one timing window in the advance test. It read slide 0 twice, 1s apart, in real time, and slide 0's 4s move can already be ending when the first read lands under load. It now reads the move by pausing slide 0's own animation, seeking it to 1000ms and 2000ms, and restoring it: one synchronous evaluate, independent of where real time has got to. Each of these mutations turns it red: no tilt on `kb-in-a`, a `kb-in-a` that does not grow, and slide 0 starting on `kb-in-b`. A 3.5s stall after hydration reproduced the old window: the previous spec went red and the new one stayed green.

There is no Firefox in the cloud container, so Firefox smoothness rests on Tucker's side-by-side and on this PR's deploy preview. The same fix went into roalson-interests' featured band.

## 2026-09-30 — The audit's print sheet stops printing the site's nav and footer, and gets its title block back

The PDF leave-behind that reddoor-maintenance attaches to every prospect-audit email is printed from `/audit/{token}/print`. Printed for our own report (its token since rotated; the audit of reddoorla.com itself), page 1 had the site's "Reddoor Creative" wordmark and hamburger over the verdict, no title, and a mostly blank page after that. The last page carried the whole site footer, with the copyright cut off after "All Rights".

The print sheet already meant to hide the chrome, and the one rule it had for that did the opposite of what it said. `:global(header), :global(nav), :global(body > footer) { display: none }` missed all three pieces of the site's chrome. The navs are `<div>`s, not `<header>` or `<nav>`, and the footer sits inside `main > div`, never directly under `body`. What it did hide was the sheet's own `<header>`, the eyebrow, h1 and meta line, so the title block was the only thing the rule removed. The rule is gone. The print route's load now returns `siteChrome: false`, and the root layout renders none of its three nav variants and no footer when a page says so. A data flag rather than a path match, so nothing else changes by being called `print`.

Taking the footer out changed more than the last page. With only the chrome removed, before the type fixes below, every font size in the PDF grew by the same factor: body paragraphs from 11.74pt to 13.5pt, h3s from 9.99pt to 11.5pt, and the 9pt and 8.5pt notes from 7.82pt and 7.39pt. Chrome had shrunk the whole old document to 0.87 of its size to fit something wider than the page. Printing with only the navs restored left sizes unchanged, and with only the footer restored they dropped to 0.87×, so the footer was the overflow. An `html` scrollWidth check at the A4 content width (673px) under print emulation did not see it, even with every piece of chrome restored. That check was written as a smoke test, stayed green under every mutation, and was deleted.

Two more of the site's styles were reaching a sheet that describes its styles as self-contained, both from `@layer base` in `app.css`. Every plain `<p>` took the site's 18px, weight 200, so body paragraphs printed larger than both the verdict (12pt) and the h3s (11.5pt). Every h3 took a 90px line-height, which is the big gap around each subhead. With text that size each `break-inside: avoid` section was taller than the space left on its page and got pushed to the next page, which is why page 1 was mostly blank. The sheet's `p` now inherits size, weight and line-height, and its headings set `line-height: 1.25`. The PDF went from 11 pages to 6, and page 1 now runs from the title block through the whole "What AI is saying about you" section.

Restoring the header also showed two defects that had been invisible because it never printed. The meta line read `https://reddoorla.com/· audited …`: Svelte trims whitespace at the start of a block, so the newline before `&middot;` inside `{#if auditDate}` never became a space. The caveat under the visibility line had no bottom margin and touched the next h2, so sections now take `margin: 16pt 0`.

Measured with a line-level check on the text layer (PyMuPDF), not by eye alone. The old PDF has 2 overlapping line pairs on page 1 (the verdict under the wordmark), 1 line past the right content edge at 550.4pt (the copyright), and five footer strings. The new PDF has 0, 0 and none. The checker was first run on the old PDF and flagged exactly what its page images show. Its first version worked on text blocks, and it reported overlaps inside the score boxes that were not there.

The test lives on a new dev fixture, `/dev/audit-report/print`, which renders the real print page component over `ALL_PASS_REPORT` under the real root layout. `tests/smoke/report-print.spec.ts` asserts three things at the A4 content width under print media. There is no "Open menu" button, no footer text, and exactly one footer, the sheet's own. `main`'s text starts with the eyebrow. Every unclassed paragraph matches its parent's font size, and every h3's line-height is under twice its size. The shared-loader test in `load.test.ts` now pins `siteChrome: false` on the print route, and its exact match proves the interactive page does not carry it. Each of these mutations turns something red:

- the print load dropping the flag (the unit test);
- the layout ignoring it;
- the old `:global(header)` rule restored;
- the paragraph inheritance removed;
- the heading line-height removed;
- only the navs ungated;
- only the footer ungated.

The heading weights are unchanged and are the site's: h1 and h3 print at weight 200, lighter than the 400 body text. That, like the rest of the visual treatment, belongs to the design pass the sheet's own comment says is pending.

A git worktree nested under the main checkout (`.worktrees/…`) cannot start `vite dev` when the main checkout has never been synced. The SSR dependency optimizer fails on `Could not resolve 'node:module' in \0rolldown/runtime.js` with "Tsconfig not found", because resolution walks up to the parent's `tsconfig.json`, which extends a `.svelte-kit/tsconfig.json` that does not exist. Writing a stub `.svelte-kit/tsconfig.json` in the parent (gitignored) cleared it. The laptop's main checkout has always been synced, so this only shows in a fresh clone.

## 2026-10-01 — Off Slice Machine: the fleet's Prismic CLI pilot (#235, `8994aa3`)

Prismic deprecated Slice Machine on 2026-09-18 and replaced it with the Type Builder and the `prismic` CLI. This site is the pilot for the whole fleet (reddoor-maintenance `docs/prismic-migration-plan-2026-10.md`, #1090 there). The operator chose the repo as the source of truth, model delivery through reddoor-maintenance's `prismic-models` workflow and never `prismic push`, and Prismic's generated-file layout.

What changed and why. `prismic.config.json` replaces `slicemachine.config.json`; `SliceSimulator` comes from `@prismicio/svelte`, which has exported it since 2.2.0; `slice-machine-ui`, its adapter and `concurrently` are gone, and `pnpm dev` is plain Vite. `pnpm prismic:gen` regenerates `prismicio-types.d.ts`, now at the project root, and the slice index. The root move cost one `../` on 15 imports. SvelteKit's generated tsconfig does not include a root `.d.ts`, but every consumer imports it by path, so svelte-check still sees it. The regenerated types carry the same 117 exported names as Slice Machine's file. `scripts/prismic/regen-types.mjs` is deleted: it reached into Slice Machine's store to fire typegen because Slice Machine had no command for it, and `prismic gen types` is that command.

A `prismic-codegen` workflow regenerates both files and fails on any diff, since svelte-check would otherwise read stale types as truth. It was shown green on a clean copy and red on four mutations (a slice field, a hand-edited types file, a new slice, a custom-type field) before it was trusted, then green in CI. Run by an AI agent, the CLI refuses without `--task-id`/`--user-intent`; Actions is not detected as one.

Defect found in review, and how it hid. Seven scripts under `scripts/` still read the deleted `slicemachine.config.json` and died at startup. The first sweep grepped `.js/.ts/.svelte/.json` and not `.mjs`, and no test imports those scripts, so every gate was green. Fixed in `40d5d81`; the second review was clean.

Belief corrected. The fleet plan assumed every site's CSP refuses to be framed by prismic.io, which the Type Builder's live preview needs. This site has allowed it on `/slice-simulator` since 2026-08-19 (`CMS_FRAMED_ROUTES`), and is the only one of 21 that does, so its `headers.ts` is the pattern the rollout ports.

Still owed by the operator: the `PRISMIC_WRITE_TOKEN` Actions secret and `reddoor-maint prismic-ci reddoor-website`, then, once this reaches `main`, the Type Builder switch on `reddoor-la` with the simulator URL `https://reddoorla.com/slice-simulator`. Until the workflow exists there is no code-first way to push models from here, so do not change models on this site.

## 2026-10-05 — Tests build; they don't freeze: a `@smoke` gate, `@nightly` and scaffold tiers, and four smoke races found on the way

Before this change, every Playwright spec here ran inside `pnpm test` and so inside the required check, and about 60 of them pinned Tim's MarkUp numbers: the 40px pin lead-in, the 48/96 project gaps, the 40px door and its 20px offset, and the five-column grid. His weekly rounds therefore turned each design note into a CI round trip, and the operator's complaint was exactly this ("very difficult for me to make manual changes and tweaks"). The model is roalson-interests#256, and the template carries the same tiers since reddoor-starter#180.

The suite went from 265 tests, all in the gate, to 281 in three tiers:

- **203 `@smoke`.** These are contracts: links and their targets, the inquiry funnel, booking links, security headers, the sitemap, OG and SEO, accessible names, and AA contrast.
- **13 `@nightly`.** These are the slideshow crossfades, the door-nav reveal and the arrow draw-in. `test:nightly` runs `--grep @nightly`, not a file list, so a spec can carry both a contract test and a timing test.
- **The rest are scaffold.**

The count went up because 16 contracts were split out of tests that mixed a contract with a pin. One example is "closing the modal lets the page scroll", out of "opening the modal arrests scroll".

On the unit side, the source-text tests are gone:

- The report-copy, empty-states, crawler-reach and citation-runs tests read `.svelte` files and regexed strings out of them. They now render through `src/lib/report/ssr-test-harness.ts` and assert on the HTML a reader gets.
- `token-privacy.test.ts` regexed the GA IIFE out of `app.html`. Its coverage moved into `analytics-hostname.test.ts`, which runs that inline script in `node:vm` against a fake `location`. So "analytics never sees `/audit/`" is now executed, not grepped.

**Four smoke reds, all real and none of them flakes.** The first local smoke run of the new tier failed three tests 3/3 and one intermittently. One extra fact skewed everything measured before 18:29 UTC: an orphaned vitest worker from another checkout had held about 85% of a core since 15:23. All four results were re-taken after it was killed, and each held.

1. **"closing it lets the page scroll"** was new, and its premise was wrong. It assumed scrollY was above 0 after closing because the trigger sits at the foot of the page. But `+layout.svelte`'s `afterNavigate` also fires on hydration and scrolls to the top on a 600ms timer, so scrollY measured 6339 at close and 0 about 200ms later. The test now starts from the top and wheels down. The timer only ever scrolls to 0, so `scrollY > 0` can only be the wheel's doing.
2. **"/twenty-for-twenty lands on a card from its hash"** had a race that is also on staging. It polled for 5s from DOMContentLoaded, but the hash is applied in a mount effect, which lands about 15ms before `data-hydrated`. At 8× CPU throttle that is about 9s after DOMContentLoaded. The test now waits on `html[data-hydrated]`. It also leaves via `about:blank` rather than `/`, because the home page's images were the expensive part of the round trip.
3. **"links every featured project to a page that resolves"** was new, and it was slow. Its two `goto("/portfolio")` calls waited on `load`, which meant waiting on every featured image. In dev, vite-imagetools 6.2.9 re-encodes each variant per request with no cache, at 95–98s for all 120 variants, with single AVIF variants up to 9.5s. It now aborts `**/@imagetools/**`, waits on DOMContentLoaded and checks the targets in parallel. Alone it takes 3.3–4.7s, down from 10.7–16.8s.
4. **portfolio-search** failed intermittently, 7/24 on the branch and 2/24 on staging. Every red was the static 500 page, logged as `[portfolio] Prismic load failed … ConnectTimeoutError … 10000ms`. The network was not the cause; curl to Prismic through the proxy was consistently fast. The cause is that sharp's AVIF encodes fill libuv's four-thread pool, and DNS lookups queue behind them:
   - a bare-Node `dns.lookup` issued during a sharp burst took 40.6s;
   - a GET /portfolio issued during 16 encodes returned 500 after 10.5s;
   - with `UV_THREADPOOL_SIZE=64` the same GET returned 200 in 1.6s.

   The block now aborts the imagetools requests. `playwright.config.ts` also sets `UV_THREADPOOL_SIZE=64` for the dev server the suite boots, because that is the fix for the whole class. The route-aborts only shield two specs, and any other worker loading `/` or `/about` could still starve SSR. I confirmed the variable reaches the server by reading `/proc/<vite pid>/environ`.

The fixes were checked by mutation:

- Leaving the root's overflow hidden after close turns test 1 red.
- Making `scrollTo` a no-op turns test 2 red.
- Pointing a featured link at a missing project turns test 3 red.

Belief corrected: I went in expecting the reds to be load flakes worth retrying. Each one had a named mechanism, and two of them, the 600ms scroll-to-top timer and the dev-server encode starvation, are properties of this site that will bite any future test the same way.

The class was closed in the same change. The `@nightly` twenty-for-twenty test had mechanism 2 (a 5s window from DOMContentLoaded), and the scaffold "arrests scroll" test had mechanism 1 (`toBe(y0)` racing the scroll-to-top timer). Both now take the same fixes: wait on hydration, and assert the wheel never moves the page further down. The sticky-label test's title had claimed "each breakpoint links every featured project", but the test collects the union of both widths. It is retitled to say what it checks.

A second full run after those fixes went 202 passed, 1 failed. The failure was og.spec's "/portfolio advertises /og/site/portfolio.png", a timeout inside `page.goto`. It had the same shape as mechanism 3: waiting for `load` on an image-heavy page whose images the dev server encodes per request. The staging baseline had two more of the class, typography.spec's /portfolio scrape and a sticky-label geometry test, both timing out the same way. Every `@smoke` test that reads only server-rendered or hydrated DOM now waits on DOMContentLoaded, plus `html[data-hydrated]` where it reads hydrated copy, rather than `load`. The OG tags live in `<head>`. The typography scrape keeps its positive-evidence guards: more than 200 characters read, and at least one typographic mark found. The 360px no-sideways-scroll checks still wait for `load` on purpose, because a late image without dimensions is exactly what could widen the page.

The third full run went 204 passed and 1 failed. The failure was schedule.spec's "has no accessibility violations, picker open": axe reported every header label as `#818181` on white, 3.89:1. That colour is black blended halfway into white. The test already waited for the `<main>` fade. But clicking a slot scrolls the page, the scroll swaps the absolute header for the fixed one, and both mount with `transition:fly`. Svelte 5 runs that through `element.animate()`, which no reduced-motion setting reaches. I sampled `document.getAnimations()` every 50ms after the click and saw both header elements animating for most of 1.5s. That is the same element axe flagged.

The class here is every axe scan in the gate, not this one test. `tests/smoke/settle-animations.ts` polls until no finite animation is running, and it runs before each of the nine axe call sites in the gate, across eight files and 15 `@smoke` tests. The `@nightly` "axe finds no violations mid-navigation" scan is left alone, because it scans mid-crossfade on purpose. The motion itself is reddoor-website#258: under reduced motion the header fly and the page fade should not play at all.

## 2026-10-05 — Black is written in oklab so `black/<alpha>` stays measurable by axe (#260)

Renovate's #208 had been red since 09-21 on the a11y step: `contrast-unmeasured on a11y fixtures (1 element(s) on a colour axe cannot parse (oklab(0 none none / 0.1)))`. The obvious suspect was the CSS toolchain, and it was wrong. The built CSS carries the same nine `oklab(0% none none/.N)` values on `staging` and on #208's head, with tailwindcss 4.3.3 and lightningcss 1.33.0 on both. What #208 changes is the instrument. It bumps `@reddoorla/maintenance` 0.95.1 → 0.103.0, and the `contrast-unmeasured` rule first shipped in 0.102.0. The colour has been in production all along, and contrast on that element was never measured.

The colours come from Tailwind v4's alpha modifier. It builds `black/10` as `color-mix(in oklab, #000 10%, transparent)`, and lightningcss folds the mix to a literal. For black it writes the a/b channels as `none`. This was probed directly against lightningcss 1.33.0:

- `#000`, `rgb(0 0 0)` and `oklch(0 0 0)` all fold to `oklab(0% none none/.1)`;
- `oklab(0 0 0)` folds to `oklab(0% 0 0/.1)`;
- `#fff` folds to `oklab(100% 0 5.96e-8/.1)`, so white was never affected.

Chrome renders `none` as 0, but axe-core 4.13 cannot parse it. The one element the gate saw is IndustryHero's ghost CTA, "Get Started": white 14px text on `bg-black/10` over the hero photo. That is real text, so marking the element decorative was never an option.

The fix is `colors.black: "oklab(0 0 0)"` in `tailwind.config.js`. Every black utility now compiles to `oklab(0% 0 0[/.N])`, and the build has no `none` left in it.

Measured before and after:

- The 0.103.0 gate on #208's own head went from the CI line above, reproduced locally, to `0 violations across 2 routes (+1 hydration smoke)`.
- axe's verdict on the CTA moved from `colorParse` to `bgGradient`. `bgGradient` is the honest answer for text on a scrim over a photo, and the audit does not report it.
- The CTA's element screenshot and full-page screenshots of `/dev/a11y-fixtures`, `/dev/animate-in` and `/` are byte-identical by sha256.

The solid utilities (`bg-black`, `text-black`, …) changed notation from `#000` to `oklab(0% 0 0)`. Tailwind 4.3.3 already targets Chrome 111, Safari 16.4 and Firefox 128, all of which support oklab, and the alpha utilities were already oklab-only. So the change sets no new browser floor.

Honest accounting: #260's own CI runs maintenance 0.95.1, which has no `contrast-unmeasured` rule, so its green proves nothing about this fix. The proof is the local 0.103.0 run and #208 going green once it carries this change.

## 2026-10-19 — SvelteKit 3 and adapter-netlify 7: config in the sveltekit() plugin, env vars declared (branch `claude/p1-53-kit3`, replaces #262 and #263)

Renovate's kit 3 (#263) and adapter-netlify 7 (#262) PRs were red and could only land together: adapter 7 peers kit `^3`, and kit 3 refuses to start beside `svelte.config.js` (`config_file_unsupported`). This is reddoor-maintenance P1-53, following the starter's migration (reddoor-starter#187) and la-homelessness-youth#32, the factory-shaped worked example. This site is factory-shaped (`createSvelteConfig`), so the config moved to `sveltekit.config.js` as `createKitConfig({ adapter, prerender })`, the kit keys lifted one level, and `vite.config.js` passes it to `sveltekit(kitConfig)`; `eslint.config.js` imports the same object. `@reddoorla/maintenance` went from `^0.104.0` to `^0.109.0`, the first release whose peer range admits kit 3 and that ships `createKitConfig`; nothing between 0.104 and 0.109 touches this site otherwise (0.105's CSP baseline applies only to a `csp` option, and this site sets its CSP in `netlify.toml` and `hooks.server.ts`). Kit resolved to 3.1.0, adapter to 7.0.1.

The part that would have shipped green and broken is the environment. Kit 3 exposes only what `src/env.ts` declares; an undeclared read is `undefined` with a build warning and nothing else. The migration plan said every `$env/*` read in the six repos it surveyed was one of the starter's three variables. This repo was not one of the six and reads nine, across 18 source files: the starter's `FORMS_INGEST_URL`, `FORMS_INGEST_TOKEN` and `PUBLIC_TURNSTILE_SITE_KEY`, plus `CRM_FUNNEL_ACTIVE_TOKEN` (slots, booking, appointments, calendar links, email preferences, the inquiry CRM sync), `PROSPECT_REPORT_URL`, `PROSPECT_EDIT_TOKEN`, `REPORT_EDIT_KEY`, `MEETING_OUTCOME_KEY` and `PRISMIC_HIDDEN_CONTENT`. Copied as is, the starter's `src/env.ts` would have left the whole booking funnel, the audit reports and staging's hidden-content switch reading `undefined` in production. All nine are declared, all optional, `PUBLIC_TURNSTILE_SITE_KEY` the only public one, and every reader moved from `$env/dynamic/*` to `$app/env/*`.

One read could not have been caught by the starter's gate as written: `content-visibility.ts` read `env[SHOW_HIDDEN_ENV]`, a computed key, so a regex looking for the variable's name finds nothing to check. It now reads `env.PRISMIC_HIDDEN_CONTENT` by name (the constant stays, the unit test uses it as a label), and the gate gained a check that fails on any computed-key read; that check was proven red on a real input before it went green, because the first draft of the explanatory comment itself contained the bracketed form and the gate flagged the file.

The rest is what kit 3 forces and no more: `src/params/preview.ts` became `src/params.ts` through `defineParams`, returning the segment or `undefined` (kit 3 treats a returned `false` as a match); `$app/environment` became `$app/env` in three files; `Handle` comes from `@sveltejs/kit/hooks`; `tsconfig.json` extends `$app/tsconfig` with its own `include`; seven `error(n, { message })` calls became `error(n, message)`. There were no `$app/stores` imports. The nine unit-test files that mocked `$env/dynamic/private` now mock `$app/env/private`; the two that mutate the environment between cases do it through getters, and the inquiry suite has to name `CRM_FUNNEL_ACTIVE_TOKEN: undefined` explicitly, because vitest throws on a missing export of a mocked module where the old `env` object just answered `undefined`.

The gate is `scripts/kit-config.test.ts`, the starter's adapted to vitest's node config here (`vitest.config.js` now includes `scripts/**/*.test.ts`), with this repo's real config: the Netlify adapter, `$lib`, `prerender.handleHttpError: "fail"`, no `paths.origin`, no `src/params/`. There is no kit CSP to assert, so the starter's CSP case is dropped. Four mutations each turned exactly one case red and were restored: the old `svelte.config.js` put back, a `$app/stores` import in the root layout, `paths.origin` set, and `CRM_FUNNEL_ACTIVE_TOKEN` removed from `src/env.ts`.

Measured: unit tests 773 passed (761 on `staging` plus the gate's 12); svelte-check 0 errors and 0 warnings, as on `staging`; prettier and eslint clean, eslint printing only kit's `config_option_deprecated_alias` warning for the `$lib` alias, which stays until the `#lib` codemod. `URL=https://reddoorla.com pnpm build` took 8m43s here, and `build/` has 61 `.html/.xml/.txt` files before and after with none containing `sveltekit-prerender`: this site never set `prerender.origin`, and `src/lib/site.ts` already replaced the placeholder with `SITE_URL`, so no `productionOrigin` port was needed. The prerendered file list is identical except one file: adapter 7 no longer writes `build/_headers`; the same immutable cache header (`public, immutable, max-age=31536000` on `/_app/immutable/*`) now goes to `.netlify/v1/config.json` through Netlify's frameworks API. `netlify.toml`'s security headers are untouched. `vite preview` with the variables set answered `/health` with `ingestUrl`, `ingestToken` and `turnstile` all `true` and `hiddenContent: "shown"`, and the contact page carried the Turnstile key; without them, all `false` and `"hidden"`, so the declared list reaches both the server and the browser.

## 2026-10-21 — The Brand Friction Audit offer page: one new slice, the rest reused (#270)

Tim asked for his offer landing page "ASAP" at 10:27am PT (Figma 5276:16750, "Offer Landing page", 1440 × 2570). The page is an `industry` document at `/brand-friction-audit`, though the brief said `page`: the frame's nav (Portfolio, About, a Get Started button) is the industry nav, and only the industry type mounts `InquiryModal`. Three of the frame's five bands already existed. The overlay nav and the footer are the layout's, and the red "Are you ready…" band is `cta_banner`, with the same copy and the same `/contact#inquire` link as on /medtech. The new `offer_hero` slice covers the rest.

**The belief corrected on contact: the card is not a layout.** The brief read the card as a door mark, a title, a line of copy and a video still. In Figma, `image 18` is one 1024 × 576 image (3780 × 2124 source), the video's own title frame with "Brand Friction Audit" in the pixels, under a 187px disc and a triangle. So the card is a poster image field plus a Vimeo field (link, id, showcase link or the Embed button's `<iframe>` snippet), and the play mark sits where the board draws it, at 18.25% of the card's width. With no video the still has nothing to press and takes its name from the asset's alt text. If that alt is empty too, an sr-only line names it from `video_title`. One cost: at 390 the baked-in title shrinks with the image.

**The email carries into the questionnaire without touching the funnel.** The submit button is an unkeyed `data-inquire` trigger carrying `data-inquire-email`, and `show()` prefills frame one with it. The visitor still submits frame one, so nothing reaches ingest any other way. Two things the review found: a modified Enter (Shift+Enter) fires a click carrying the key's modifiers, and the old "let modified clicks through" bail sent it off to /contact. That bail now applies to links only. Second, pressing Play unmounted the button and dropped focus to `<body>`, so focus now moves to the player. A smoke test covers each one, and each test turns red with its fix reverted.

**The red break.** The board breaks red to paper 149px into a 576px card, so the red layer's `bottom` is 74% of the card's height, computed as `min(92cqw, 1024px) × 9/16` against the hero block's own width. It was `92vw` until review: a classic 17px scrollbar would have put the break about 6.5px low at 1024. The layout measures only that red block (`data-masthead`) for the overlay nav. Measuring the whole slice would have kept the fixed nav away for roughly 1000px of scroll.

**What it cost.** Models reach Prismic only on merge to `main`, so the release document could not hold the hero before promotion. The operator chose to push the two models by hand at 10:59am PT (`decisions/2026-10-21-1757-offer-hero-model-push.md` in the home base). The PR's dry run and the local one agreed exactly (NEW `offer_hero`, `industry + Main.slices.offer_hero`), and the dry run after `--apply` read 26 of 26 matching. Do not publish the release before promotion: production cannot render the slice until it has the code.

**Environment notes.** The container ships Node 22, and corepack could not start pnpm 12.5.1: its cache holds `bin/pnpm.mjs` where corepack expects `pnpm.cjs`. A Node 24 tarball plus a wrapper calling `pnpm.mjs` worked. A worktree nested under the main checkout (`.worktrees/…`) breaks vite and vitest, because oxc also loads the parent checkout's `tsconfig.json`, whose `$app/tsconfig` has no `node_modules` beside it. Moving the worktree outside the checkout fixed both. Playwright 1.63 wants chromium-1243, and the container has 1194: point `launchOptions.executablePath` at it. Measured: 779 unit tests and the full `@smoke` tier (209 passed, 6 skipped, 0 failed), axe clean on the fixtures, the brief's four mutations each red.

**Open.** Tim's Vimeo link goes in the hero's "Vimeo video (link or id)" field. Click-to-play autoplay is unmuted, and iOS may want a second tap. The frame's #E31937 button and #ABABAB placeholder are the site's `primary` and #767676 here, for contrast (#ABABAB is 2.3:1).

## 2026-10-21 — The offer page's nav carries the script Reddoor, not the door

On the operator's word after launch ("use the script, not the door"), the overlay nav on a page whose masthead is `offer_hero` shows the footer's script "Reddoor" (`staticReddoor.png`) instead of the door mark. `/medtech` and `/boise` keep the door: the switch keys on the offer hero, which the layout already finds for its masthead measure. The asset is black ink on transparent (mean opaque pixel rgb 11,11,11), so it is drawn white with `brightness-0 invert`, and the file is not edited. It uses the footer's widths, 151px at `md` and up and 120px below. Negative margins take back the PNG's padding (50px left of 480, ink 10–218 of 267), so the ink starts at the content edge and centres on the 40px nav row. The first pass used the board's sketched REDDOOR wordmark (Figma `reddoor-sketch-animated 1`), but "the script, not the wordmark" was meant, so it was dropped before commit.

The same afternoon, Tim's Vimeo link (`https://vimeo.com/1238093596`, posted at 10:36am PT, after the brief was written) was staged in its own release for the hero's video field.

## 2026-10-21 — A cancelled call re-sent the "Call Confirmation"; a guard takes the contact out of A-102-3 (#274)

Tim cancelled a test call on `/cancel/{id}` and got "Call Confirmation" again. It reproduced on the first try on a test contact with the operator's plus-address, using the site's exact book and cancel bodies through the API: the cancel's status change re-enrols the contact in `A-102-3. Appointment Booked + Reminders`. The appointment activity logs 2–4s after the cancel request, and the confirmation lands about 28s after it. The detail nobody had noticed is the bigger defect: while A-102-3 re-ran, `Z-002-1. Cancelled Meeting > Let's Reschedule` sent nothing. The win-back email that `cancelAppointment`'s comment gives as the reason for setting a status instead of deleting had never arrived on any cancel. Taking the contact out of A-102-3 brought it back, which suggests A-102-3 stops Z-002-1 somewhere in its actions. That is inferred: no API reads a workflow's actions.

The five runs were the evidence for the shape of the fix. Removing the contact 1s after the cancel did nothing, because the enrolment came after the removal. At 7s and at 13s there was no confirmation, and "Cancellation Confirmation & Reschedule Link" arrived 39–40s after the cancel. Cancelling with `toNotify: false` silenced everything, Z-002-1 included, so the obvious one-line change was the wrong one. The guard runs after a successful cancel, through `platform.context.waitUntil`: it waits 6s, re-reads the contact's appointments, skips if another call is still standing (A-102-3 reminds them about that one), removes the contact, and does the same again 9s later, because a removal that finds nothing to remove is still a 200. That last fact is also why the DELETE's answer proves nothing: only the message log says whether a removal stopped anything. On the deploy preview, a cancel through the deployed route sent no second confirmation, and Z-002-1's email arrived 43s later. Whether the second pass survives Netlify's function limit is unobserved, because a successful pass logs nothing, so which of the two passes stopped it is unobserved as well.

This is a backstop. The API still has one workflow endpoint, the list (`/workflows/{id}` and `/triggers` are 404, as on 2026-08-18), so the real fix, a status filter on A-102-3's trigger plus an exit for the cancelled call's reminders, is a builder edit. The steps went to the operator, and `docs/inquiry-funnel.md` §6.21 holds the table. Review took three rounds. Round 1's major was the single 6s removal, a delay that had never been measured itself; round 2 asked for the live run above before the docs claimed it. The §6.10 note that the cancel PUT "has never been fired" now points forward to §6.21. One correction to my own instrument: the first route test used the real id of a test appointment (cancelled, but a bearer token in a public repo), and the security review caught it; it is a made-up id now.

## 2026-10-21 — An email carried in from the offer page opens the modal on question one

Tim asked at 12:27pm PT ("Can it jump to the first question since I already input my email?"), and the operator agreed. Until now the offer hero's Get Started opened the modal on frame one with the address prefilled, and the visitor pressed Inquire Now to send it. Now `show()` submits frame one itself when the address it was handed is valid, through the same `submitEmail` path. So the step-one post, which creates the CRM lead with its "application started" tag and the "Finish your inquiry" chase, still happens. Only the screen is skipped. An empty or invalid address still lands on frame one. A trigger with no `data-inquire-email` (the nav Get Started, /medtech) is unchanged.

**The trap, and the near miss.** The server's bot screen (`screenSubmission` from `@reddoorla/maintenance/forms`) answers a 200 and silently drops any submit that arrives under `MIN_FILL_MS`, 800ms after the payload's `ts`. `ts` is `openedAt`, set when the modal opens. An auto-submit at open would therefore have sent every carried lead in under 800ms: each would look successful in the browser and never reach the CRM. Nothing in the existing gate would notice, because the stub answers 200 either way. Two changes guard it. The hero now records when the visitor started typing (`data-inquire-started`), and the modal uses that as `openedAt`, so the bot screen times the real fill. Every submit also waits until 1000ms after `openedAt`, which covers autofill followed by an instant click. With the wait removed, the new smoke assertion (post time minus `ts` is at least 800ms) goes red on all three carried-email tests. Playwright's fill and click take well under 800ms, the same shape as an autofill.

**The copy check, reported without a change.** The modal says "answer 5 questions", and the page uses the default A-101 set, which asks five (`A101_QUESTIONS`: problems, website, goal, stakeholders, budget), then the contact step. The copy matches. Tim's 09-28 "four questions" ask was /boise's: its set drops the budget question, and its document's prompt says four.

The review found two problems and I added a third, all fixed before landing. First, the 1000ms floor left only 200ms of margin. Clock skew is real here: `ts` is the browser's clock and the server subtracts it from its own, so an autofill-and-click from a visitor whose clock runs 250ms fast would measure 750ms and be dropped. The floor is now 2500ms, which tolerates 1.7s of skew. Removing the skew entirely would mean screening on a duration the browser measures, which is a change to `/api/inquiry`; this flow leaves that endpoint alone, so the floor is the fix for now. Second, the two "sends nothing" tests counted posts the instant the dialog appeared, before any held post could arrive. They now also require Inquire Now to be idle, because an auto-submit marks it busy before its hold. Third, my own first guard against a duplicate lead marked the address as sent before posting. Then a close during the hold, which abandons that submit through the session check, left the reopen unable to send it, so the result was zero leads. A test that closes during the hold and reopens now requires exactly one post. That mutation turns it red. The guard itself is gone: every path it covered is unreachable (a reopen after step one resumes mid-questions, and a finished application navigates away). A plain "no guard" mutation survives the test, which shows the same thing.

## 2026-10-21 — The cancel re-confirmation, fixed in the builder: Z-002-1 removes the contact from A-102-3

> Follows "A cancelled call re-sent the 'Call Confirmation'" above (#274).

The planned builder fix, a status filter on A-102-3's trigger, could not be made. A-102-3 turned out to have two triggers, read from the operator's screenshots. One, "Appointment status", already filters on confirmed and on changes made by a User. The other, "Customer booked appointment", filters only on the intro-call calendar, and its filter list has no appointment status. That second one is the likely re-firer; that is inferred, because nothing reads which trigger fired. A-102-3's If/Else offers only contact fields, so a cancel cannot be caught inside it either. The screenshots also explained the timing: A-102-3 opens with a 30-second wait, which is where the ~28s between a cancel and the duplicate confirmation came from. That wait is what made the fix possible.

The fix went on the side that knows about the cancel. Z-002-1, triggered on status cancelled, now starts with a 10-second wait and "Remove from Workflow → A-102-3" (v4 → v5, saved by the operator at 2:15pm PT). The first draft also had Z-002-1 selected in its own removal step, which would have ended Z-002-1 before its email; that was caught from the screenshot before it was saved. Proof: a booking cancelled at 2:17:01pm PT straight through the API, which bypasses the site guard and is the path a CRM-side cancel takes, sent no second confirmation, and "Cancellation Confirmation & Reschedule Link" arrived at 2:17:53. The site guard from #274 now duplicates this, harmlessly. It stays as a second line until someone decides it is redundant.

## 2026-10-21 — The booking funnel's copy moves into Prismic, with Tim's photo and a preview of every state (#278, `48b9d6e`)

Tim asked at 1:42pm PT whether he could edit the copy on the booking and confirmation pages without making a booking to see them, and to put his photo on the booking page. The operator picked moving the copy into Prismic over hand-editing it in code. Every visible line on /schedule, /not-a-fit, /cancel and /reschedule now comes from a new `funnel_copy` singleton ("Booking pages copy", 53 fields across five tabs). Today's wording sits in `src/lib/funnel-copy/defaults.ts` as a per-field fallback. Loading text, error messages and busy labels stay in code as system text.

**Proof the fallback is word for word.** I built `staging@f056821` and the branch and diffed the visible text of the prerendered pages: /schedule (495 characters) and /not-a-fit (992) are identical. A script also found every default string verbatim in the base templates.

**First paint is unchanged.** /schedule and /not-a-fit still prerender: they read the document at build time, and the Prismic build hooks on both sites rebuild them on publish. /cancel and /reschedule read per request, which costs no extra round trip because the root layout already makes a Prismic read on every SSR request and SvelteKit runs the two loads side by side.

**The page bodies moved** into `src/lib/components/funnel/` with a `preview` prop. That is what makes `/preview/funnel` possible: the real components, put into 13 states (four on /schedule, /not-a-fit, four each for cancel and reschedule) from a sample visitor, with every fetch, handoff read and URL strip turned off. `/api/preview` resolves `funnel_copy` to `/funnel` through a `linkResolver`, because `routes` naming a type the API does not know fails every query (see the `industry` note in `prismicio.ts`), and `redirectToPreviewURL` adds the `/preview` prefix itself.

**Tim's photo** reuses the Testimonial slice's round headshot, the only portrait pattern on the site. It sits under the "Book an intro call" label, in a column that is empty below the label on desktop. With the field empty the markup is byte for byte what it was.

**Beliefs corrected on contact:**

- **The release could not be created in this session.** A new custom type reaches Prismic only through `prismic-models / apply` on `push: main`, which is the staging→main promotion the operator merges. Until then `funnel_copy` does not exist in `reddoor-la`, and no document of that type can be made. The PR's dry run reported exactly `NEW customtype funnel_copy`, with 26 models unchanged.
- **The review caught a gate I had not seen.** The smoke suite runs against `vite dev` reading live Prismic. Moving the copy into the CMS therefore turned the 46 existing funnel assertions in four specs, plus the new spec, into fences around Tim's words: his first publish would have turned `ci / ci` red on every PR. `FUNNEL_COPY_BUILTIN`, declared in `src/env.ts` and set only in `playwright.config.ts`, makes the gate render the code's wording. Positive control: making that branch return a marked heading turned the spec red.

**Defects in my own process:**

- **The mutation harness wiped work.** It undid each mutation with `git checkout --`. That fails silently on an untracked file, leaving two mutations applied. Worse, on a `git mv`'d file it restores the staged original, which threw away the component's edits. Recovered from a scratch copy; all five mutations were rerun only after everything was staged. Undo mutations from a backup, never from the index.
- **A nested worktree under an unsynced checkout cannot start `vite dev`** (as "2026-09-30 — The audit's print sheet stops printing the site's nav and footer" already says). Moving the worktree outside the checkout fixed it.

**Review.**

- **Round 1 was dirty:**
  - the smoke-gate major above;
  - a minor: a `javascript:` URL in a Prismic Web link would render live, because the CSP allows inline script. Links now pass an http(s), mailto, tel or relative allowlist that also rejects `//` and `/\`.
- **Round 2 was clean.**
- **Mutations.** All five named in the brief turned a test red: one word of the fallback, a rethrow on a Prismic error, preview posting to `/api/book`, `{email}` shown literally, and an empty photo rendering a broken image. My first photo mutation crashed the page rather than rendering a broken image; I replaced it with one that renders an `<img>` with no source.

## 2026-10-22 — The confirmation pages' body column moves onto the headline's 20% line (branch `fix/funnel-headline-grid`)

Tim, 8:22am PT in #rd-clients-by-design: "on all the confirmation pages the headline is misaligned to the body copy below", and he was not sure which one should move. The headline was right. Every one of these pages puts its hero headline at `md:ml-[20%]` inside ContentWidth, which is the site's content column: /contact, built from the same template, measures headline and body both at 322.5px at 1440, and the portfolio hangs its whole body column on the same `md:ml-[20%]`. The funnel's kicker/body row added `gap-8` to that template, so the body started at 20% plus 32px. Measured on live reddoorla.com at 1440, it was 322.5 against 354.5 on all 13 /preview/funnel states, on /schedule, /cancel, /reschedule and /not-a-fit, and on four more pages built from the same template: /calendar/[eventId] ("Save the date."), /meeting-outcome, /email/unsubscribed and /email/resubscribed. At 390 all of them already lined up, because `md:ml-[20%]` does not apply there.

The row now drops its gap at `md` and the kicker column takes `md:pr-4`, the inner padding Slideshow and ContentWidthMedia give their 1/5 column. The kicker is border-box, so it stays exactly 20% wide, and the row now sums to exactly 100% where it used to overflow by 32px and shrink the body (565 to 533px at 768). One side effect Tim may want to veto: a kicker that fills its column now ends 16px from the body instead of 32px. Mobile keeps its vertical gap and is pixel-for-pixel unchanged.

**Belief corrected on contact.** I fixed the four funnel components first and believed that was "all the confirmation pages". The first review round found the other four routes, which the funnel preview never shows, and live measurement confirmed the same 32px on each. A layout fix should be searched for by its markup across `src`, not by the route list in the ask.

The spec, `tests/smoke/funnel-headline-grid.spec.ts`, is untagged (scaffold tier). It measures headline and body left edges at 390 to 1920 on /contact (the control, which passed before anything changed), every /preview/funnel state (it must find all 13), /dev/funnel-photo (the photo column the builtin copy never renders) and the four routes. Before the fix it failed only at the four desktop widths, by exactly 32px. Two mutations: restoring the old markup on CancelPage alone turned only "Cancel your call?" red, at 4 widths; restoring it on the four routes turned exactly their 16 desktop cases red. Two review rounds: the first found the four routes (major), and the second found only two nits, the 16px clearance above and the explanatory comment repeated in eight files, which stays because each copy explains the class next to it.

## 2026-10-22 — The offer video ends on its poster, not on Vimeo's end screen (#281)

Erik's ask, 7:20am PT: when the video on /brand-friction-audit finished, Vimeo's end screen filled the card. It showed "More from Reddoor Creative", a Follow button and three other Reddoor videos, each a way off a sales page. The old workaround was to loop, and looping a 4:29 pitch restarts it. No embed URL parameter turns the end screen off. The account's End Screen setting is stuck on "More videos" behind a paid upgrade (the operator's screenshot, 8:24am PT). So the page now listens for the end itself. `VimeoEmbed` takes an `onended` callback for interactive embeds. It subscribes to `ended` (player.js) and `finish` (Froogaloop) over the postMessage channel the background heartbeat already uses, with the same origin and source checks. `OfferHero` then unmounts the player, and the card is its poster and play button again.

Measured against the real player in Firefox (the container's Chromium has no H.264, so Vimeo shows "Player error" there). A `requestAnimationFrame` loop inside the player frame watches for the "More from" heading to become visible. On live, with no fix, it painted 12ms after the `<video>`'s `ended`. With the fix, the iframe was gone 1 to 4ms _before_ the page's probe heard `ended`. The end screen never painted in 4 local runs or in 2 runs on the deploy preview. The detector failed its first control: it required a leaf element, and the heading holds a link. It caught the end screen only after that fix, and I read the runs with the fix only after it passed. What a visitor does see is a hard cut from the last frame (Tim mid-shot, "Get Started!" on screen) to the title-card poster. A crossfade would show the end screen through it, so it waits for the self-hosted video.

Three review rounds. Round 1 found that the end always took focus. A visitor typing their email while the video ran lost their place. Focus now returns to the play button only if it was in the card or on `<body>`. Round 2 found that the return scrolled a visitor who had scrolled on back up to the card. Focusing with `preventScroll` fixed it. Round 3 found only nits, and I left them as they are. Both defects were the fix's own, not the bug's. A focus hand-off that is right for the click that starts the video is wrong at the end, when the visitor may be anywhere. Five mutations, each red: no `onended` wiring, subscribing to `finish` only, no focus return, refocusing unconditionally, and dropping `preventScroll`.

The gate tests use a stand-in player served from `player.vimeo.com` that answers `finish()` only after the page has subscribed to `ended`. So the subscription is tested along with the unmount, and no test touches Vimeo. Next week's fix is part 2 of the brief: move this page onto the fleet's self-hosted video, where the end can hold or fade. Which file is current and where it is hosted are the operator's calls.

## 2026-10-22 — "You're on the calendar" shows the call's length and its calendar links; the Google and Outlook hand-offs work again (#285)

Tim's ask, 8:57am PT: the booked state should carry what his template (go.reddoorla.com/call-booked-a) shows, which is the date, the duration, Google and iCal/Outlook buttons, and reschedule and cancel links. Almost everything already existed for the CRM's confirmation email. `/calendar/[eventId]/google`, `/outlook` and `event.ics` build the hand-off server-side so the Zoom link never reaches page source, and `/reschedule/[eventId]` and `/cancel/[eventId]` are the change flows. What the page lacked was the appointment id, because `/api/book` returned only `startTime`. It now returns the id and the end, and the page links by the id, the same bearer id the email already carries.

The stubbed tests passed and five mutations turned them red. Then one real booking on the deploy preview, at the operator's word, found two things none of that could. First, the CRM's create response carries no `endTime`. The only booking response ever recorded was assumed to have one, but `bookAppointment` had never been asked. The appointment record does have it (13:00 to 13:30 Mountain), so `/api/book` reads it once when the end is missing, best-effort. Second, and worse: `/calendar/<id>/google` and `/outlook` answered 500 on reddoorla.com. They had done so since the SvelteKit 3 upgrade (#264), because Kit 3 throws `redirect_external_not_allowed` on a redirect to another origin unless the call allows it, and both hand-offs redirect to the provider. The Add-to-calendar links in every confirmation email since #264 went to a 500. `event.ics` redirects nowhere and kept working, and the smoke suite stubs the CRM read away, so no test ever drove those two handlers. A new unit test does, and it reproduced Kit's exact error before each route named its origin.

The cancel that cleaned up the test booking was a lesson of its own. The first attempt returned 200 and the page said "That's cancelled", but nothing was cancelled: the script clicked faster than the page's bot screen allows, and the screen answers that with a fake success. Only reading the appointment back (`status: confirmed`) showed it. The second attempt waited 8s and the read says `cancelled`. A page's own success message is the instrument least able to report its own screen.

The mutation the brief named ("break the field read that fills the date") stayed green at first. The page falls back to the slot clicked, and the stub echoed that same slot. Making the stub return the CRM's record half an hour off the click turned it red, and it now pins that the page reports what was booked, not what was asked for. Two review rounds, both minors only. Folded in: an Outlook.com button, since Outlook on the web cannot open an `.ics`, and tests for a missing id and a failed end read. Filed: #286 (the labels into Prismic) and #287 (a short timeout for the end read).

## 2026-10-26 — The featured-project card's name includes the services it shows (WCAG 2.5.3) (`fix/a11y-label-in-name`)

Renovate's `all-minor-patch` PR #288 went red at 9:10pm PT on 2026-10-25 (04:10Z). maintenance's `reddoor-maint audit --only a11y` reported "1 violations across 2 routes — label-content-name-mismatch on a11y fixtures". The PR moves `@axe-core/playwright` and `axe-core` from 4.13.0 to 4.14.0, and 4.14 drops the rule's `experimental` tag, so it now runs by default. It is the same cause that turned Sonder and Beachfront red that night.

**The defect.** The audit does not name the node, so a scratch axe run on `/dev/a11y-fixtures` found it: `.fp-card`, the FeaturedProject slice's single wrapping link. It carried `aria-label="Medical Solutions of Texas"`, while its caption also shows the services line "brand, digital". `cardLabel.ts` had a comment saying its label satisfied 2.5.3 because it contains the title. That held only until a services line was authored. `resolveCardLabel` now appends the trimmed services after the title (or after the alt or "View project" fallback), giving "Medical Solutions of Texas, brand, digital". Punctuation is stripped before axe compares, so the comma costs nothing.

**Proof.** With axe 4.14 installed locally (not committed), the audit went from 1 violation to 0 across both fixture routes. `pnpm test` passed: 830 unit and 222 `@smoke` tests. Swapping the order, so the services come first, turns two unit tests red, and dropping the services turns three red. The first local re-run after the fix still showed the violation, because `vite preview` was serving the build it started on. A fresh server showed 0.

**Review.** Round 1 found no defect here. It found a nit: an exact-string test that pinned the ", " separator, which now asserts order instead. It also found a minor: the unit test builds "visible" from its own inputs, so only the a11y audit guards the `index.svelte` wiring. That was filed as #290. Round 2 found only minors.

**Not this PR: the five highs.** `renovate/lock-file-maintenance` (pushed 04:05Z, with no PR open) takes `brace-expansion` to 5.0.12 and `source-map-js` to 1.2.2. On its lockfile `pnpm audit` finds 1 high where `staging` finds 5. The one left is `sharp`, which #261 fixes.

## 2026-10-26 — Audit reports claim a namesake only when another business's domain is the name (#292, P1-77)

The operator, 9:00am PT: later audits were inheriting the framing of Reddoor's own problem, disambiguation from the other Reddoors. A screening company's report said "Someone else is answering to your name … ca.linkedin.com was cited 1 time — more than any other source" and made "Say which … you are" its first fix. `domainLabel` took the first host label, so `ca.linkedin.com` was "ca", and `findNamesake` matched by containment either way, so "ca" inside the business's name was a hit. The phrase "more than any other source" was printed unconditionally; that report's most-cited sources had 4 citations each and the "namesake" 1. (Prospect names are kept out of this public repo; the per-report table is in the workspace's decision file for P1-77.)

**It was not one report.** Rendering all 72 stored audits through `toReportView` and `allFixes`, from a SELECT-only Turso read, found 9 with a false block and Fix 1: `organ.org` inside an organ-donation network's name (three audits), `en.wikipedia.org` read as "en" (three), `studio.guide` inside a studio lot's name, a prospect's own ActiveCampaign landing page read by its first label, and the screening company. After the change those 9 lose the block and Fix 1. The two Reddoor Creative reports keep both, through the conflation check, whose quotes really do name other Red Door Creatives. The other 61 never had it, and no report's other fixes move. Of the 9, one had been opened by its prospect.

**The positive control could not be a stored report.** Reddoor's real namesakes (`reddoorcreative.com`, cited 3 to 17 times) appear only in branded answers, and `citationsFrom` deliberately counts category answers only. So on all 72 stored reports `findNamesake` had never fired on a real namesake: the instrument had only ever produced false positives. The control is a fixture, Reddoor Creative with `reddoorcreative.com` cited in category answers, and it still renders the block, the phrase and Fix 1 on both surfaces.

**Every looser rule was tried and fell to a concrete input.** Comparing the registrable label fixed `ca.linkedin.com`. Then a label leading the name read `heart.org` as a namesake of "Heart & Vascular Institute" and `boston.com` of "Boston Scientific"; its first cut also read a state's `.gov` subdomain as the state's name, which the after-sweep caught. The name anywhere in the label read `smithfamilydentistry.com` as a namesake of "Family Dentistry". A label starting with the name read `dentalgroupofmiami.com` as one of "Dental Group". Dropping a leading "the" read `riversidedentalgroup.com` as one of "The Dental Group". A business named for its category and city is exactly what an assistant cites for a category question, and no string rule tells it from `reddoorcreativeva.com`. So the rule is exact: the registrable label equals the name. A legal or professional form is stripped first (repeatedly, "& Co" whole, dotted forms too), "&" reads as "and", the name has an 8-character floor, and listing sites never count. The accepted cost is a namesake spelled longer, shorter or differently (`reddoorcreativeva.com`, `reddoor.biz`), on a hosted subdomain, or sharing the label of a prospect whose own domain is its name. Another country's site under that label is as likely the prospect's own as another company's, and the block says "a different company". Every real Reddoor namesake on record still matches.

**"More than any other source" is now checked**, against every other row and against the prospect's own category citations, which the field leaves out. A tie does not lead, and without category answers nothing leads, because the stored list leaves the prospect out too. Round 4 folded in summing the namesake's hosts. Round 5 found that this printed "blog.reddoorcreative.com was cited 3 times — more than any other source" above clutch.co at 4, because the sentence prints one host's count; the fix went back to the per-host rule.

**Review.** Six rounds, each dirty except the sixth, which the operator added after round 5's defect reached him as a decision file. 23 mutations, each red, including the five the brief named; the brief's label floor survives as a name floor, since an exact label is as long as the name. A pathological 50,000-character name took a minute to strip, so names are capped at 200 characters.

**A mistake of mine.** The first verification fetch of the screening company's report, at 9:07am PT, went without the edit cookie and overwrote its `opened_at` read receipt; the earlier value is lost. Every later fetch sent the cookie. A read-only check showed the cookie leaves the receipt alone, both on production and on this PR's deploy preview. A second one: the first PR body and test fixtures named the audited prospects in this public repository. They were renamed to invented businesses of the same shape, but #292's earlier commits and its first body still carry the names.

**Not changed, listed:** `SourceCheck.svelte` labels maintenance's `theirs` verdict "someone else's site", where maintenance's `ownership.ts` documents `theirs` as only "no connection we could find". The chart shows the top 8, so a low-count namesake can be named in the block with no "Not you" row above it.

## 2026-10-26 — Every video goes through one component, self-hosted first with Vimeo as the fallback (P1-74, #295)

> Superseded in part by 2026-11-11 — Every player's captions start off; a viewer turns them on.

**Why.** The operator widened P1-74 on the morning of 10-26: the offer video self-hosted from the 115x cut, and every other video on the site on the same pattern, with Vimeo as the fallback. `Video.svelte` does it with two modes. `player` has controls, captions and a poster, and OfferHero still ends on its poster. `background` is a muted loop that plays near the viewport and pauses off it, keeps a visitor's pause, and never starts under Reduce Motion. A 1080p mp4 plays, plus a 720p phone mp4 behind `<source media>` (Williamson's pattern). The Vimeo embed renders when no file is set, or when the file fails: `error` on the video or its last source, or `NotSupportedError` from `play()`. The models gained 13 fields, all additive. With nothing filled, the deploy preview matched production on six pages: the same embeds, no `<video>`, 0 CSP violations, and one extra iframe that was Netlify's drawer.

**Beliefs corrected on contact.**

- _"Svelte replays a pre-hydration `error`."_ It does not replay one on a `<video>` or a `<source>`; its replay list has neither. A server-rendered `preload="metadata"` fetched before hydration, a 404 then had no listener, and the fallback never ran. A bogus `networkState` check hid this at first, and the player-dead smoke case caught it once that check came out. Now nothing fetches before hydration: background clips fetch through `play()`, and players load their metadata near the viewport.
- _"The still underneath is the poster."_ It is not. Once metadata loads, Chrome and Firefox paint frame 0 over it, and frame 0 is often black.
- _"A poster sizes nothing."_ While a `<video>` shows its poster, its intrinsic size is the poster's. A square still on a 16:9 clip sized the card until play, then jumped 215px under the cursor. Round 4 pinned `aspect-ratio` to the clip. Round 5 reproduced that the pin overrode an editor's aspect class: ScreenWidthMedia went from 1280x1280 to 1280x720, and a 9/16 box collapsed 1556px. It now pins only when the caller names no aspect.
- _"The CSP covers it."_ There was no `media-src`, so a Prismic file fell back to `default-src 'self'` and was blocked silently. Video then played Vimeo, so nothing would have looked wrong.

**Measured.**

- **Offer encode** (the 115x master, 269.07s, the same cut as Vimeo's 269s): 1080p 112.9 MB at 3.36 Mb/s and phone 42.5 MB at 1.26 Mb/s, both with AAC. The `video` command strips audio, so the player encode used its flags plus `-c:a aac`. Captions are Vimeo's auto-generated English track, 83 cues; that track is on by default on Vimeo, and a self-hosted player without a `<track>` would have dropped it.
- **Other clips:** 13 encoded, each phone file at or under 1.55 MB per 10s. 18 stay on Vimeo:
  - 13 have no master in Dropbox.
  - Emotion Love's master is a different cut, 33.1s against 22s.
  - The scfai bottle and piggy bank masters are a lighter colour round than Vimeo's frames.
  - 2 Strategy Advantage clips have no master and appear on two pages.
- **Mutations:** all six of the brief's turned a gate test red, against a 25/25 baseline.

**The layout's scroll-to-top.** `+layout.svelte`'s `afterNavigate` scrolls to 0 600ms after any load without a hash, the first load included. It threw the off-screen clip test back to the top in 4 of 12 runs under four workers. It is also the whole cause of offer-hero's "does not scroll" flake: a logged run jumped 11534 to 0 with focus in the player, and the test fails 1 in 16 on `staging` too. The video fixture now loads at `#cases` (104 of 104). The cause is filed as #296.

**Review.** Five rounds, every one dirty, then the stop. The operator chose to land round 5's fix, `fc4eedc`, without a sixth (decision file `2026-10-26-2046-p1-74-video-self-host-review-stop.md`, 1:50pm PT). Each round is in that file. The minors are #296, #297 and #298.

**A mistake of mine.** I edited the worktree while the mutation runner was live. Its OfferHero mutation was in the file I edited, and I had to stop the run and put `onended={ended}` back by hand, checking the diff against HEAD. Later mutation runs used a separate worktree.

**Not done here.** The fields reach Prismic when the promotion merges. After that come the upload (`prismic-media-upload.yml`), one release filling 14 clips, and the `hosted.ts` URLs for home, portfolio and 20 for 20. The encodes are in Dropbox: `/Marketing/RD_Brand_credibility_framework/RD_Offer_video/web-encodes-2026-10-26/` and `/Marketing/RD_website_design/RD_web_2026/web-video-encodes-2026-10-26/`.

## 2026-10-26 — The three hard-coded clips play from Prismic, and one release fills the rest (#300, `13bbcd3`; release `at_TvxEAAExaYCqJ`)

**Why.** #295 shipped the component with `hosted.ts` empty, because no file existed yet. So the homepage Sonder sketch still played from Vimeo, and the operator caught it ("in that version it's vimeo"). This follow-up uploads the encodes and points everything at them.

**A belief corrected on contact.** The brief said the Prismic connector refuses video, which is why the upload workflow was ported. In fact `upload_asset` takes a Dropbox temporary link to an mp4 and stores it. All 29 files (26 clip encodes, the offer's 1080p and phone files, and its captions) went in that way. Each came back byte-identical by md5 from `reddoor-la.cdn.prismic.io`. `prismic-media-upload.yml` was never dispatched.

**Prismic's upload cap changed the offer encode.** The approved 112.9 MB 1080p file (3.36 Mb/s) came back as a 500 and was not stored; the cap is about 100 MB. The stored file is a re-encode: crf 23, maxrate 2600k, AAC 128k. It is 91.4 MB at 2.72 Mb/s for the same 269.08 s, and sits beside the original in the Dropbox offer folder as `brand-friction-offer-115x-1080-v2.mp4`.

**The tests.** The 20 for 20 iframe tests assumed the iframe always renders. With a hosted file it renders only as the fallback, so two `@smoke` tests went red. They now 404 the hosted file, which is the fallback's own trigger. A new `@smoke` test serves the fixture clip and checks the sketch plays self-hosted with no embed; it goes red with the 20 for 20 entry removed. On #300's deploy preview the three clips played from the CDN with 0 CSP violations and no Vimeo iframe. The homepage clip sits 6,183px down the page, so it waits until scrolled near, as designed.

**The release.** "P1-74 self-hosted video files" stages 12 documents: the offer page (both mp4s and the captions file), 10 project pages, and `showcase-example`. Gallery-sonder and showcase-example share the Sonder invite files. It is not published.

**A defect the release write introduced, and its fix.** `diff_release` showed whole-slice changes in slices nobody touched. A field-by-field diff of before and after found one real difference: writing a document drops the legacy `hasPadding` field, which is no longer in the slice models. This happened in 8 slices on la-county-counsel and 7 on strategy-advantage-website. `resolvePadding` still reads `hasPadding` before the slice's default, so in 14 of the 15 the dropped value equalled the default and nothing renders differently. The exception was one `rich_text` on strategy-advantage-website with `hasPadding: false`, which would have gained padding. The release now sets its `hasTopPadding` and `hasBottomPadding` to false. Richard-macdonald's whole-slice "changes" were key order only. Any future write to an unmigrated document drops the field the same way, so check `diff_release` for it.

**Captions served as `text/plain`.** Prismic serves the `.vtt` as `text/plain`. Chromium and Firefox both load all 83 cues anyway (tested against the real CDN files). The Linux WebKit build loads no default track even when the file is served as `text/vtt`, so it says nothing about Safari, which is untested.

## 2026-10-27 — The /digital and report-contents count pins become the contracts they stood for (#303)

The fleet test audit (`reddoorla/reddoor-workspace` `audits/2026-10-26-fleet-test-audit/report.md`) flagged five assertions here as pins on an exact list: the /digital question set's `toHaveLength(5)` and its five-element `kind` list, the Boise block's `a101` `toHaveLength(5)`, and two `tocEntries` checks, an exact `toEqual` on the no-fix contents and a `toHaveLength(5)` on the all-pass fixture's. Each says "exactly this many, in this order", which a legitimate new question or contents entry would trip. The audit's removal agent loosened them, and a reviewer who saw only that diff wrote five mutants against it. Run at staging and on the loosened branch, one (`a101-drops-stakeholders`) was still caught by the A-101 block's exact tag list, so that `toHaveLength(5)` added nothing and goes. The other four were caught at staging and by nothing left, and all four are real bugs, not design values: none of this repo's losses were classed design-value or invisible.

So the count pins went and four smaller assertions replaced them, each naming the bug rather than the count. The /digital "main job" question (`LF7fDBprx9TnmuuE0r3Z`) must be `radio`, because its GHL field is a single-choice picklist and a checkbox submits an array the field drops. Every /digital tag must be one of the five fields that exist in GHL (the four `create-digital-fields.mjs` created and read back on 2026-09-17, plus the standard `website`), which is what the count was standing in for: a sixth question under an id GHL never created passes the 20-character id regex and the count would have been its only catch, while a sixth question with a real field passes once its id is added to the created set. A report with no fixes must still list "Talk it through", the contents link to the booking call. And a report with three fixes must list each section once.

Review widened them before landing. The kind check now covers every /digital field, keyed by field id (needs is `checkbox`, website `text`, main job, stakeholders and budget `radio`), and the /digital set must ask each question once and ask every one of the five created fields, so a dropped question fails a test that does not depend on its position. The no-fix contents must equal the one-fix contents minus What to fix, and the contents for two fixes (the all-pass fixture) and for three must equal the one-fix contents, so an entry lost only on a report with several fixes fails too.

Each keep was proved with its reviewer mutant through maintenance's `scripts/mutate.mjs --in-place`, at the commit holding the new assertions: 4 red of 4, each failing exactly one test, the new one.

The fresh `fix/p1-77-false-namesake` branch belongs to another session and touches the report model, `SourceCheck.svelte` and the audit print page; nothing here touches those files, though both branches append to this journal.

One surprise in checking it: `svelte-check` from a worktree whose `node_modules` is a symlink reports 155 errors (`Cannot find module './$types'`) in files this change never touched. Kit 3 writes its generated tsconfig into `node_modules/$app/tsconfig.json`, whose `rootDirs` (`../..`) resolve through the symlink to the main checkout's stale `.svelte-kit/types`. Pointed at the worktree's own generated types it is 0 errors over 4,900 files. A real checkout does not hit this.

## 2026-10-27 — `getAllByType` reads through the smart-quote client again, so Renovate's #288 can go green (P1-80)

Renovate's all-minor-patch PR (#288) failed `ci / ci` on one `@smoke` test: `/twenty-for-twenty` painted straight apostrophes in five card bodies ("it's the core of what a business is"). Staging, on the same commit with the old lockfile, was green at 8:14pm PT the evening before. The cause is the `@prismicio/client` patch in that PR, 7.22.1 → 7.22.3: its `dangerouslyGetAll` now calls the private `#internalGet` directly, where 7.22.1 called `this.get`. `TypographicClient` overrode only `get` and `getFirst`, measured against 7.21.8 as the only two seams, so every `getAllBy*` read stopped being corrected. `/twenty-for-twenty` is the one page that reads through `getAllByType`, which is why only it went red.

The fix overrides `dangerouslyGetAll` as a third seam; the transform is idempotent, so it is harmless on 7.22.1. The hide filter was never at risk: `#internalGet` still builds its URL through the public `buildQueryURL`, which `HiddenContentFilteredClient` overrides.

The proof, on #288's exact lockfile: the unit test's new `getAllByType` assertion is red without the override (`Received: "Reddoor's MedTech page"`) and green with it; the real smoke (`typography.spec.ts --grep twenty-for-twenty`, chromium, no retries) fails without the override and passes with it. On staging's lockfile (7.22.1) the unit file is green both ways.

Belief corrected: a patch release can change which public method a private call sits behind, so "the only two seams" was true of one version, not of the client. The unit test now pins all three paths.

## 2026-10-28 — "You're on the calendar" becomes the booked page from the board (P1-89, #307)

Tim asked at 2:23pm PT for the call-booked page Nicole drew on 10-25 (Figma RD-Sales-Funnel-LP `5314:75`), so he could submit it for approval. He also left two Figma comments at 2:19 and 2:21pm PT: the video is 16:9, and for now the logo band repeats "what we used on the landing page already from MSOT". The page is the booked state of /schedule, not a new route. The booking is the site's own (the CRM through `/api/book`), and #285 already returned the appointment's start, end and id. So the brief's stop condition, a booking tool that cannot pass the time to the page, never arose.

**The board is RailRow's grid.** The frame's numbers are the five-column "Sales Funnel v2" grid in the same Figma file, which RailRow already encodes:

- the details column, 236px at 1440, is column 1 (240);
- the video, 1025px at 342, is columns 2 to 5 (1020);
- the steps, 762px, are columns 2 to 4 (760);
- the work grid, 1020px, has its label in the rail.

So nothing on this page carries a px from the comp except the 113px paper strip and the 35px the video straddles it by.

**Reused, not redrawn.** The board's video card is the offer hero's, so it became `VideoCard`, and `OfferHero` now uses it. Its focus handling at the end and on a failed file moved over verbatim, and the offer-hero smoke specs still pass against it. The project tile is /portfolio's, so it became `ProjectCard`. The testimonial band and the closing banner are the Testimonial and CtaBanner slices themselves, fed slice objects built from this page's fields (`booked-slices.ts`). The quote is the one on /medtech: Albert Turgon's, with his photo.

**Copy in Prismic, complete without it.** A new "Booked page" tab on `funnel_copy` holds every line, a steps group, a projects group (links to `project` documents), the video's fields, and the quote and its photo. Every field falls back to the board, so the page is whole before the model reaches Prismic, which happens only on the staging→main promotion. The video's fields fall back together. A new Vimeo link alone would otherwise still play the default mp4 first, because the file plays before Vimeo.

**Where it departs from the board:**

- The board's `#ababab` values and `#8b8c8d` links fail AA on white, so they take the muted `#6e6f72`. A new gate axe test on the booked state turns red with the board's grey; that was its positive control.
- The third step reads 03; the board says 02.
- #285's "Add to Outlook.com" button stays, because Outlook on the web cannot open an `.ics`.
- The duration is the booking's 30 minutes, not the board's sample 45.
- The board's logo row is not drawn, since Tim's comment makes the band the quote.

**Real bookings.** I made two bookings on the deploy preview and cancelled both:

- The first was 14:30 Mountain (UTC−7) on 2026-11-06. It showed "Friday, November 6 at 1:30 PM PST" and "30 minutes", which is right: Mountain had already left daylight time. Google and Outlook answered 302 to the provider and `event.ics` 200. The page also opened scrolled to where the form had been, with the new heading out of view. That is a defect the old in-place booked state could not have had.
- The second, after the fix, opened at scroll 0 with the heading in view.

Each cancel waited 10s before pressing (the bot screen fakes success on a fast click, per #285), and the appointment read back `cancelled` both times.

**Review.** Round 1 was dirty, with two majors:

- A `javascript:` URL in the CTA link text field rendered as a live link, because the CSP allows inline script. The link now goes through the rich-text links' allowlist, with the site's origin dropped, and falls back to /contact.
- Picking a project twice made Svelte throw `each_key_duplicate` as the booked state mounted, after the CRM had taken the booking. Projects are now shown once each.

Three minors were folded in: an unparseable Vimeo paste keeps the default video, a lone poster replaces only the still, and the scroll-to-top. Round 2 was minors only, and these were folded in too:

- a new video is not announced by the default's title;
- the status region holds only the time and length;
- `role="list"` on the steps;
- a project with no hero is skipped;
- `getByUIDs` gets `pageSize: 100`.

**Beliefs corrected on contact.**

- The brief said the MSOT testimonial was on /brand-friction-audit. That document holds only the offer hero and a CTA banner; the MSOT quote is on /medtech (and /boise).
- I wrote a phone-width smoke test for the scroll-to-top and ran its mutation before trusting it. With the fix removed, the stubbed page still ended at scroll 0, so the test could not fail, and it was deleted. The real booking was the instrument that showed the defect, and it is the one that shows the fix.

**Mutations.** Each turned a test red:

- dropping the booked time (the brief's);
- the board's grey on the values;
- a Vimeo link alone keeping the old files;
- the third step reading 02;
- links drawn with no booking id;
- dropping `safeHref`;
- dropping the de-duplication.

`pnpm test` passed 905 unit and 236 `@smoke` tests before the last fold-ins.

**Not done here.** The model reaches Prismic on the promotion, which is the operator's to merge. After that, Tim's edits go in a release.

## 2026-10-29 — The booked page plays Tim's "Preparing for Our Call" video, and loses its closing banner (#309)

**Why.** Tim sent the video and cover for the booked page in #rd-clients-by-design (11:46am PT). Over the next hour he asked for two more things: drop the red CTA banner so "just the reddoor footer" sits under the testimonial, and give the video the offer card's rounded corners and drop shadow. The operator folded the banner into this task mid-session. The layout itself was already done: Tim's 12:23pm mockup is the page the operator built on 10-28, with the offer film's still in the video slot.

**The video.** The master is 457 MB: 3:10 at 1080p and 19 Mb/s. The web encodes follow the 10-26 offer recipe, sized to stay under Prismic's ~100 MB upload cap. The 1080p file is H.264 High, crf 23, maxrate 2600k, with 128k AAC: 64.2 MB at 2.70 Mb/s. The 720p Main phone file is 28.2 MB. Both went into the reddoor-la media library via `upload_asset` from a Dropbox temporary link, the route the 10-26 entry found, and came back byte-identical by md5. They also sit beside the master in Dropbox under `RD_Offer_video/web-encodes-2026-10-29/`. They are the code default in `BOOKED_DEFAULTS.video`, so no content release is needed. The player's name comes from the cover's own title, "Preparing for Our Call", not the file name.

**A belief corrected on contact.** The cover JPEG uploaded through the connector came back as `kind: "document"` on the plain CDN, which looked like it would skip imgix. images.prismic.io serves the same id anyway: 70 KB at 1200 wide against the 689 KB original. So `PrismicImage`'s srcset works on it.

**The banner.** It went together with its three `funnel_copy` fields, `bookedCtaSlice`, and the tests that pinned its words and its `/contact` link. Keeping the fields would have left editable copy that renders nowhere. The model change rides the next promotion to `main`.

**Not done.** There is no captions file and no Vimeo copy, so both slots are empty rather than borrowed from the offer film. A `.vtt` needs a transcript.

## 2026-11-01 — Five high vulns cleared on staging; Renovate had held both direct fixes for weeks (#310, `2efe931`; promotion #311)

**Why.** The team dashboard had Reddoor at Attention since 10-24: "5 critical/high vulns — Renovate has not fixed it since 2026-10-20". The operator asked to clear the dashboard's reds. Before trusting the dashboard, `pnpm audit` on `main` (`e888d46`) was run as a second source. It agreed exactly: 5 high, 8 moderate, 2 low, the same counts Turso holds.

**What they were.** Two were direct dependencies: `sharp` 0.35.4 (GHSA-wq5f-xc86-pv6w) and `vite` 8.3.2 (GHSA-587h-7wmj-h5pm). Three were in-range transitives: `brace-expansion` 5.0.9 (two advisories, via `@reddoorla/maintenance` › eslint › minimatch) and `source-map-js` 1.2.1 (via postcss).

**Why Renovate hadn't fixed them.** Neither PR was stuck by accident. #261 (`sharp`) has been open and green since 10-06, and the org preset's never-automerge rule for packages that reshape the graph (`sharp`, `@reddoorla/maintenance`, the imagetools chain) holds it for "a human + a green Netlify deploy preview". The 10-19 fleet `sharp` sweep fixed 14 production sites but left this repo's `staging` copy alone. #269 (`vite`) has been open and green since 10-21. This repo extends only `renovate-config` with `baseBranchPatterns: ["staging"]`, not the staging-flow preset, so every fix lands on `staging` and reaches production only through a promotion.

**One PR instead of two.** Merging #261 and then #269 would have conflicted their lockfiles (the 10-19 pairs did exactly that) and still left the three transitives. #310 bumps the `sharp` override to `0.35.5`, then runs `pnpm update vite brace-expansion source-map-js`. That moves `vite` to `^8.3.5` and brings rolldown, postcss and nanoid along with it. Locally, lint, check (0 errors), unit and build passed. On the PR, `ci / ci`, lighthouse and both Netlify deploy previews were green on head `ccd7b44`. It landed into `staging` with `land-prs.mjs --base staging`. `pnpm audit` on `staging` at `2efe931` gives 0 critical, 0 high (1 low, 3 moderate).

**A belief corrected on contact.** The first audit of "staging" after the merge still said 5 high. A `--depth=1 origin staging` fetch had not moved `refs/remotes/origin/staging`, so the audit read `f30455c`, the pre-merge tip. An explicit `+refs/heads/staging:refs/remotes/origin/staging` refspec gave `2efe931` and the clean result. Check the SHA you audited before believing a post-merge audit.

**Not done here.** The dashboard red clears on the first nightly after the operator merges promotion #311. After that, Renovate should close #261 and #269 as no longer needed.

## 2026-11-01 — No page is wider than a phone or a tablet: the footer's copyright line and the "20" lockup (P1-90)

The P1-90 fleet census (reddoorla/reddoor-maintenance#1876) found reddoorla.com scrolling sideways on 40 of 50 readings, every route at every width, and named `ScreenWidthImage`'s centred `div.absolute.top-1/2.left-1/2` (871px) as the culprit shared with CalTex and Vineyard. **The culprit was wrong.** That div sits inside a `w-screen overflow-clip` section and widens nothing; the census's walk listed the outermost element past the edge without asking whether an ancestor clips it. Hiding elements one at a time until `scrollWidth` dropped found the real source on every route: the footer's copyright line, `label text-nowrap`, one unbroken run of about 335px in a column of 294px at 320, 235px at 768 and 188px at 1024 (`lg:w-1/5`). The page measured 348px at 320, 871 at 768, 837 at 820 and 1130 at 1024. At 1440 the column ends at 1382px, so the line reached about 1452px and desktop scrolled too. The column is never wide enough for the line, so no breakpoint could keep it nowrap. It now wraps between words with "2006-2026," kept together: one line at 390, two at 320, 768, 1440 and 1920, three at 1024, always inside its column.

With the footer fixed, one case remained: `/twenty-for-twenty` at 320 was 332px wide. The visible "20" is 240px bold and about 312px wide, in a 294px column. It widened its centred lockup, and the lockup's `scale-110` sketch beneath it ran past the edge. The "20" now sizes against its column, `min(240px, 75cqi)`, which keeps 240px wherever the column is at least 320px wide, so only phones narrower than about 350px see it smaller. The desktop spacer copy of the "20" is outside the container and unchanged.

`tests/smoke/mobile-overflow.spec.ts` is ported from medical-solutions-of-texas#100 and tagged `@smoke`: it asserts what a visitor sees, holds no design value and has no fixed sleep. It covers the eight routes `global-setup.ts` already compiles, at 320/390/768/820/1024px. It fails on `scrollWidth > clientWidth`, or on painted text straddling the right edge, and skips text an ancestor clips to nothing on an axis it clips (the sr-only pattern). Before the fix it failed 32 of 40. Each fix reverted alone, run twice: footer, 32 red; lockup, 1 red (`/twenty-for-twenty` at 320).

Usage: recorded in the workspace journal entry for this session.

## 2026-11-03 — The landing-page inquiry modal renders Turnstile and forwards its token (#316)

**Why.** The reddoor site row in Turso has `require_turnstile = 1`, so central ingest stores any submission without a Turnstile token as `spam_auto` (`turnstile-required-absent`) and emails nobody, while the visitor still sees success. `/contact` rendered the widget. The inquiry modal did not, and `/api/inquiry` forwarded no token. That modal opens on `/medtech` and `/boise`, and on `/brand-friction-audit` through its offer hero. All 41 landing-page inquiries on record were lost that way: production, staging, previews and localhost, 11 of them from production (workspace `reports/2026-11-03-forms-spam-review`). `/brand-friction-audit` was not in the report. The maintenance coverage check found it (reddoorla/reddoor-maintenance#1898).

**The design.** The flow posts twice, the email and then the application, and siteverify accepts a token once. So the widget is mounted when the dialog opens, outside the frames, and stays mounted across them. Each submit takes the current token and resets the widget, so the next token is minted while the visitor answers the questions. It renders `interaction-only`: it takes no space unless Cloudflare wants a click. It uses the `compact` size under 300px wide, because `flexible` has a 300px floor and a 320px phone leaves the dialog 272px. `/api/inquiry` forwards the token in `_meta`, exactly as the `/contact` action does.

**What review kept finding.** All five review rounds (Opus) found a real defect, every one in the wait for a token, never in the widget itself:

1. Closing the dialog mid-wait sent the submit tokenless, and an interactive challenge failed open at 15s.
2. A close inside the 2.5s minimum fill time started its wait after the widget was gone, so it went up tokenless 15s later. The retry message was also wiped on reopen.
3. An unanswered challenge fires `timeout-callback`, the widget does not retry after it, and the submit sat on "Sending" forever.
4. `after-interactive-callback` fires on the click, before the token exists. A 15s timer landing in that gap failed open.
5. A challenge that appeared only after a 15s wait had given up left the widget marked down, so the application skipped the wait while the challenge was on screen.

The rule it converged on: a submit goes up tokenless only when there is no sitekey, or the widget truly cannot mint (api.js fails, render fails, or 15s pass with no challenge ever shown). Once a challenge has shown, only a token, a close or the 3-minute cap ends the wait. A close abandons the submit and brings it back with "The security check was interrupted. Please try again." The operator chose to land at the five-round stop without a sixth round (workspace `decisions/2026-11-03-1945-website-316-turnstile-fifth-round.md`).

**Tests.** `server.test.ts` has three new cases for the token forwarding. `inquiry-modal.spec.ts` has nine new `@smoke` specs on a fixture instance carrying Cloudflare's always-pass test key and a stubbed `window.turnstile`. Several use Playwright's clock, so the 15s waits and the 3-minute cap run without a real sleep. Every spec was shown to fail with its fix removed, or on the head before its round. Two first drafts asserted things that could not fail and were rebuilt: the token numbers, and a "nothing sent" check that a late route handler could pass.

**Belief corrected.** The brief asked for proof from "a test-mode submission whose stored turnstile outcome is pass". A `testMode` payload skips the Turnstile check and stores nothing, and `submissions` has no Turnstile column. The proof has to be a real staging submission.

## 2026-11-03 — `@types/node` is declared and satori is held at 0.35.0, so the lockfile refresh can land

Renovate's lock file maintenance (#314, into `staging`) went red on 2026-11-02 for two separate reasons, and both were reproduced locally on its branch. First, `svelte-check` found 39 errors in 20 files. They were all missing Node types: "Cannot find name 'process'", and "Cannot find module 'node:fs'" with its kin, in the config files and in `src/` files that import `node:*`. This repo never declared `@types/node`. Sharp, vite and vitest each list it only as an optional peer, and the old lockfile happened to resolve 26.2.0 for it. A fresh resolution installs no optional peer, so the types went away. Second, the build died with `ReferenceError: __dirname is not defined` inside `satori/dist/index.js` while prerendering the OG cards (`src/lib/og/card.ts`). The refresh had moved satori from 0.35.0 to 0.35.2, and 0.35.1 fails the same way. As a control, `staging` with satori 0.35.0 built in the same container.

The fix declares `@types/node` at `^24`, the Node the site runs on (`.nvmrc` 24.21.0, `NODE_VERSION` 24 on Netlify). The 26.x the old lockfile had was only what pnpm chose for an optional peer, and types newer than the runtime would type-check APIs that Netlify's Node 24 does not have. It also pins satori to exactly `0.35.0`. Review found that a bare pin would not stay put. The fleet preset groups every non-major update, so the next grouped Renovate PR would propose 0.35.2 and go red, holding every other update with it. So `renovate.json` now has a `packageRules` entry that disallows 0.35.1 and 0.35.2, and a fixed release still arrives in the group. Measured on `staging` at `916f8b1` with all three: `svelte-check` 0 errors and 0 warnings, `pnpm lint` passes, `pnpm build` passes, `pnpm test:unit` 907 of 907. Once this lands, #314 conflicts on `pnpm-lock.yaml` and Renovate rebases it.

## 2026-11-03 — `/api/inquiry` marks its message as site-composed, so ingest stops reading every lead as a duplicate

**Why.** With Turnstile passing (#316), a real headed staging submission at 12:40pm PT still landed `spam_auto`, reason `duplicate-body` (`sub_4bc17c8e…`). Central ingest marks a submission spam when its body matches, exactly or at 90% of its tokens, another sender's submission in the last 30 days. This endpoint writes step one's message itself, `Landing-page inquiry — opened from "The Diagnosis".`, the same for every visitor, and every application repeats the same question labels. On reddoor's last 30 days, a new visitor's step one matched 4 exact duplicates, and the two recent applications matched each other as `similar-body`. So only the first lead in any 30-day window got through; the 41 lost rows in the forms report had been masked by the missing token, which caught them first.

**The change.** Both submits now send `extra.composedMessage: true` and `extra.visitorText`; step one, which sent no `extra` before, sends only those two. `visitorText` is everything from the browser that is not on the survey's own question list (`questionsFor(surveyId)`): free-text answers, any label or option the survey does not have, and `step`. On a site that requires Turnstile, with a token that passed on the site's own host, central ingest duplicate-scans `visitorText` instead of the whole message, against earlier messages and earlier `visitorText` (reddoorla/reddoor-maintenance, the ingest fix). Genuine values are short (a step name; a URL, which the matcher strips) and fall under its 40-character and 25-token floors, so real leads never collide; a pitch typed into an answer is still caught.

**Two decisions.** The operator first chose this route over rewriting the message to be visitor-specific, which would still collide whenever two applicants' short answers lined up (workspace `decisions/2026-11-03-2043-reddoor-inquiry-duplicate-body-after-turnstile.md`). The first version flagged the whole message as site-composed. Review found that premise false for the application: the "Website" answer and the other free-text fields are typed by the visitor, so a bot with a solved token could deliver repeated copies of a pitch through them. The operator chose to scan the visitor's text (`decisions/2026-11-03-2108-reddoor-composed-flag-covers-visitor-answers.md`). That answer said the site would bound `step` to the page's known values. The first version claimed this endpoint had no list and put every `step` into `visitorText`; review round 2 showed a step title of 40 or more characters would then make every lead on that page an exact duplicate of the last. The list was there all along: the modal sends `campaign`, the industry page's uid, and the endpoint now reads that page's step titles from Prismic the way the page does (the icon-columns slice). A known step stays out of `visitorText`; an unknown one, or any step when the lookup fails, goes in. The same round found that `questionsFor` returned Object's own members for a `surveyId` of `constructor` or `__proto__`, which threw a 500 before the lead reached ingest; it now reads own keys only.

**Tests.** Eight new `server.test.ts` cases: the flag on both submits; `visitorText` holding the step and the URL but none of the survey's headings or options; a forged label or option landing in it; every answer counting as typed under an unknown survey id; a known step title left out; an unknown step counted; a failed step lookup still forwarding the lead; and prototype-key survey ids answering 200. Nine mutations, each shown red with its line removed. Two existing assertions pinned the old `extra` shape (step one had none; the application's was exactly `{ answers, smsConsent }`) and now include the new keys.

Usage: recorded in the workspace journal entry for this session.

## 2026-11-04 — The step-title guard now matches production titles; ingest's gate is back to a pass (#320, reddoorla/reddoor-maintenance#1919)

**The guard never fired.** The round-2 step-title guard kept Prismic's titles exactly as stored, and every live title ends in a colon: "The Diagnosis:", "The Rebuild:" and "The Rollout:" on both medtech and boise. The modal sends `stepLabel` with the colon stripped, so `knownSteps` never matched production content, and every step was counted as typed. It did no harm at today's 13-character titles, which sit under ingest's 40-character floor. It would have brought the original bug back the day an editor wrote a 40-character title: every step one on that page would be an exact duplicate of the last. All three review lenses found it independently in round 3, because the test fixture used titles without colons. Both sides now go through `stepTitle`, which trims and drops a trailing colon. The fixtures use the production shape, including a stray space after the colon. Nine named site mutations each turn a test red.

**Belief corrected, on the ingest side.** The previous entry says ingest honours the flag "only with a passing token". Ingest review round 2 widened that to "unverifiable" tokens. Rounds 4 and 5 then showed a bot can choose "unverifiable", either by replaying a token or by bringing one from its own Cloudflare widget, and either way one token delivered unlimited step ones with autoresponders. The operator restored "a pass on the site's own host only" (workspace `decisions/2026-11-03-2317-…`, option 1). This endpoint's code did not change for that; only its comment did.

**Filed, not fixed here:** #321 (bound the Prismic read on the lead path), #322 (a stale bundle's option strings count as typed) and #323 (`/api/book` forwards no Turnstile token, possibly binning every booking; unverified).

## 2026-11-04 — `@prismicio/svelte` 2 → 3 (this PR, into `staging`)

Part of the fleet majors sweep (reddoorla/reddoor-maintenance#1949, phase 2 group A), following the ERP pilot's recipe. Renovate's v3 PR was still "Awaiting Schedule" on the Dependency Dashboard (#120), so this one was cut by hand from `staging` at `48e8332`.

`@prismicio/svelte` goes from 2.2.2 to 3.2.0. `@prismicio/client`'s specifier goes from `^7.21.8` to `^7.23.0`, v3's peer floor, and the lock moves the client from 7.22.1 to 7.23.0 with it. That client move is the only reason the lock diff is bigger than on 29 Navy. One call site changed: `src/routes/slice-simulator/+page.svelte` still used the v2 `<SliceSimulator let:slices>` slot. On v3, `svelte-check` gives `'$$_rotalumiSecilS0.$$slot_def' is of type 'unknown'` for it (1 error), and the `{#snippet children({ slices })}` form clears it. Nothing imports `SvelteRichTextSerializer`, and nothing walks `childNodes` or siblings between slices.

Measured on Node 24.21.0, on this branch and on `staging` in a separate worktree. Both had lint clean, `svelte-check` at 0 errors and 0 warnings, the build green, and vitest `RUN v5.0.3` with 65 files and 918 tests. I diffed all 60 prerendered pages after normalising asset hashes, the kit version, the `__sveltekit_<id>` name, the CSP hash of the bootstrap script and every HTML comment. 11 pages match exactly. The other 49 (43 portfolio pages, 5 showcase pages and `/twenty-for-twenty`) differ only in having one fewer `<link rel="modulepreload">` in the head (`aura`: 40 → 39). With those lines dropped, all 60 are identical. The review found what the missing link was: `chunks/EVyND3I3.js`, whose whole body is `import{Ot as e}from"./D9EFwHrX.js";e();`, where `Ot` is Svelte's `enable_legacy_mode_flag`. v2's `SliceSimulator` was a legacy-mode component (`export let`, `<slot>`), and the package barrel pulled it, and that flag with it, into the Prismic chunk every page loads. v3's simulator is runes-mode, so the import went. No site component uses legacy syntax, and the chunks that still need the flag still import it themselves. So the change is not about where SliceZone pages sit: `/showcase/*` and `/twenty-for-twenty` carry no slice markers at all, and `/medtech`, `/boise` and `/brand-friction-audit` render a SliceZone and are unchanged. The v3 build carries 544 `prismic-slice-start` markers against 0 on v2, so the bump is really in the output. Normalising away every HTML comment is also what hides v3's one real markup change, those markers plus a few empty `<!---->` anchors: with comments kept, 52 pages differ.

The review (runtime, tests, deps) found only minors, all of them in this entry's first draft, corrected above: it said 50 and 10 where 49 and 11 were measured, it called the 49 "the pages that render a SliceZone", and it put the dropped link down to SliceZone bundling. In Playwright, 9 pages on both builds hydrated (`html[data-hydrated]`) with zero console errors and zero remounted `[data-slice-type]` nodes. The `@prismicio/client` 7.23.0 change to `dangerouslyGetAll` still goes through the site's override in `src/lib/prismicio.ts`, and its 6 tests pass. v3's package `PrismicPreview`, which this site mounts as-is, now loads Prismic's v5 toolbar, and `netlify.toml`'s CSP already allows its hosts. No live preview session was run, so one case is open in #327: a v5 share link that sets only `io.prismic.previewSession` and not `io.prismic.preview`, which `+layout.server.ts:15` keys on.

## 2026-11-04 — main brought into staging before the next promotion (this PR)

`main`'s only commit that `staging` lacked was the previous promotion's merge commit, 33583a4 (#324's promotion merge), so `main` was not an ancestor of `staging` and the next promotion PR would not have been a clean fast path. Maintenance's `scripts/staging-bring-main.mjs` merged `main` into a branch cut from `staging` at `2f57d24`, with the site's pinned pnpm passing the lockfile through `pnpm install --lockfile-only`. The merge is tree-identical to `staging` (`git diff origin/staging` was empty before this entry), so nothing a visitor sees changes. It lands as a merge commit, never a squash, so `main` is a parent; the promotion that follows (fleet majors phase 2, group A: reddoorla/reddoor-maintenance#1949) stays the operator's.

## 2026-11-05 — Logo soup follow-ups: Zero Labs shipped, `/digital` re-staged from the SVG, SummitTrek's colour mark found as vector (this PR; Prismic releases `auvXFhEAAAL2GQq2`, `auvcTxEAAHL2GRK3`)

Content landed in Prismic, unpublished. This PR records it and corrects `scripts/logos/README.md`.

**The Zero Labs release looked empty because the change had already shipped.** Release `auu-0BEAALLzGOdi` ("Logo soup: vector Zero Labs (Rubrik) mark") diffed to `{"results":[],"total":0}`. `logo_soup`'s history shows a new published version, `auvHkxEAACoAGPQq`, at 4:02pm PT on 11-04: 26 minutes after the staging session's journal and before the 4:56pm diff. Publishing a document takes it out of the release it was staged in, which leaves the release empty. Diffed against the previous published version (`ajMNmhEAACwABS39`, June), the publish holds exactly one delta: Zero Labs `logo_color`, `RubrikZeroLabs.png` → `rbXeKUpnk_TzXIUl_ZeroLabs-colour.svg`. reddoorla.com's HTML serves the SVG. Nothing was re-staged.

**Belief corrected: the industry pages do not carry their own rasterised Zero Labs mark.** The README said every page showing the brand re-stages through `fetch-assets` → `fit-logos` → `migrate`. The published `boise` page's `logo_grid` already points at `ZeroLabs-colour.svg` itself (since its 2026-09-29 publish, with `logo_width` 215), `medtech` does not show Zero Labs, and `brand-friction-audit` has no grid. Only the never-published `digital` page carries the PNG-pipeline copy: a 900×315 PNG upscaled from the 235px PNG. I did not run `migrate.mjs`. It rewrites the whole document from `data.json` into the Migration API's release (`afJ6WBAAABH-VhYH`, which `list_releases` does not show). Instead, `stageLogo`'s own step (SVG at density 300 → 900px PNG) and `fit-logos --industry digital` (`--check` passes) produced a new `logo-zero-labs.png`: ink 647×182 against the old 648×182, with a partial-alpha share of ink pixels of 0.428 against the old 0.577 (the knockout, already SVG-derived, is 0.428 too). It went up as asset `E8tZNvP-y3A-qBAQ` and was staged on that one field in a new release, `auvXFhEAAAL2GQq2`. The release shows `digital` as `new`, because the page has never been live: **publishing it ships `/digital`**, and its label says so. The migration release still holds the older copy, so publishing that one after this one would put the soft logo back.

**SummitTrek's two PNGs are the agency's own exports, and the colour one has a vector.** The MD5s match `SMT_Logotype_blk&dk-gray.png` and `SMT_Logotype_W&lt-gray.png` in Dropbox `/Clients/SummitTrek/01_Logos/FINAL/Logotype/PNGs/`. The README's "monochrome black" was wrong: TREK is gray `#736B69`. `FINAL/Logotype/PDFs/SMT_Logotype_blk&dk-gray.pdf` is five paths and no image. `pdftocairo -svg` converted it with only the viewBox changed (cropped on the ink centre to the PNG's 930×100 framing; the path data is identical). Against the PNG, the mean alpha difference is 2.74/255, and an overlay shows edge pixels only. It was uploaded as `Tq2-qiQBBcHI0A7C_SummitTrek-colour.svg` (served as `image/svg+xml` with the imgix params) and staged alone in release `auvcTxEAAHL2GRK3`. The negative stays the PNG. `SMT_Logos SQ 5x5_NEW.ai` artboard 10 has the right white and light gray, but its letter-spacing is 1–3px off along the word (16.5/255 against the PNG). Artboard 9 has the right geometry with a 57% gray TREK, not 85%. Neither is the live mark, and recolouring would not be published artwork.

**Honest accounting.** SummitTrek was never visibly soft: 930px of source in a 198.71875×21.5 CSS px slot is 2.3× what a 2x screen draws. Production screenshots at 1440px, 2x, with the `<img>` src swapped, are close to indistinguishable. My first "before" looked washed out, but that was the logo grid's reveal animation caught mid-fade: retaken with `reducedMotion: 'reduce'` and a settled page, the opacity is 1 and the two match. This swap gives format consistency, not a visible fix. The Zero Labs grid swap on `/digital` is the visible one.

**Tools.** In the cloud container `PRISMIC_WRITE_TOKEN` is `the-pointe-burbank`'s (`PRISMIC_REPOSITORY_NAME` says so). Reddoor's token is `REDDOOR_PRISMIC`, proven with a read (`getAssetTags`) before any upload.

## 2026-11-10 — The MedTech funnel gets Tim's Meta Pixel, consent-gated (#332)

Tim sent the pixel on Mon 11-09 and an updated one, "Reddoor Creative MT" (`4257052441251456`), on Tue at 9:19am PT. Meta's advice was to install it only on the funnel pages to be tracked. Tim asked about moving the pages to `medtech.reddoorla.com`, and the operator answered "we'll just consent-gate it". The operator then widened the scope from Meta's "landing and offer page" to every funnel page. The list is now `/medtech`, `/brand-friction-audit` (the offer: the `offer_hero` "MedTech Founders" document, now published on master), `/schedule` and `/not-a-fit`. Exact paths: `/boise` is another funnel and stays out.

The gate copies Gallery Sonder's load-after-accept model (its `CookieConsent.svelte`, the `cookieConsent` key, PageView only), with one deliberate change: a bar instead of Sonder's full-screen modal. Sonder's modal blocks the page three seconds in. On a conversion page, that blocks the very visitors the pixel exists to count. The fleet has no consent banner by design. This bar exists only because a pixel landed on these four pages.

Two fbevents defaults had to go, or "funnel only" would have been false after one Accept. `disablePushState` matters because fbevents fires its own PageView on every `history.pushState`, so a visitor who accepted on `/medtech` and clicked to `/` would have been tracked there. `autoConfig` comes off because it scrapes clicks and form fields into automatic events.

**Defects the review caught** (one Opus pass over wiring, defensive, behaviour and scope):

- **Critical.** `readConsent(localStorage)` evaluated `localStorage` outside the try. With site data blocked, reading the global itself throws, and the bar is mounted in the root layout, so every page would have failed to hydrate. The unit test passed only because it threw from `getItem`, not from the access. Both functions now take a getter, and a test throws from the getter.
- **Major.** The bar sat at z-40, above the z-30 menu overlay, which is an aria-modal focus trap: its buttons were visible but out of reach of Tab. It is now at z-[25].
- **Two majors in the tests.** `toContainEqual` let a double PageView pass, and nothing exercised SPA navigation, the part of the contract most likely to break. Counts are now exact, and a test client-navigates `/medtech` → `/schedule` → `/` → `/about` and expects exactly 2 PageViews. Deleting the effect's `void pathname;` turns that test red, and only that test.

Mutations on the first version: ignoring consent turned 3 smoke tests red; treating every path as funnel, 1 smoke and 7 unit; dropping the PageView, 2 smoke and 1 unit; leaving autoConfig on, 1 unit.

**Belief corrected on contact.** "Checked headless, the pixel fires PageView" cannot be seen as a `/tr` beacon. On the deploy preview, fbevents.js and Tim's `/signals/config/4257052441251456` both loaded with no CSP violations, and no `/tr` request followed. Is our code at fault, or is fbevents suppressing headless? The control was Sonder's production pixel, known to work, in the same headless browser: the same two scripts, and no `/tr` either. So the strongest headless evidence is the queue being drained (`callMethod` set) after the config loads. Seeing the PageView itself is Tim's Events Manager's job. Workarounds that hide the automation from fbevents were refused as bot-check circumvention, rightly; none was used.

CSP: `script-src` gains `connect.facebook.net`, and `connect-src` gains `www.facebook.com`. A first draft also put `connect.facebook.net` in `connect-src`, but every request to it is a `<script>`, so it came out. No privacy page exists on reddoorla.com; that is flagged to the operator, not written. The minors are filed as reddoorla/reddoor-website#333 (no way to withdraw consent) and #334 (fbevents duplicate-PageView and form-POST fallback, unverifiable headless). Out of scope and left for later: the questionnaire's Meta-to-CRM sync that Tim mentioned, and CAPI.

Usage: $4.53, 648/40099 tokens, 11159947/205063 cache, rate limit allowed (reading at 9:53am PT, before this commit; the hand-back has the final figure).

## 2026-11-10 — The audit report tells a check that ran and failed from one that never ran; the four #893 gaps asserted on producer payloads (reddoorla/reddoor-website#340)

**Why.** The producer-shape tests carried four "known coverage gap" tests, because the five producer fixtures varied which keys exist but never the values that pick a branch. reddoorla/reddoor-maintenance#2022 adds two runs of today's producer whose stubbed dependencies take the other branch. With those fixtures, each gap test became an assertion on the sentence a prospect reads, with every expected number read out of the raw payload by its path:

- "We could not check." for the robots.txt that timed out;
- "It turns away GPTBot." for the one that blocks it;
- "We read 3 of the 3 pages we crawled for this check; your sitemap lists 12.";
- "Named in 2 of 3 buyer searches." after one of three category probes died.

**Defect, named.** The first gap was not just untested, it was wrong. `stage()` mapped `{ok:false}` to the same `null` as an absent stage. So on `adverse-unmeasured`, where two branded answers were captured and the accuracy model call then failed, the source check printed "no assistant answer about Acme Roofing was captured to check against". The oldest payload gets the same sentence for never having run the check. The brief's mutation, "make `stage()`'s failure branch read as 'not run'", described the code as it stood, so no test could have turned red on it. That made it a stop, not a fix. Asked at 10:09am PT; the operator chose "add it everywhere".

The view now carries `failedStages`: a stage is `{ok:false}` with an error that is not one of the producer's four exported skip messages, which are copied verbatim, em dashes included. The source check, site health, the visibility test and the goal check use `gapClause` for their empty states. The method section, on the web report and the print sheet, names every failed check. A second defect turned up on the way: the print sheet's "Does it work" printed "Every check on whether the site works came back clean" whenever no health row existed, both for a run whose checks failed and for one that never ran them.

**Beliefs corrected on contact:**

- The bit-7 fix test asserted a non-empty `addresses` on every fix. The producer's type is `string | null`, and `measured-fixes.ts` writes `null` on its "Let GPTBot read your site" fix, which the first five fixtures never carried. The operator approved matching the type (10:37am PT). The test still requires one string per payload.
- Dropping `=== true` on `crawlerAccessMeasured` changes nothing on any producer payload: the field is always a real boolean, and `false` stays `false`. Only a payload missing the key tells them apart, so that is the test.
- The first mutation run reported all eight mutants surviving. vitest prints its failure list on stderr, and the harness read stdout. Rerun with a no-op control (stayed green), all eight were red.

**Left open.** Review round 1 found that `Report.svelte` mounts Standing and GoalFit only when their data exists. Their new failure copy is therefore unreachable today; the method section is where a visitor reads it (reddoorla/reddoor-website#341). The site-health clause also overstates when only some of its stages failed (#342). The five old fixtures are not regenerated: the producer has since added `pagesWithTruncatedAnchors: []`, and that drift predates this work.

Usage: not readable (`get_session` carries no usage figures in this session).

## 2026-11-10 — The MedTech pixel's PageView gets its Conversions API copy (#337, `2cb6fa9`)

Tim needed Meta's Conversions API (CAPI) alongside the browser pixel from #332. The server sends the same event the browser sends, with the same id. The browser gives each PageView a fresh `eventID`, then posts that id to `/api/meta-event`. The endpoint forwards the event to Graph v27.0, so Meta keeps one of the pair. It does nothing until the operator sets `META_CAPI_ACCESS_TOKEN` on the production site. The token, and the one-time Test Events check after it is set, are his and Tim's (steps in reddoorla/reddoor-workspace `drafts/2026-11-10-medtech-capi/tim-steps.md`).

**Why only PageView.** #332 tracks nothing else. The brief expected a `Lead` with hashed email and phone. The hashing exists in `$lib/server/metaCapi`, but no form sends it: a form event would hand Meta a lead's contact details, and reddoorla.com has no privacy page. That is the operator's call.

**Beliefs corrected on contact.**

- _"Wait for fbevents.js to load, and the cookies will be there."_ False. On the deploy preview with the real fbevents.js, the first build posted 53ms after Accept with no `_fb` cookie. Even the load-gated build posted before Meta's pixel config arrived (1754ms against 2100ms cold, 427ms against 436ms warm). fbevents writes `_fbp` and `_fbc` only after the config. The shipped build waits for `_fbp` (every 100ms, up to 2s) and posted at 905ms, carrying `_fbp` and `_fbc=fb.2.<ms>.<fbclid>`.
- _Playwright's `request.headers()` shows the cookies._ It doesn't; `allHeaders()` does. My first reading of "no cookies" proved nothing until the probe switched. The timing argument held on its own.
- _Graph's version._ Meta's example says v27.0, and its changelog page said v26.0 was the latest. Graph itself answered v26.0 and v27.0 and called v28.0 unknown, so v27.0 it is. A bogus `access_token` in the JSON body answers code 190 (invalid), so Graph reads the token there, and it stays out of the URL.

**Defects the review caught.** Three Opus lenses per round. Round 1 had three majors:

- `event_source_url` was the full href. CRM links land on `/schedule?first_name=…&email=…&phone=…`, and the browser posts before `stripQueryParams` runs. Meta now gets origin and path only, and the client sends only origin, path and `fbclid`.
- The post went out before fbevents could write any cookie.
- Two smoke tests clicked Accept against the real endpoint, so a developer's own token would have sent test PageViews to Tim's pixel.

Round 2's one major was the config-timing gap above. Round 3 was minors only, filed as #344–#347. Also filed:

- #338: no rate limit on the public endpoint;
- #339: a visitor leaving during the wait loses the server copy;
- #343: #332's browser pixel keeps a CRM link's details out of its page URL (`dl`) only because the strip wins a race. That margin measured 55ms warm, and no leak was observed.

**Mutations.** 19, each red: consent ignored on either side; the server minting its own id; email hashed raw; a throw or a send without the token; the full URL to Meta; no fbclid fallback; no `_fbp` wait; the token back in the URL; and the rest in #337's table.

**Process notes.** #335, named in the brief as the pixel PR, was a history-only bring-main; the pixel was #332. The operator had already merged the promotion #336 (10:37am PT) before #337 landed, so a fresh bring-main (#348) and promotion follow. The container's pinned Playwright has no browser installed, so the smoke spec ran through a throwaway config pointing at `/opt/pw-browsers/chromium`.

## 2026-11-10 — Meta `Lead` on a completed MedTech application, browser and Conversions API, with in-site guards and a disclosure at the submit button (branch `claude/medtech-capi-lead`)

The operator chose (11:49am PT) to send a `Lead`, with hashed email and phone, for a completed inquiry application on the MedTech funnel, and then (about 12:05pm PT) how far to guard it: in-site guards now, with the real fix filed as reddoorla/reddoor-maintenance#2027, and one line of disclosure at the submit button. Both decisions are in reddoorla/reddoor-workspace `decisions/` (`2026-11-10-1947-…` and `2026-11-10-2000-…`). This entry replaces the unmerged one that the first implementer wrote on this branch; that one said "not pushed" and carried its own session's usage.

**What it does.** The browser and the server share one event id per wizard session. `decideLead` takes it as the contact frame opens, a retry after a lost response reuses it, and `resetSession` clears it. The application post carries it as `metaLead`, and `trackLead` puts it on the pixel as `eventID` after a 200. The server copy goes out from `/api/inquiry` only for a completed application (step one is an email capture and sends none), not in test mode, with a well-formed accepted tag, a user agent, a Turnstile token string, a same-origin funnel `sourceUrl`, and a valid `_fbp` cookie. Last comes a limit of 3 Leads per client per 10 minutes. It starts beside the CRM sync, not after it, and the response waits for both. Every failure on that path still answers success, because the application is already in ingest. A budget "No" counts as a Lead on purpose: a Lead is a submitted application. The line "We share a hashed copy of your email and phone with Meta to measure our ads." shows under Submit Application only when `leadTag` is set, so the notice and the Lead are one decision.

**Why the guards are weak, and what was accepted.** Consent lives in the visitor's `localStorage`, so the server takes `consent: "accepted"` on trust, and ingest's client returns `{ok, id}` with no spam verdict. A forger can fake the token and the `_fbp` strings. The `_fbp` check also costs every visitor whose blocker stops fbevents.js their Lead: the server sends none either, which is the case a server copy usually exists for. The Meta-contract reviewer argued for dropping `_fbp`. The decision file had named this cost and the operator chose it, so it stands. The limit is in memory per function instance. A Netlify instance serves one request at a time, so parallel posts land on fresh maps: it bounds a sequential run, not a burst.

**Defects the reviews found, named.** Three Opus rounds of three lenses ran. Round 1 was dirty (before this session; see the PR): the retry minted a new id, the modal glue had no test, and the Lead ran after the CRM sync. Round 2 was dirty with one reproduced major: the limit keyed on the full address, so one IPv6 client could use a fresh address in its /64 for every post. `reddoorla.netlify.app` answers on AAAA records, and its own origin passes the same-origin check. It now keys IPv6 by /64 (`limitKey`) and IPv4 by address. Round 3 found no behaviour defect.

**Tests that tested less than their names.** This is the most useful lesson of the arc. Each new guard silently masked an older test that posted without what the guard needs:

- the token guard made the step-one test pass for the wrong reason: mutation 5, found again by the final mutation run;
- the `_fbp` guard did the same to the malformed-event-id test;
- the concurrency test passed with `await leadSent` deleted, because the stubbed Graph finished in microtasks before the response; it now ends on a timer after the CRM has ended.

All three were found by mutating the code, not by reading the tests. After any new early-return guard, re-run the mutation table.

**Mutations.** 26 on the final head, each red: consent ignored on either side; the server minting its own id; email not normalised; a throw without the token; Lead on step one; the full URL to Meta; off the funnel (server and browser); test mode; another browser id; malformed `_fbp` forwarded; phone unhashed; a bad id accepted; cross-origin; no user agent; a Lead on ingest failure; `_fbp` not required; no limit; the limit before the other checks; IPv6 by full address; the response not waiting; Lead then CRM serially; the disclosure always or never shown; a new id on retry.

**Measured.** The disclosure's `#6e6f72` on the white panel is 5.0:1 by the WCAG formula; the round 1b plan said 4.6:1, and that figure was wrong. On staging at 12:31pm PT the PageView check passed: 0 Facebook requests before Accept, one `/api/meta-event` post 490ms after it with `_fbp` and `_fbc`, answered 204. Playwright reports that keepalive post as `ERR_ABORTED`; Chromium moves keepalive requests to the browser process. Only routing it (`route.fetch()`) shows the 204. A check that waits on `requestfinished` reports a working endpoint as silent.

**Filed.** reddoorla/reddoor-website#353–#362, among them: no `external_id`; `fbc` built with the current time; deploy previews if the token ever leaves Production; a declined-then-accepted visitor getting no Lead; the browser Lead on a honeypot accept; the disclosure naming only email and phone; Meta's health-site event restrictions. Also reddoorla/reddoor-maintenance#2027 for the ingest verdict.

Usage: $12.92, 3542/200395 tokens, 36649219/1259609 cache, rate limit allowed (this session only; the implementer's own session, before this one, is not counted)

## 2026-11-10 — Video on R2, stage 1: one Prismic upload becomes R2 renditions, a poster and captions (branch `claude/video-r2-stage1`, this PR)

**Why.** Prismic's Free plan locks a repository past 100 GB of bandwidth a month, and Tower's CDN has refused video since 11-03. Until now, Reddoor staff hand-ran `reddoor-maint video` and uploaded four files per video, which a client editor cannot do. The operator chose to build on Cloudflare R2 rather than buy Mux (workspace `decisions/2026-11-10-1741-video-hosting-one-upload.md`). The goal is that an editor uploads one file (100 MB or less, Prismic's cap) into the video field and publishes, and everything else follows. reddoorla.com is the pilot, not Williamson: Williamson has only background loops, so it could never show a player video with captions.

**What it does.** `netlify/functions/prismic-video.mts` takes Prismic's publish webhook and checks its secret. It finds new video media links, classes each one as `background` or `player` by its slice (`src/lib/video/pipeline-rules.json`), and dispatches `video-encode.yml` through the workflow-dispatch API. That workflow runs `reddoor-maint video-pipeline encode` from `@reddoorla/maintenance` 0.117.0 (reddoorla/reddoor-maintenance#2029). It encodes background as 1080 mp4, webm, phone-720 and poster with no audio, and player as 1080 and 720 with AAC audio, a poster and Whisper WebVTT captions. It writes everything to R2 under `media.reddoorla.com` with a `manifest.json`, then calls the build hook. At build, `video-renditions.ts` reads each manifest and `videoFor` serves the R2 files when they exist, else the Prismic URL. `video-pipeline-stuck.yml` opens a `video-pipeline` issue hourly when a video has sat on Prismic for over an hour. `media.reddoorla.com` is in `media-src` in both `headers.ts` and `netlify.toml`.

**The token is Actions-only.** The first draft used `repository_dispatch`, which needs Contents: write. On a public repo, with the token sitting in Netlify env, that is a push credential. Dispatching the one workflow needs only Actions: read and write. That can still dispatch the repo's other workflows and disable workflows, which the operator's checklist says.

**Six review rounds, all on Opus with three lenses (wiring, security, tests).** Rounds 1 to 5 were dirty, and the five-round stop held the branch for the operator, who chose one sixth round on the round-5 fix alone. The defects, in order:

- round 1: a player slot could play a muted background rendition, manifest reads forwarded visitor cookies and were unbounded, and a blocker that came from testing against a stale tarball of the library;
- round 2: a failed R2 read was memoised for five minutes, and the SSR budget could exceed Netlify's limit;
- round 3: the degraded read was still memoised at the body phase, and nothing checked CORS after an encode;
- round 4: the body-phase failure was not treated as degraded, and the CORS check sent HEAD, which a GET-only CORS rule does not answer;
- round 5: the relay's 8 s per-request budget did not cover Prismic's `getDocuments`, so a hanging Prismic ran the function into Netlify's 10 s limit. The repro was still pending at 2000 ms. `72e76aa` bounds it, so a hang now answers 500 inside the budget;
- round 6: clean. Its minor 1 is folded in: the already-aborted path now catches the Prismic read it drops, which would otherwise be an unhandled rejection. Its minor 2 corrects `72e76aa`'s message: the "own budget" test catches a lazily cached signal but not a hoist of `AbortSignal.timeout(8000)` to module scope, which would abort every request on a warm instance past 8 s.

**Beliefs corrected on contact.**

- `crossorigin="anonymous"` on the player means CORS is not optional for captions only: without a CORS rule on R2, every player video fails. The encode workflow now checks CORS with a GET after each upload and fails, naming the rule.
- The editor's `video_mp4_mobile` field looked like a place for a deliberately different mobile cut. A read-only query found 11 slots across 10 published videos, and all hold the recipe's own `<stem>-phone-720.mp4` downscale. So R2's phone rendition winning drops nothing, and the operator chose to keep it.

**Gates against the published 0.117.0:** `pnpm check` 0 errors, 991 unit tests, lint and build all pass. Site mutations, all red: dropping the `needsEncode` filter, a bogus flag on the encode line, `--site reddoor-web`, and `--forse`.

**Open, and not this PR's.** Nothing works live until `staging` is promoted to `main`, because the webhook dispatches against `main`. After that comes the operator's setup:

- the Cloudflare account, R2, the `media.reddoorla.com` domain and CORS;
- the five repo secrets and the two Netlify variables;
- the Prismic webhook, set last;
- the backfill of the 11 existing videos (9 background, 2 player), one `video-encode` dispatch each.

The Done-when, one real player upload served from `media.reddoorla.com` with captions, waits on all of that. Accepted gaps: OfferHero and BookedPage cannot take the R2 poster.

Usage: $2.27, 1585/15344 tokens, 5541559/142864 cache, rate limit allowed (this continuation's session only, read at 2:12pm PT; the four earlier sessions' figures are in their workspace journal entries).

## 2026-11-11 — Every player's captions start off; a viewer turns them on (#369, branch `claude/captions-default-off`)

Tim, in Discord at 8:51am PT: the offer video on `/brand-friction-audit` printed its words twice, because the clip has them burned in and the player also showed its WebVTT track. Tucker, 11:50am PT: burned-in words already count as captions, so the player's own default to off. The cockpit settled it as off everywhere, still available, no caption file deleted.

**Why it showed.** Every self-hosted player goes through `Video.svelte`, and its `<track>` carried `default`, which makes the browser's automatic track selection show it. Production, clicked through by script: track present, `default`, mode `showing` on load, 83 cues. The preview of this PR: no `default`, mode `disabled`, and turned on, `showing` with the same 83 cues. The four `video_captions` placeholders that told editors "Shown by default" now say the opposite.

**Beliefs corrected on contact.**

- _"Vimeo shows its auto-generated track by default"_ (the 2026-10-26 entry). Not in a fresh browser. On the real embed of the offer clip (1238093596), read through player.js `getTextTracks`: no message read `disabled`; `enableTextTrack({language: "en-x-autogen", kind: "subtitles"})` read `showing`, which proves the reader can see it on; enable then `disableTextTrack` read `disabled`; `disableTextTrack` then enable read `showing`. The first enable attempt passed a bare language string and got `error`; the argument is an object. So the Vimeo half of this PR, `disableTextTrack` from `VimeoEmbed`'s interactive embed, is a guard for whatever else turns the track on, not the fix for what Tim saw. Round 1 of review raised it as a major on the journal's word, and the measurement came after the fix.
- _"A test can read the track mode any time after load."_ The self-hosted test reads it only after `readyState >= 1`. My first comment said the spec guarantees selection before that; round 1 found the spec says no such thing. The real reason is ordering: the `<video>` is server-rendered, so selection is queued at parse time, before hydration lets the player fetch.

**Defects the reviews found, named.** Three Opus rounds. Round 1 was dirty: the Vimeo fallback (major, above) and the spec claim (minor). Round 2 was dirty with one real major: a server-rendered Vimeo iframe can load and post `ready` once before hydration attaches anything, so `disableTextTrack` was never sent. It now also goes out as the effect starts (dropped, with a Chromium console warning, if the frame has not navigated; `load` or `ready` sends it again). The first stand-in player re-posted `ready` until answered and hid this; posting once, the test fails 3 of 3 without the effect-start send (`Received array: []`). Round 3 was clean, with four comment minors folded in.

**Mutations.** On `Video.svelte`: `default` restored (got `captions:showing`), the track removed (`none`), no `src` (`showing:` with no cue), `kind="subtitles"` (`subtitles:disabled`): all killed. On `VimeoEmbed.svelte`: the method renamed (`["noop"]`) and the effect-start send removed (`[]`, 3 of 3): both killed.

**Honest accounting.** Axe on `/dev/a11y-fixtures` and `/dev/video-fixture` is identical to `main` (0, and the fixture's own 3 landmark findings). Playwright ran locally on the container's Chromium 1243, not the pinned build. One combined local run failed offer-hero's "does not scroll" test on `toBeInViewport`; it passed 3 of 3 alone on both `main` and this branch, the fake player there ignores the new message, and the same combined run then passed 27 of 27. Not fixed here. Only the offer clip is known to have burned-in words; the booked page's clip was not checked, and it now shows captions only on request.

Usage: $12.73, 1859/92518 tokens, 29945137/706836 cache, rate limit allowed (read at 4:48pm PT; refreshed then, on the operator's word, as the real edit that starts fresh CI runs after the 12:24pm PT org-wide runner stall left this PR's runs stuck in `queued`)

## 2026-11-23 — The name-collision finding follows the branded answer's own verdict (#375)

A prospect's report opened on "Asked about you by name, the assistant is not sure which X you are. It described two other businesses with a similar name", and Fix 1 was "Say which X you are". That prospect's stored answer named the business first, with its city, its work and its site, and then said a cancer biomarker and a billing credential share its initials. The assistant was sure. Nor were the "two other businesses" businesses at all.

**Why it fired.** This is not the P1-77 path. P1-77 narrowed the namesake rule, which works on cited domains, and that holds: the namesake here was null. This finding comes from the audit's LLM conflation verdict. Its definition, "more than one business under this name", was written around our own audit, where the answer really could not tell which of several same-named studios was meant. The renderer then printed fixed sentences around any `detected: true` and called every other name a business. Nothing Reddoor-specific was loaded in production: a grep of the report code, the route and the producer found Reddoor only in tests. The carryover was the definition and the words.

**What changed.** The producer (reddoorla/reddoor-maintenance#2245) records `settled`. The lead finding, the block, its Fix 1 and the "knew who you are" pass now all ask `nameUnsettled`, which needs `settled === false`. A row stored before the field existed reads as settled, because its old flag is not evidence. The words list what the answer described, in its own terms. The namesake sentence says "site", because that rule only ever sees a domain. With no business name on record, the heading reads "which one you are" rather than "which your business you are". The block's heading and sentence are `composed:collision.heading` and `composed:collision.detail`. The editor already handled `composed:` keys, so it can now reword this block per report, and nothing new was built for it.

**Measured.** Of 74 stored reports, 4 printed the block. The 4 rows' verdicts were re-judged with the fixed prompt (operator's call; a dry run first, which wrote nothing). The instrument passed on known input: the sure answer came back `settled: true`, and the three that ask "which one do you mean" came back `false`. Only that field was written. On this branch, 1 report loses the finding and 3 keep it in the new words. No other fix moved, and no read receipt moved. Mutations: the old detected-only rule (3 tests red), "businesses" back in the lead (2), the old block sentence (2), and the print sheet gated on `detected` (1).

**Belief corrected.** "Detected" had come to mean "unsure". An answer can name a namesake precisely because it is sure.

## 2026-11-23 — No report token in a tracked file; our own report's token rotated (B-06, `claude/b06-no-report-tokens`)

A report's 22-character token is the whole credential for reading it, and this repo is public. Our own report's token had been in this journal since 09-16, in the entry on Tim's MarkUp round, and twice more as a bare word: in the PDF leave-behind entry and in an example in the 09-08 og-cards plan. It was finding B-06 of the 11-23 audit-system review, along with a client's token in reddoor-maintenance's public journal.

**Rotated first, scrubbed second.** Git history keeps a scrubbed token, so the row got a new token before anything here changed. The old and new values are recorded only in the private workspace. Through maintenance's JSON route, with the edit-session header so no read receipt was stamped, the old token answers 404 and the new one 200. Then the two journal lines were redacted to say the token was rotated, and the plan's example became the fake token the layout test already uses. Those two lines are the one deliberate exception to "history is never edited": they lose a credential and assert nothing new. Everything else they say is untouched.

**The check.** `scripts/no-report-tokens.test.ts` runs in `pnpm test:unit`, so it is in the `ci` gate. It reads every tracked text file and fails on exactly 22 token characters after any route that takes a token (`/audit/`, the `/r/` redirect, `/api/audit-report/`), with slashes optionally JSON-escaped, or after a stored row's `"token": "`. On a failure it prints the route and only six token characters, since CI logs are public. Review round 1 widened it from `/audit/` alone. Fake tokens pass: the one the layout and fetch tests share, and one character repeated, which `generateToken()` never makes. Before it was trusted, it was proved both ways:

- On a synthetic token built at runtime, it found the token on every route shape and ignored placeholders, wrong lengths and fake tokens.
- On the unscrubbed tree it failed, naming exactly the 09-16 line.
- After the scrub it passes.

It does not catch a bare token with no route before it, because a bare 22-character base64url string is too common a shape to fail CI on, nor a percent-encoded route or a `token=` query parameter. Nor does it see commit messages or PR bodies, which are not tracked files. The companion change for maintenance is reddoorla/reddoor-maintenance#2252.

## 2026-11-23 — A report nobody has read cannot be opened, and the editor saves from a browser (W1, branch `claude/w1-approve-before-link`)

Why: the 11-23 review of the audit system found that a finished run became a public link the moment it was saved, that a report known to be wrong could not be taken down, and that the one tool for correcting a report could not save. Maintenance's half (same branch name there) makes every finished run a draft that its JSON route 404s unless the caller presents `PROSPECT_EDIT_TOKEN`; this half is what lets the operator still see and fix one.

The editor had never saved from a browser. The edit cookie was set with `path: "/audit"` and the save posts to `/api/audit-edit`; under RFC 6265 a cookie scoped to `/audit` is not sent to `/api/…`, so the handler never saw it and every save answered "Save failed (404)". Nothing caught it because the unit test stubs the cookie jar and the six browser tests in `edit-mode.spec.ts` skip without `E2E_AUDIT_TOKEN`, which is set nowhere. The feature's own end-to-end proof in September posted to maintenance directly, past this hop. The path is now `/`. `edit-save.spec.ts` is the first `@smoke` test that saves an edit in a real browser: the Playwright config starts `tests/smoke/maintenance-stub.mjs`, a forty-line stand-in for maintenance's two report routes, and points the dev server at it with throwaway keys, unconditionally unless `E2E_AUDIT_TOKEN` is set, so a smoke run can never reach a real report store. Putting the cookie path back to `/audit` turns it red (expected 200, received 404 on the save).

`loadReport` now sends the edit token upstream only when the cookie is VERIFIED against `REPORT_EDIT_KEY`. Its mere presence still skips the read receipt, as before, but a forged cookie gets exactly what the public gets. A 410 from maintenance carries the newer report's token for a superseded link, and the loader redirects there (307, keeping `/print` or `/edit`); a 410 whose pointer is not token-shaped is a 404.

The override map takes `hidden: true` on a row key (`analyze.data.fixes[2]`, `siteChecks.data[0]`, `accuracy.data.assertions[1]`, `accuracy.data.sources[3]`, `goalFit.data.requirements[0]`) and on `accuracy.data.conflation`. A hide is checked against the row's stored identifying text, the same stale-original guard the rewordings get, and removing rows happens after the text overrides, because those are positional and removing first would shift their indices. Hiding a site check takes its health row and health fix with it; hiding the collision block takes the callout, the collision headline and the collision fix together. The edit bar has a "Hide a row" list and a "Changes" list with Revert, and says "Draft, not approved" on a draft.

`headlineFinding` no longer says "Everything we can measure on your site checks out" when the analysis, the visibility test or the accuracy check ran and failed; it says which parts did not run (kind `incomplete`). The review found eight stored reports leading with "checks out" while their analysis had failed on an API usage limit, five of them with no AI answers behind them at all. A stage skipped on purpose (`--no-probes`) is not a failure and still allows all clear.

Mutations, each turning one named test red: cookie path back to `/audit` (the browser save); ignoring `hidden` in `applyOverrides` (a hidden fix absent from `allFixes`); dropping `analyze` from the all-clear guard (the failed-analysis headline).

Deploy order matters: this half must be on `main` before maintenance's lands, or the editor cannot open a draft (no bearer sent) and a superseded link would 500 instead of redirecting.

## 2026-11-23 — W1 review rounds 1 to 7: what changed after the entry above (#379, `claude/w1-approve-before-link`)

The entry above was written before review and is left as it was. Seven rounds of review changed what it describes; the first six were dirty.

Round 1 found that a row the operator hid was still in the reader's page: SvelteKit serialises `load` data for hydration, so a hidden fix sat in `__data.json` and view-source. Readers now get the payload with every override already applied on the server, and only the `composed:` entries, which name sentences this repo writes and can be matched only at render time. The editor alone gets the stored payload and the whole map, to show and revert. The same round made the smoke spec's tokens per run, after it failed 2 times in 40 at six workers by racing itself.

Round 2 found that those composed entries still carried `original`, the sentence a rewording replaced, so a rewording written to remove a wrong claim still shipped the claim. A reader's entry now carries a digest of it (`originalDigest`), which `composed` compares instead. The same round stopped the last row of a section from being hidden: hiding all of them made the page state a measurement gap that never happened. Hidden rows stopped being edit targets.

Round 3 found two more, both reproduced. A run whose page checks failed still said "checks out": the producer writes the analysis as "skipped — the checks stage failed", which is on the list of deliberate skips, so the guard never saw a failure. `checks` is now one of the stages all clear needs. And a rewording that no longer rendered (written against a row later hidden, or data that changed) was withheld from the page but its text still shipped. A reader now keeps only the composed entries whose line displays their text with the current map, which is the renderer's own test. `composed:goalVerdict` is wrapped inside `GoalFit.svelte` and is not an edit target, so the filter computes that line itself; without it a valid goal-verdict rewording would have been dropped, and a test pins that. A 410 that points back at its own token is now a 404, not a redirect loop.

Mutations for round 3, each turning its test red: dropping `checks` from the guard; shipping every composed entry; leaving the goal verdict out of the filter; following a self-pointer.

Round 4 found that round 3's filter dropped health-fix rewordings that did render. The renderer looks a health fix up by its row (`composed:healthFix[viewport].title`), and the edit list had always offered it by position (`composed:healthFix[0].title`), a key nothing reads. So the filter, built on the edit list, threw away the row-keyed ones, and every health-fix edit an operator saved from the browser had never rendered on any page, the editor's included. The edit list now keys health fixes by row, through `healthFixEntries`, which `healthFixes` also uses. A test saves each health-fix target under its own key and checks it renders; putting the positional key back turns it and the reader test red. Any positional health-fix entry already stored stays dead, as it always was. The same round stopped the goal-verdict line being kept where `GoalFit` shows no verdict (no goal fit, or an unknown goal).

Round 5 found that round 3's filter had a second hole. An operator who emptied a composed line saw it gone in the editor, because `composed` returned the empty text, but the filter lists only lines with text, so it dropped the entry and the prospect read the generated sentence. `composed` now treats a blank override as none, for both, and the editor reverts an emptied line. That was the fifth dirty round, and the fix changed behaviour, so the operator was asked; he chose a sixth round. Round 6 found that the editor's new revert-on-empty also caught payload fields. Emptying one goal requirement's evidence, or one check's "why", has always blanked that one line for every reader, and the editor was now silently undoing it. The revert is limited to `composed:` keys. He chose a seventh round, which was clean; its one nit, pre-existing, is #384. `onBlur` lives in a Svelte component this repo's vitest cannot load, so that last line has no unit test, only two reviews' reading.

The pattern worth keeping: rounds 3 to 6 each found a defect in the previous round's fix, and the last three were all in code this PR added to keep readers from seeing stale text. A filter that decides what a reader receives has to agree with the renderer on every key and every empty case, and the only test that settles that is one rendering both ways.

Belief corrected: "a stage skipped on purpose still allows all clear" was true of `--no-probes` and false of a skip that another stage's failure caused. The skip strings say why a stage did not run, and only some of the reasons are the operator's choice.

## 2026-11-23 — Every absence on the audit report says how many pages it rests on (W3, `claude/w3-read-pages-website`)

The audit-system review (B-04, LG-12, BR-07) found the report printing "We read every page and could not tell…" over crawls of one and twelve pages, and "not on your site" over twenty pages of a ninety-five-page site. An absence is a statement about the pages we read, not the site, and a reader can only weigh it if we say how many. Every absence sentence on the web report and the print sheet now carries that count: the unanswered and goal-missing headlines, the opening summary, the goal verdict and its rows, the question table's receipt, the source check's lead line and footnote, the primer, and the contact row's detail. The counts come from `pagesReadOf` in `model.ts`, and the wording lives in one place, `pages-read.ts`.

The first draft was one sentence shape, "in the N of your M pages we read". Seven review rounds showed how many ways that shape could say something false, and most of the code is now about the source of M:

- **A present, untruncated sitemap.** Only this source may say "your M pages", "all" or "we read them all".
- **A truncated sitemap.** It is a floor: "at least M pages on your site".
- **Stored rows from before 2026-09-08.** These carry no `truncated` flag, and the absence of a flag means we do not know, so they are floors too.
- **No sitemap.** M counts only what the home page links to, so it is "the M we found linked from your home page".
- **A sitemap smaller than the links and sitemap together.** M is "the M we found".
- **Zero pages read.** No count is printed. The absences become "Could not check", because a home page that answers 200 as `text/plain` gives a crawl with nothing read, and the goal checks used to call everything on it missing.
- **One page, or two.** "Your one page" appears only when the site is one page, and two pages read "both".

The source check reads fewer pages than the crawl. It skips empty pages and stops at a character budget, so its lead line and footnote use its own count, not the crawl's. In round 3 the two sentences in that section disagreed: twenty pages in the lead, eight in the footnote.

Corrected on contact:

- **"All" is not about arithmetic.** I believed `read >= site` was enough to say "all of your pages". It was wrong three ways: the site total can be a floor, it can be a count of home-page links, and a legacy row's sitemap can be smaller than the twenty pages read (`pagesReadOf` used to take `max(read, sitemap)` and printed "all 20 of your pages").
- **A clause written for negatives breaks in a positive sentence.** "In each of your seven pages" read as "missing from some" after "not in place". The contact row's "we measured this in any of your seven pages" read as nonsense.

One question-level design was considered and kept. A buyer-question absence says "not found in the N pages we read" over the crawl's count, though the model sees at most twelve pages of 1,500 characters each. The brief specifies it, and maintenance's keyword search over all crawled text backs it.

Mutation: removing the count from the unanswered headline turned 10 tests red. Each review round's fixes carried one mutation per major, and every one went red. Unit tests went from 479 to 1205 in the report directory's suite and its neighbours.

The branch is stacked on W1 (#379), because both change `model.ts` and `narrative.ts`. It was rebased onto W1 under a new branch name, since rewriting the first session's `claude/w3-read-pages-that-matter` was refused. Generated headlines changed wording, so an operator's edit on a stored report whose `original` no longer matches is dropped.

Rounds: seven. Rounds 1 to 5 were dirty, and at five the session stopped and asked. Round 6 ran on the operator's yes (decision `2026-11-23-2105-w3-website-round-5-stop` in the workspace) and found one latent major, so it asked again. Round 7 ran on his second yes and was clean, with two nits filed as issues.

## 2026-11-23 — The Technical report, a second view of the same token (W4, `claude/w4-technical-report`)

From the 11-23 audit-system review (workspace `audits/2026-11-23-audit-system-review/04-technical.md`, "The report"). `/audit/[token]/technical` answers the buyer who says "it's slow, something is broken, is it secure", from the deterministic stages alone. It never reads `analyze`, `probes`, `accuracy` or `goalFit`: a test deletes those four stages from the fixture and requires the byte-identical page, and two mutations that let the view read `analyze` or `accuracy` turn it red. The view is built on the server and sent alone, so unlike the parent route the stored row never reaches the browser.

**Re-cut, not re-run.** Stored rows hold verdicts made before maintenance corrected them (reddoorla/reddoor-maintenance `claude/w4-technical-checks`), so the view re-derives five from raw fields: DMARC in three states from the record, `noindex` from each page's robots meta with legal, thank-you, search and login paths exempt, HubSpot's banner host as tracking rather than a CMS, and a `{{` link as a template defect. Three instruments are not trusted on old rows at all: script errors, sideways overflow and the axe scan were measured in a browser that counted styled `console.error` banners, measured pages still animating in, and scanned inside other companies' video players. A row without `vitals.scriptErrors` (the marker of the fixed crawl) gets "needs a fresh scan" for each. A missing SPF or DMARC from a row older than maintenance#1959 (2026-11-05 17:29 UTC, the blind-resolver fix) reads "we could not confirm", never "not published".

**Read against the six current-shape rows** (renamed copies, rendered locally with no database variables), which caught four defects the fixture could not: the stored not-found `ok: false` folds "answers 404" with "links back to the site", and one site that answers 404 correctly was told it does not; a registration date that passed between the check and today read as time in hand; "all 0 we tested" and "1 passages"; and "a nginx server". Each is fixed with a test. The release-line wording said "2016" twice; it now names the line once ("a 2016 long-term release line of Ubuntu") and never the version string.

**Proved before trusted.** The 375px overflow check passed on its first run, so it was made to fail: a 600px block planted in the page still measured 0, because the report's own `overflow-x-clip` hid the overflow instead of preventing it. The clip is gone; the same plant now measures 240 and the real page 0. The axe check went red on a planted `<img>` with no alt.

## 2026-11-23 — W4 Technical report, review rounds 1 and 2 (`claude/w4-technical-report`)

Two Opus review rounds, both dirty. Round 1 found 8 majors, and the worst were sentences the page could print falsely. The lede counted the three findings it showed, not all of them. A 403 or 5xx from a made-up address was called a soft 404. A WordPress `?ver=6.4.2` reached the page through an evidence URL, which broke the never-print-a-version rule. A long unhyphenated host overflowed at 375px: the fixture host is now 37 characters with no hyphen, the check measured 201px of overflow, and `overflow-wrap` on the lede fixed it. A scan whose crawl failed still said "nothing is broken". Round 2 found 5 more. Excluding `{{` links from the broken count made "all 60 we tested answered" false, so the rows now say "came back missing", which stays true when a probe gets no answer. One failing theme font counted once per page. "A visitor on a phone downloads in full" was never measured; the base report already says the opposite. "Answers as not found" was printed for a 403. And "reported to you" was printed for a DMARC record with no `rua=`. Each fix has a test that was mutated red. A route test now pins that the load sends the view and an 8-hex reference, never the row or the token.

## 2026-11-23 — W4 Technical report, review rounds 3 to 5 and the stop (`claude/w4-technical-report`)

Round 3 found that round 2's MX weight rule could never fire. Maintenance's `contactMx` covers only addresses on other domains, so the rule now reads the published addresses from the checks stage. Round 3 also caught "ended support", which is false for Ubuntu LTS lines that still have ESM. Round 4 caught round 3's own regression: widening the version strip to every path printed screenshot, PDF and page addresses that do not exist. Round 5 caught round 4's: limiting the strip to scripts and stylesheets let a failing font print `font-awesome-4.7.0/…?v=4.7.0`. Two of the five rounds found defects that the previous round's fix had introduced. Each fix to that strip moved the false output rather than removing it, until the rule was scoped by file type. Five dirty rounds is the stop. The operator chose (b) at about 1:22pm PT: fold the font fix (fonts join the asset types, with a test that goes red without them) and let the review after the W1/W3 rebase cover it (workspace `decisions/2026-11-23-2120-w4-website-review-round-5-stop.md`).

## 2026-11-23 — W4 Technical report, after the W1/W3 rebase: six more review rounds and ready (#383, `eb7248e`)

The branch took `staging` by merge (`6db1d04`), not by rebase: a force-push of the rebase was refused, so the history is not rewritten. Two things the rebase exposed. W1's loader runs the main report's narrative on every route's row, and the Technical fixture had stubbed `accuracy` as `{claims: []}`, a shape no stored row has. The fixture now has the stored shape, and a route test covers a `--technical` row. Separately, W1's hides needed carrying onto this page. `loadReport(event, { withHiddenChecks: true })` and the `FINDING_CHECK`/`ROW_CHECK` maps do that, with every key checked against maintenance's `site-checks.ts`.

The post-rebase review took six Opus rounds. The first five were all dirty, with 3, 5, 2, 1 and 1 majors. Most majors were the hide maps naming keys maintenance does not use: HSTS is `header-hsts-age`, MX is `dns-contact-mx`, and four security headers and the https row were unmapped. Worse, `broken-links` was tied to `dead-links`, which counts only `javascript:void` anchors, so hiding a harmless check took real 404s off the page. Two majors were the lede claiming more than the rows: "nothing we tested is broken" printed over ✕ rows, and accessibility failures were not counted. One was a drift between the two views of one token. The overflow tolerance was 8px here against maintenance's 4px, so a page 6px too wide read "none" here and failed on the main report.

Round 5's major was the last of the lede's mismatches. The lede counted serious and critical axe failures, but only critical made a finding. A site whose only failure was `color-contrast` was told about failures "below" and then "Nothing in this scan needs fixing". The finding now fires on serious too, at weight 2. The operator chose (a) at the stop: fold the fix and run one sixth round on it alone. Round 6 was clean. Its two nits are folded in: a space no longer separates a version ("Web 2.0" printed "Web"), and an evidence address ends at the first whitespace, because `new URL` percent-encodes trailing prose into the path rather than refusing it.

Mutations on the final head, each red: reading `accuracy` (1 test), printing the raw server header (2), and `p=none` as enforcing (5). The six current-shape stored rows were rendered from renamed copies at 375px with no database variables. Each had 0 overflow and a clean axe run, and the operator read them. Every stored row predates the crawl fixes and prints "needs a fresh scan" for scripts, sideways scrolling and accessibility. So round 5's defect could not show on any of them. It would have shown on the first fresh `--technical` run, which is where the first real Technical report will come from.

## 2026-11-23 — The accuracy section prints the assistant's own words, about the right company (W2, website half)

Stacked on W1's PR (it changes `model.ts` and `narrative.ts` beside these lines). The maintenance half is reddoorla/reddoor-maintenance#2256. Brief: the workspace's `briefs/2026-11-23-audit-w2-accuracy-own-words/worker-brief.md`.

**Why.** "What the AI says about you" printed the accuracy model's paraphrase of each statement, not the assistant's words. Where an answer offered another firm as the "most likely match" and then described it, the paraphrase began "The business…", so the page said those things of the prospect. Every row that is not `confirmed` (the not-sourced list, the contradictions, and the headline that quotes a contradiction) now prints `engineQuote` in quotation marks, never `claim`.

**What else is left out, and counted.** A row prints only when its `subject` is the prospect. Stored rows have no subject and are read as about the prospect, since nothing else is available, which is why the second guard matters: statements about ratings, complaints, accreditation, registration, ownership, named people, revenue or staff numbers, and street addresses are withheld and counted ("The assistant also made two statements about ratings and named people that we have not checked…"). Stored rows have no `topic`, so `withheldTopic` reads the words, erring wide. The branded-answer excerpt on the web page goes through the same rating test, because the "reviews" query put employee scores there.

**Absent.** `toReportView` re-reads a stored row's coverage. Without a sitemap count that the pages read reach, every `absent` becomes `unverified` ("We read 20 of your 95 pages…"). The crawl stops at 20, so most stored rows lose their `absent`. Nothing prints the reason today, and the list puts both verdicts under one hedged heading, so what a reader sees does not change; the stored verdict stops claiming something we did not check.

**Confirmed and the proof sentence.** Confirmed statements are listed under "What your site backs up" with both quotes. The "That is the proof that editing your pages changes the answer" sentence prints only when the branded answers cited the site at least once. On three stored rows it had read "cited your site 0 times. That is the proof…".

**Defect found on the way.** The contradicted headline did not ask whether an answer was read. It showed nothing only because the empty-state fixture's claim never matched its quote. Once the headline printed the quote, the print sheet's "prints no statement out of an answer the report says it did not read" went red. `contradictedRows` and `confirmedRows` now return nothing unless `sourceCheckMeasured`.

**Tests changed, because the brief changes what they pin.** report-copy's "prints each unsourced claim alone" asserted the engine quote was _absent_; it now asserts the paraphrase is absent and the quote present. Its "points confirmed statements at #passes" became "lists them with both quotes". citation-runs' row markers moved into `engineQuote`, which is what rows print. Two fixtures whose claims are now withheld (a legal name, "registered in Texas") were given claims the page prints.

**Instrument note.** The report tests sometimes fail at load with `component is not a function` when many files compile at once. Two re-runs of the same tree passed 509 of 509. It is the SSR harness, not a finding.

**Not done.** Re-judging the 8 stored rows (a paid call and a table write) waits on the operator.

**Added 11-24: ten review rounds, and one coverage rule.** Every round from 1 to 10 came back dirty. Rounds 1 to 3 found that the page decided per stored row, while a reader sees a sentence, and one sentence is often stored as several rows. A contradiction vanished behind its sibling, and a withheld sentence printed from another row. `statements()` now gives each quote one outcome, and every list, count, headline and hide reads it. Round 4 found a cubic rating regex: 3.7 s at 2,000 spaces before the fix, 0.0 ms after. Its timing test had to drop to 1,000 spaces with a 250 ms bound, because at 20,000 the old pattern hung vitest instead of failing it.

Rounds 5 to 8 were one loop. Each fixed the named-person and ownership sentence patterns, and each found new leaks or over-holds. "Example Studio was named Best Agency" read as a person. A firm named after its founder printed the founder. "Dana Reyes founded the studio" printed on old rows once a verb pattern came out. At round 8 the operator stopped the loop: statements hold people and ownership only by the model's stored topic, and old rows show "We need to re-run this check for your report." The accepted trade is that a new row labelled `other` that names a person prints, quoted. Round 9 narrowed excerpts to a word list with no exceptions. Round 10's answer added "runs" to that list, so five controls that printed "Example Studio runs…" (brand workshops, a bakery) now expect the neutral line or a held quote. The fix-only round after round 10 came back minors only.

**The coverage unification.** W3 (#387) landed mid-review with its own rule for when an absence may say "we read them all". The two rules could disagree. A stored row with a 5-URL sitemap and 5 pages read kept `absent` under W2's rule, while W3's footnote would not vouch for it. The `staging` merge `24de69e` kept one rule: `withCoverage` uses W3's `checkDenominatorOf` and `completeOf`, and its reason uses W3's words.

**Belief corrected.** A hand-off read "CI passed on `8b241c2`" as `ci`. It was the Netlify preview. The PR had conflicted with `staging` since about 11:40pm PT on 11-23, and a conflicted PR runs no `pull_request` workflows. So no `ci` ran on `9658545`, `8b241c2` or `983f4c4` until the merge `3dd0303` at 11:20am PT. `ci` is green on `ab29906`.

**Filed:** #396 (topic-list inflections) and #397 (the minors). The producer half, reddoorla/reddoor-maintenance#2256, lands first.

## 2026-11-24 — Audit report quick wins: true sentences, a booked call that names its report, a dated AI heading (#389, `claude/qw-report`)

From §4 "Quick wins" of the 11-23 audit-system review (workspace `audits/2026-11-23-audit-system-review/`). Three items shipped here. **DES-04**: "Each of these has a matching item in what to fix" was false on 6 of the 20 stored rows that had problem rows. It now reads "The ones we would act on first are in what to fix" and prints only when a fix exists. **LG-06/B-18**: both "talk to us" buttons went to `/contact`, where the reference was lost. They now book through `/schedule?utm_source=audit&utm_medium=report&utm_content=<ref>`. `/api/book` writes "Booked from an audit report, reference <ref>." on the CRM contact, because until then the reference reached only `utm_*` attribution lines that nobody reads before a call. **AEO-09/LGL-13**: the AI section heading names Claude and the date the questions were asked, or the span when they crossed a day in Pacific time.

B-05/SEO-10 was built and then reverted out (`eada3df`). Review round 1 found the headline was one of four places that print "nothing else in this report can help" for a crawler block that affects only training. The other three are `ScoreBars`, the print sheet, and maintenance's measured fix text, so it is bigger than a quick win.

**Defect named.** Round 2's one major was in the booking note itself. It was written before `bookAppointment`, so a slot taken between page load and submit (the CRM's 422, which we return as 409) left a "Booked from an audit report" note for a call that never happened, and each retry added another. The note now sits in the best-effort block after the appointment, beside the tag. Two tests pin this: a 422 writes no note, and on success the note comes after the appointment create. Round 3 reproduced the old bug against the pre-fix handler and was clean. It also found the same pattern, already on `staging`, in the phone-conflict note (#392). Its minors are #390 (tighten the "act on first" condition to the problem rows' own fixes) and #391 (`SiteHealth` recomputes `allFixes`).

**Opened reports change, on the operator's word.** The diff of 73 stored rows through `Report.svelte` showed five reports their recipients had already opened (two are our own) whose heading date, sentence and button change. He chose to land so that they change (workspace `decisions/2026-11-24-0729-qw-report-opened-reports-change.md`, about 11:35pm PT). The diff was the previous session's. Its re-run after round 3 was refused by this session's permission classifier (a read-only Turso dump) and was not worked around. Round 3's fix touched only `/api/book`, which renders nothing.

Rounds: three. Rounds 1 and 2 were dirty, round 3 clean.

## 2026-11-24 — A failed analysis's skipped visibility test reads "did not run" (`claude/qw-analyze-failed-skip`)

reddoorla/reddoor-maintenance#2281 (COST-04) stops the paid stages after the analyze stage fails twice: the probes are not run and carry the producer's new skip message, "skipped — the analyze stage failed, so the paid stages were not run". The report's `SKIPPED` set is a hand-copied list of the producer's skip messages, so a message it does not know reads as a stage that ran and failed. Review round 1 of #2281 drove that path through `toReportView` and got "The visibility test ran on this audit and failed before it returned a result", which is false: it never ran. The message is now in the set, and `failed-stages.test.ts` pins that such a payload counts only `analyze` as failed and says the visibility test did not run (red before the line was added).

No stored row changes: the message is new, so no row written before #2281 carries it. The copied list is the fragile part. A shared export would end this class of bug, but `AuditReport` is still untyped here (see `fetch.ts`), so it stays a copy for now.

## 2026-11-30 — The Reddoor shop on a fixture store: shop, product, cart drawer and cart page, checkout closed until a store exists (#403, `claude/p1-135-shop`, P1-135)

Tim called Nicole's shop prototype "good to produce" on 11-30, and the operator had already settled the platform on 11-18: Shopify Basic, headless, with our own SvelteKit pages and Shopify's hosted checkout. No Shopify store exists yet, and opening one is the operator's, so the build stops at the checkout hand-off. A small commerce adapter has two implementations. The Shopify one speaks the Storefront API's GraphQL shapes and is unit-tested against replies recorded from Shopify's documentation (`storefront-recorded.ts`). The fixture one serves placeholder products from a file and is used whenever `SHOPIFY_STORE_DOMAIN` and `SHOPIFY_STOREFRONT_TOKEN` are unset, and with them unset Checkout says "not open yet" and goes nowhere. Connecting a store is two Netlify variables and no rebuild. The shop is reachable only by URL on `staging`, `noindex`, with no link from the live navigation; both of those changes are the operator's.

**Design calls.** The red is the site's `primary`, not Nicole's #E31937. "Remove" uses `muted`, because her #BBBDBF is 1.9:1 on white. The filter icon is left out, because its hidden row would hold the portfolio's categories. Frames Shop 5 to 9 are not built. There are no phone frames, so the 390px layouts are ours and are for Nicole to review, with the darker masthead.

**Measured numbers.** The masthead's white text over the product photo, at its worst pixel, was 1.3:1 for the header and 1.7:1 for the tagline. With the scrim it is 5.05:1 and 3.87:1, checked at 390, 1280 and 1440px. A lighter scrim, tried first, left the header at 3.77:1 and was dropped.

**Beliefs corrected on contact.**

- Shopify reports a sold-out add as a warning (`MERCHANDISE_OUT_OF_STOCK`) with `userErrors` empty and the line kept at quantity 0, not as an error.
- Shopify re-checks every line on every mutation, so a warning can name a line the change never touched. Round 6 stopped such a warning from refusing the change. Round 7 found that this traded a false refusal for silence, because Shopify zeroes that line and the cart filters zero lines out. The change now comes back with a notice naming the product.
- The fixture's cart-id limit had to be counted in UTF-8 bytes, not characters: a non-Latin note passed a character count.
- The first contrast probe measured its own text. The page's fade-in was still running when the probe set `color: transparent`, so it read 1.1:1 where the background was 5:1. Only a negative control (no scrim, 1.27:1) caught it.
- Checkout's gate took four rounds to get right.
  - Round 3 used a "last change failed" flag, which rounds 4 and 5 each found wrong in a different direction.
  - Round 5 judged a press by the message on screen. Every upstream failure says the same thing, so round 6 counts failures instead.
  - Round 6 read the failed note to retry at the press. The browser fires the field's `blur` before the button's `click`, so the newer note was already queued ahead of it and the older one saved over it. Round 7 reads the note when its turn comes.
  - A close counter could not tell that a note save started after the drawer closed, because closing blurs the field. Asking whether the drawer is open when the failure lands could tell.
- Round 8's major was not in any round's fix. It was in the first read of the cart, written in round 1. A 502 on that read left the cart looking empty for the whole visit, because `load` ran once, on mount. It now runs on every navigation until one read succeeds.

**Defects that hid.**

- A smoke test can pass vacuously. Round 4's upsell test counted the drawer's buttons before the drawer had rendered, read 0, and checked nothing; only its control exposed it.
- Round 8 found the same thing in an absence check. "No alert after Escape" passed under its own control in one full run of three, because it could come true before the closed drawer's message reached the page. It now waits for focus to return to Add to Cart.

**Rounds and accounting.** Eight review rounds, each three Opus lenses (cart correctness; security and robustness; accessibility, UI and conventions), and all eight dirty. Rounds 6, 7 and 8 were each run on the operator's answer at a stop. After round 8 he chose to land with its fix unreviewed (workspace `decisions/2026-12-01-0253-p1-135-shop-round-8-stop.md`). Every finding has a test that fails without its fix, and the PR body's mutation table holds 46 rows, all caught on `588292f`. The mutation script lived in a session scratchpad and was rebuilt from that table three times. Three rows (1c, 2 and 4b) were rebuilt in session 3 as mutations different from the ones first run. R5d was rebuilt wrongly once in round 8: it put the notice above the header, so nothing covered it. Minors are filed as #404 to #410, not fixed. The work took four sessions, at about $77 at list price: $34.36, $17.00, $16.92 and about $9 for round 8.

## 2026-12-01 — A "Back to shop" link on every product page (#411, `feat/shop-back-link`, P1-135)

The operator, on 11-30 at about 7:15pm PT: "we need some way to go back to the reddoor shop page from the product pages". On a product page, the shop header's script logo goes to the home page, not the shop, and its links go to Portfolio, About and Meet with Us. Frame Shop 2 draws no back link either, so a visitor on a product could reach the shop again only with the browser's back button. The fix is one plain `<a href="/shop">` reading "← Back to shop", above the title. It works without JavaScript and is in the tab order. The header's `LINKS` and the live navigation are untouched, because a "Shop" nav link is the operator's call.

**Design call, for Nicole.** It uses the kit's grey `#545454` light link (7.5:1 on white), underlined on hover and on keyboard focus, at 14px rather than "View cart"'s 11px, because it sits beside a 30px serif title. At 390px the page stacks photo first (`flex-col-reverse`), so the link sits under the photo, not at the top of the screen. It is still the first stop after the header in tab order. Screenshots at both widths are in the PR body.

**The instrument.** Three smoke tests: Enter on the focused link on an in-stock and a sold-out product, and a click with JavaScript off at 390px. Four mutations turned them red: the href changed to `/`, the link removed, the link hidden on sold-out products (only that test went red), and `tabindex="-1"`. The last mutation is the review's contribution. Two of the three Opus lenses found on their own that `locator.focus()` focuses a `tabindex="-1"` link too, so the first "by keyboard" test could not tell whether Tab reaches the link. The test now checks `tabIndex >= 0` first.

**Rounds.** One round, minors only, so clean. That minor and two nits (an unused data attribute, a comment that called the 14px link "like View cart") were folded in. The accessibility lens also found that at 390px the gallery's Previous/Next buttons show above the info column but come after it in tab order. That was there before this PR and filed as #412. No fixture product has two photos, so nobody sees it yet. Session cost so far: about $5 at list price.

## 2026-12-01 — Product page Tab order follows the phone layout, and Nicole's mockup photos on the fixture shop (#413, `fix/shop-gallery-order-and-photos`, closes #412, P1-135)

On a phone the product page stacked with `flex-col-reverse`, so the photo showed above Add to Cart while its Previous/Next buttons came after Add to Cart in the DOM. Tab reached them last (#412). No visitor could see it, because every fixture product had one photo and the arrows show only with two. The operator asked for the fix and for more placeholder photos. Those were already in Nicole's file: frame Shop 1 has mockups for the poster, the shirt (worn and hanging) and the Yeti mug, at nodes `1242:59` to `1242:62`. The fixture's own comment said only the cards had a photo. That was true of the frames when #403 was built; the mockups sit in layers numbered after it.

**The layout.** The DOM order is now the phone's: back link and title, photo, then description, price and buttons. On phones the title moves above the photo, our call, since there are no phone frames. At `lg` a grid of `260px minmax(0,1018px)` puts the text beside the photo. The text column's position was measured against live staging, element by element, at 1024, 1280 and 1440px on four products, and is identical. One thing differs on purpose: from 1024 to about 1279px the photo keeps the frame's 1018:573 ratio (604×340) instead of stretching to the text column's height (604×484), which flex had done.

**Beliefs corrected on contact.**

- "Desktop is unchanged" was first measured on the playing cards, the only product with a description. Round 1's accessibility lens found the price 14px higher on every other product: the description's 16px gap had become the column's padding. The column now takes 16px before a description and 30px straight to the price.
- The arrows' contrast fix was first written down as 3:1 before it was measured. Measured, the first shadow gave 2.23:1, so it was strengthened to two stacked drop-shadows. The first measurement method was also wrong: a 2nd-to-98th percentile spread over the whole crop measures the photo, not what borders the arrow, and it read 18:1 over the worn shirt with or without the shadow. Round 2 measured the stroke against the 1-3px ring around it: 1.8:1 without the shadow and 3.7:1 (median) with it, over the hanging shirt's pale wall.
- One mutation (the shirt back to one photo) did not apply the first time: a regex missed, and the test went red for some other reason. Only a grep count of 2 where 1 was expected showed it. It was rerun with a mutation that applied.

**Rounds.** Two rounds, three Opus lenses each. Round 1 was dirty (the 14px gap, rated major), and every finding was fixed. Round 2 was clean, and its two comment nits were folded in. The photos were re-encoded at 1200px, q75, after round 1 flagged the worn shirt at 432 KB; it is now 217 KB, the rest 23 to 80 KB.

## 2026-12-01 — Shop Pay beside Checkout, and Nicole's checkout frames Shop 5 to 9 with every integration greyed out (#414, `feat/shop-checkout-frames`, P1-135)

The operator asked, at about 10:18am PT, to "add the shop pay button to the cart and do them all, match the desing to best of ability and just grey out the integrations for now". "Do them all" overrode the 11-30 decision to leave the checkout frames unbuilt. No Shopify store exists, so the shop runs on the fixture store and every part that would reach a store, a processor or a carrier is drawn as Nicole drew it and disabled, saying so in the frames' own type. With no store, Checkout now opens `/shop/checkout` (Shop 5) instead of saying the shop is not open. With a store connected it still goes to Shopify's hosted checkout, and these five pages become only a design reference. Shop 8 and 9, the thank-you and order status pages, are reachable only from "Preview the next step" under the disabled Place Order. They carry a design-preview banner, and since round 4 their headings say "design preview" to a screen reader too.

**Shop Pay.** The button is a link to Shopify's cart permalink (`https://<store>/cart/<variant id>:<qty>,…?payment=shop_pay`). `src/lib/shop/shop-pay.ts` builds it from the cart's lines, turns a variant gid into its number, and refuses a bad id or quantity rather than guess. A permalink starts a new Shopify cart from the lines, so an order note does not carry over. Shopify's Shop Pay artwork zips sit behind a bot check, so the button follows Shopify's own shop-js v2 button: #5433EB, a 12px radius, and 50% opacity when disabled. White on that purple is 6.89:1. Where it sits beside Checkout is ours, for Nicole's review, since no frame draws it.

**Beliefs corrected on contact.**

- Round 2's test that Place Order "has no click handler" passed whether or not it had one. It read `Object.keys` on the element, and Svelte 5.59 keeps delegated handlers under a `Symbol('events')` key that `Object.keys` never lists. Round 3's accessibility lens caught it. The check now reads the Symbol store and is first proved on Checkout's `onclick`, a control that must show `click`. Mutations 4a and 4b (Place Order posts, or navigates) now go red at that check, not on timing. A check that has never been seen to fail is not yet a check.
- Round 1 removed a fixed 300ms wait from a smoke test. The `@smoke` rules forbid it, and the state it waited for can be awaited directly.
- A failed cart read once left a checkout page on "Loading…" for good (round 1), and again by a second path when the read failed with no message (round 2). `loadFailed` is now its own state, belonging to the page it failed on, with a Try again that keeps focus and the message through the retry.

**Rounds.** Four rounds, three Opus lenses each (correctness; security and robustness; accessibility, UI and conventions). Rounds 1 to 3 were dirty, and every defect was fixed. Security was clean from round 2 on. Round 4 was clean: minors and nits only. The ones in files the PR touches were folded in, in `aaf8446`. The rest are #416 (a `beforeunload` can clear a failed read; the fix belongs in the shop layout). #415 is pre-existing on `staging`: a Checkout press waiting on a slow save still navigates after the visitor has moved on. Mutations 1 to 10 each turned a test red. The full `tests/smoke/shop.spec.ts` passes 46 of 46, and `pnpm test:unit` passes 1973.

## 2026-12-01 — Shop in the site nav, the home menu and the footer; the menu overlay's type steps down with screen height (#419, `feat/shop-nav-footer`, P1-135)

The operator, at about 12:10pm PT: "add shop to the footer and the nav". Shop (`/shop`) now sits before Meet With Us in `SITE_NAV_LINKS` and in the home page's own menu (`OpeningAnimation.svelte`), and after About in the footer. The industry pages' header nav (`INDUSTRY_NAV_LINKS`, Portfolio and About) gets no Shop link, though they share the footer, which now lists it. `/shop` stays `noindex` and out of the sitemap. The smoke test that held the shop unlinked ("the live site's pages carry no link to the shop") said it held only until the shop opened. It is replaced by "the site's nav and footer link to the shop", which checks the footer link and a non-footer link on `/about`, and the home menu's link.

**Five links at 60px don't fit a laptop-height menu.** That was the whole cost of this PR. At 320×568, Portfolio ran up under the logo. On laptop windows the home menu, which opens at every width, lost its last link off the bottom. Each fix to the overlay drew the next finding:

- Round 2 found that the round-1 cap (`max-h` with scrolling) hid Meet With Us with no sign the list scrolled, and clipped the home menu at heights where four links had fitted.
- `f8d0b36` stepped the type down by screen height, and its commit message said every size fitted. Round 3 found that the 601–657px band still clipped at 40px. The sample sizes had skipped it, so the claim rested on no measurement of that band.
- `90059d9` rewrote the tiers as non-overlapping ranges, so fractional heights under zoom (600.8px) land in one of them.
- `6fb118c` moved the 32px tier's lower edge from 540 to 544px.

The tiers now run: over 820px, 60px at md width (40px on phones); over 660 to 820px, 40px; over 544 to 660px, 32px; 544px and under, 26px. Gaps step 40/32/16/12px. Measured on the deploy preview, nothing scrolls from 540px of height up. Below about 490px, and on an 844×390 landscape phone, the list scrolls.

**The industry menu shares the overlay, so it shrinks too.** Round 5 (accessibility) found this, while the PR body said the industry pages were left alone. That was the fifth dirty round. The operator chose "Let medtech shrink too" (workspace `decisions/2026-12-01-2046-p1-135-shop-nav-industry-menu.md`): no code change, only the body corrected.

**Beliefs corrected on contact.**

- The example that decision rested on was wrong. It said "/medtech at 1366×657, the links drop from 60px to 32px". Round 6, the asked check on the corrected body, found that every site "Open menu" button is `lg:hidden`. At 1024px wide and up, industry pages show inline links and never open the overlay. Measured on the deploy preview:
  - `/medtech` has no visible Open menu at 1366×657 or 1366×900;
  - it shrinks 60→40px at 900×700, 60→32px at 800×600, and 40→32px at 360×640;
  - it stays 60px at 900×900.
  - Only the home page's menu opens at every width. So the medtech change is narrower than the operator was told. He chose one more body round, then land (`decisions/2026-12-01-2058-p1-135-shop-nav-round-6-medtech-example.md`).
- Mutation C (remove the home menu's Shop) stayed green until the test opened the home page's own menu. The home page renders the site nav too, so a site-nav link satisfied the check.
- The home "Open menu" can't be clicked with reduced motion: the opening animation's mask covers it (#417, pre-existing). The test opens it by keyboard. #418: the site nav has no `<nav>` landmark, so the header check is loose.

**Honest accounting.** One `@smoke` run at `f8d0b36` went red in `inquiry-modal.spec.ts` only because files were edited mid-run and the dev server reloaded. Run alone, that spec passed 32 of 32.

**Rounds and gates.** Every round used three Opus lenses (correctness; security and robustness; accessibility, UI and conventions).

- Rounds 1 to 5 were dirty. Round 6, the asked check on the body, was dirty on wording alone. Round 7, on the corrected body, was clean: wording minors only, folded into the body. Its correctness lens re-measured every /medtech example on the preview, with 1023×768 (opens) against 1024×768 (no Open menu) as the control. No code changed after round 5.
- Security found no defect in any round.
- Mutations A, B and C (each link removed) each turned the test red.
- The full `@smoke` tier passes on `6fb118c`, 373 tests, and `pnpm lint` and `pnpm check` pass.
- The spend was about $24.80 through round 6 (two sessions, read from `get_session`).

## 2026-12-03 — The smoke config passes `--bypass-lock` to vite 8.4+ (reddoorla/reddoor-maintenance#2317)

vite 8.4.0 refuses a second `vite dev` for the same project, whatever the port: "Found another Vite dev process for this project ... Pass --bypass-lock". This site's `playwright.config.ts` replaces the shared base's `webServer` whenever `REDDOOR_SMOKE_PORT` is set. That is the central smoke audit's path, and since reddoorla/reddoor-maintenance#613 also any run on a base new enough to set the port itself. So maintenance's fix (reddoorla/reddoor-maintenance#2315, reddoorla/reddoor-maintenance#2316) never reached it. The config now carries the smoke-suite recipe template's inline `viteHasCommandLock()` and appends ` --bypass-lock` only when the site's own `node_modules/vite` is 8.4 or later. vite 8.3 rejects the flag (`CACError: Unknown option --bypassLock`).

Measured here on vite 8.4.0 with the site's own unflagged `vite dev` running: `reddoor-maint audit --only smoke` (maintenance 0.122.0 from source) failed in 4 s before the change and passed after it (418 s). The audit's summary truncates the error, but the 4-to-5-second failure is the lock's signature: on reddoorla/1836dig#76 the same before-run printed the lock message. That PR also carries the mutations: removing `${lockBypass}`, forcing the check false on 8.4, and forcing it true on 8.3.8 each went red. `reuseExistingServer` is left as it was.

## 2026-12-04 — `?inquire=1` opens the inquiry pop-up with no email, for Tim's drip link (branch `claude/inquiry-popup-link`)

Tim is building an email drip and asked in #rd-clients-by-design (7:16am and 1:39pm PT) for a link that lands on the offer page with the questionnaire already popped up. The modal could already open from a link, but only as the A-102-1 chase resume: `onMount` opened it only when `email` was a valid address, and then went straight to question one. A drip reader has given us nothing, so a link for them opened nothing. Tim's own attempt carried `email={{contact.email}}`, which a test send renders literally. That fails the email check, so it also opened nothing, which is what he saw.

`inquire=1` now opens the unkeyed instance through `show()` with no arguments. That is the same path an Inquire CTA click takes, so the visitor lands on frame one, empty, with focus in the email field. The 2.5 s bot screen counts from the open, and nothing posts until they press Inquire Now. The name was chosen to match the trigger vocabulary already in use (`data-inquire`, `#inquire`). A valid `email` still wins and resumes into the questions unchanged, with or without `inquire`. An unparseable one opens frame one when `inquire=1` is present, and the bad address is never shown back. `inquire` joins the stripped params, so a reload does not pop the dialog again, and `utm_*` still survive into the `sourceUrl` the CRM attributes from. Keyed instances still return before the check, so the fixture's three mounts open one dialog.

`/inquiry` carries `inquire` through its allowlisted redirect, but only as the literal `"1"`, after trimming. Review round 1 found that the redirect forwarded any non-empty value while the modal opened on an exact `"1"`. So `/medtech?inquire=1%20` stayed shut while `/inquiry?…&inquire=1%20` opened, and a 2 KB value was forwarded for nothing to read. Both sides now trim and agree on `"1"`.

Tests: five new `@smoke` cases on the fixture, plus three on the redirect. One of those follows the real redirect to the published `/brand-friction-audit` page and checks the dialog opened. Its first draft used `funnel=medtech`, which is also the redirect's fallback, so it would have passed with the funnel ignored (round 1, tests lens). The brief's five mutations each turned tests red, both on the first cut and again after the round-1 fold:

- ignoring `inquire`: 5 red;
- opening at the questions: 4 red;
- letting keyed instances answer: 5 red, with three dialogs on the page;
- dropping it from the redirect: 3 red;
- not stripping it: 3 red.

Gates: `pnpm lint`, `pnpm check`, `pnpm test:unit` (1973 tests) and the full `@smoke` tier (380 passed, 6 skipped) were all green on the round-1 code. Both inquiry specs (51 tests) were green after the fold. There is no `pnpm verify` script here, though the brief named one.

Review round 1 (three lenses, Opus) found only minors and nits, so it is clean. The folded items are the redirect/modal value agreement, the funnel in the end-to-end test, and a focus assertion tightened to `#inquiry-email`. Two were filed: reddoorla/reddoor-website#421 is a race in `stripQueryParams`, where an internal click inside the ~420 ms strip window leaves the params in the history entry, so Back would pop the dialog again; it is pre-existing and was not reproduced. reddoorla/reddoor-website#422 covers the synchronous "nothing posted on open" guards.

## 2026-12-07 — The shop moves from Shopify to Stripe, paid on our own checkout pages (#429, `claude/p1-139-stripe-shop`, P1-139)

The operator, at about 11:25am PT in the P1-139 research session: "saving the money is worth it right now, convert to stripe-only for now, especially since we can control the ui. We're not running a real store so the shopify losses are small". The decision is the workspace's `decisions/2026-12-07-1903-p1-139-link-checkout.md`.

**No Stripe account exists, test mode included.** Everything Stripe-side was written from Stripe's reference pages, read 12-07. The recorded responses in `stripe-recorded.ts` each say which page they were shaped from. With no keys set (CI, staging, the preview) the shop is today's design walk-through, minus Shop Pay and PayPal. On the deploy preview at both 390 and 1280px, no step requests anything from Stripe, Link or Shopify.

**Why Checkout Sessions in elements mode, not PaymentIntents.** Stripe's own guide says "Don't use the Payment Intent API unless the user explicitly asks". The deciding reason is that a session carries the order: its line items are Price ids, the shipping rate and tax apply on Stripe's side, and the address and receipt hang off it. That lets the thank-you page and the webhook read the real order with no database of ours. The browser never names a figure that is charged. Mutation 1 (send `price_data` from the cart) turns three tests red.

**The cart is carried in its own id**, as the fixture's already was. That code was extracted into `carried-cart.ts` for both adapters. Netlify functions keep nothing between cold starts, and the brief allowed no store. **Availability** is Stripe's `active` flag (off leaves the shop) plus `metadata.sold_out`.

**Defects the reviews caught, in the order found.**

- Round 1:
  - Checkout entered by client navigation keeps the previous document's CSP, so `/shop`'s policy would have blocked Stripe on the payment page. Checkout is now a full page load, and a smoke test checks the navigation response's own CSP.
  - The thank-you `session_id`, which reads the buyer's details back, reached GA4.
- Round 2: Review Order pressed while the session loaded left Place Order disabled for good, because the details had gone to a session that didn't exist yet.
- Round 4: back from a cancelled redirect payment (Klarna, Cash App Pay), Stripe returns the buyer to `return_url` with an `open` session. The page showed Nicole's sample "Thank you for your order!" with `#0000562 (sample)`. It now says the order didn't go through.

**Belief corrected on contact.**

- Round 3's reviewer reported clean but could not spawn its lenses. A clean round with no lenses isn't the 3-lens review AUTONOMY.md asks for. The lenses, spawned directly as round 4, found a should-fix in each of two lenses.

**Left by choice.**

- reddoorla/reddoor-website#430: re-pricing a product in Stripe drops it from saved carts.
- No rate limit on creating sessions.
- A chunked webhook body is not bounded, beyond Netlify's request cap.

**Go-live is the operator's, after the test-mode pass in reddoorla/reddoor-website#432:**

1. open Stripe;
2. create the products and a shipping rate;
3. set the three keys in Netlify;
4. create the webhook endpoint and set its secret;
5. turn on receipts;
6. register the payment-method domains for Apple Pay;
7. decide on Stripe Tax;
8. lift #424's hold.

The PR body has each step.

**Rounds and gates.** Nine rounds ran, all on Opus. Rounds 1, 2, 4, 5, 6, 8 and 9 were dirty, round 3 was minors only, and round 7 was clean.

- Round 4 found a cancelled redirect payment showing the sample thank-you.
- Round 5 found that round 4's fix told a buyer who may have paid that the order failed, whenever Stripe couldn't be read. That case now has its own "couldn't confirm" state, with no retry.
- Round 6 found that round 5's "redundant" cut removed a real guard.
- Round 7 was the one extra round the rule allows unasked, on round 6's one-line fix. A 🟡 PR does not land after it without the operator, so the landing waits on the decision file `decisions/2026-12-07-2025-p1-139-stripe-shop-land.md`.
- reddoorla/reddoor-website#431 (a failed lookup still offers the cart from the header) was filed from round 6.
- The operator chose a full eighth round. Its wiring and defensive lenses found that a paid buyer returning while Stripe was slow or down still got an error page, so round 5's "couldn't confirm" state was unreachable for the case it was written for. Two causes:
  - the shop layout 503s every `/shop` page when the catalogue fails, the thank-you page included;
  - the lookup had no shared deadline, and could outrun Netlify's 10s.
- He chose to fix both and review the fix alone. Round 9 found my fix's own defect: I had wrapped the path read in `untrack` "so the layout doesn't rerun", but the read sat only in the failure branch, where tracking cost nothing. So SvelteKit kept the thank-you page's empty catalogue for the rest of the shop. Round 9 also found that the round-8 currency check would refuse a paid Adaptive Pricing order.
- He chose to make those two one-line fixes and land without another round (`decisions/2026-12-07-2039-p1-139-stripe-shop-round-9.md`). The case made for it: every round since 4 had found something in the previous fix, always on paths that exist only with keys, and only a Stripe test-mode pass can check those against the real thing. That pass is the go-live checklist, reddoorla/reddoor-website#432.
- The reviewers cost about $12.54 at list price over nine rounds, measured with the usage ledger.
- All six of the brief's mutations went red, and so did each fix from rounds 8 and 9 when removed.
- Unit tests: 93 files, 1,998 tests. Shop smoke: 48. svelte-check and lint are clean.

## 2026-12-08 — The shop's first run against Stripe: Place Order was refused on every card (#433)

The shop on Stripe (#429) went through nine review rounds, and nothing in it had ever run against Stripe. The operator put test keys into the cloud environment on Tue 12-08, and this session ran #432's checklist against them on a local build, from 10:12am to 10:35am PT. It made six test Products with `metadata.handle`, an $8.00 flat Shipping Rate (`shr_1UkStoIPED1zDSX8fXwBL5tg`, a placeholder amount), and a test webhook endpoint for staging, `we_1UkT9wIPED1zDSX8TIaaI1VU`. The endpoint is created disabled, because staging has no secret yet.

**The defect no review could have found.** Every card order failed at Place Order with Stripe's own message: "You passed billingAddress.name to confirm(), but Payment Element may also be collecting this field… pass fields.billingDetails.name=never". The page hands `confirm()` the name, email and billing address from Nicole's fields. That design was right, but the Payment Element was still set to collect them too, and Stripe's JS reference never says the two can't overlap. With `name`, `email` and `address` set to `"never"`:

- a 4242 card order completed. Stripe's record reads `complete`/`paid`, $28.00 USD, with "Test Buyer" and ZIP 90012 as the card's billing details;
- `4000 0025 0000 3155` passed its 3-D Secure challenge;
- `4000 0000 0000 0002` showed "Your card has been declined." and kept the buyer on the page.

Nine rounds of reasoning about Stripe's reference had all assumed the confirm call was the safe part.

**Measured rather than read.**

- What `update*` returns, which the reference doesn't show: `{type: "success", session}`, or `{type: "error", error: {message, code}}` for a bad value ("Your email address is incomplete.", `incompleteEmail`). An integration mistake throws an `IntegrationError` instead; a Canadian address hit `allowed_countries`. The code handles both, and it only ever sends "US".
- `session.total` carries `total.amount` "$28.00", `shippingRate.amount` "$8.00" and `taxExclusive.amount` "$0.00", the exact keys `readTotals` reads.
- Every session came back with `ui_mode: elements`, `usd`, and `adaptive_pricing.enabled: false`. The account's API version is `2026-11-18.endive`.
- No CSP violation came from our pages. The one logged came from inside Stripe's own 3-D Secure frame (`img-src 'self'` refusing a `data:` image); our policy allows both.

**Two fixes the issues asked for.**

- **#430.** A cart line now keys on the Product id, through a new optional `Variant.key`, and resolves to the Product's current default Price on each read. I checked it against Stripe: re-pricing Signature Shirt to $22 while a cart held it kept the line at $22.00. A later shirt order charged the shirt's third Price id.
- **#431.** The thank-you page's "couldn't confirm" state hides the header cart. That is the issue's first option, and it is partial: the footer's Shop link and the Back button still reach the same cart.

**What couldn't be done here, and why.**

- The Stripe CLI couldn't be installed: `npm install -g @stripe/cli`, and then a local install, were both refused by the session's permission classifier. So `stripe trigger` and `stripe listen` were never available.
- The webhook was proven with a real `checkout.session.completed` event, signed locally the way Stripe documents (200 and `order paid: #XXXQ2SSJ 28.00 USD`; a wrong secret gave 400). Stripe's own delivery waits on staging getting a secret.
- A cancelled Klarna redirect couldn't be scripted, because test mode sends the buyer to Klarna's own playground login. I reproduced the return to the thank-you page with the open session's real id. A lookup failure was reproduced by blocking `api.stripe.com` inside a second dev server's process. Setting `HTTPS_PROXY` to a dead port did not block it, because the container's egress doesn't follow that variable.
- Apple Pay and Google Pay need HTTPS and a registered domain.

**A belief corrected.** #432's lookup-failure box expected a "Return to Shopping" button. That state has had none since round 5; the footer is the way out.

**Test infrastructure.** `ssrModule` in the SSR harness strips a `.svelte.ts` module's types with TypeScript, then compiles it with Svelte's `compileModule` (which reads JavaScript only). So the browser-side checkout code has a unit test for the first time. Each of the six mutations in #433's table turned a test red.

**Review.** Round 1 (Opus, wiring / defensive / language) was minors only, so clean.

- Folded in: two stale comments, a variable name, and an empty "Main" nav landmark on phones when the cart is hidden.
- Filed as #436: carts saved with a Price id are never re-keyed, and two keys for one variant stay two lines. Neither can exist outside test runs yet.
- Also filed, #434: `pushState` is deprecated in SvelteKit.

Unit: 95 files, 2,003 tests. svelte-check and lint are clean.

## 2026-12-08 — A screen-width image can carry a caption, and can pin while the next slice slides over it (Revogen, branch `claude/revogen-slide-over`)

Nicole's revised Revogen frame (RD-Portfolio `zlApYefRK3mp8TDedtUGDJ`, frame `1190:8432`) sets two captions on full-bleed images. The first is "Old Branding: Generic and inconsistent", and the second is "New Branding: Standing out in a sea of beige and blue." On scroll, the new-branding image slides up over the old one. That morning the case study went out as a content-only Prismic release. The operator saw that the captions and the slide-over were missing, and chose to build them here and ship them with the reddoorla/reddoor-website#424 promotion.

**Belief corrected on contact.** I read the frame's prototype data (`get_interaction_context`) for the slide-over and found no scroll interaction. Its only motions are the logo's smart animate and the gradient's dissolve. Prototype data was the wrong instrument: the slide-over is a layout behaviour, and the operator had to name it. A full-bleed image in a comp with something stacked under it should be read as a possible pin.

**How the pin works, measured.** A pinned image is `position: sticky` in a section one image height taller than the image, and the section gives that height back with a negative bottom margin, so the next slice starts directly under the image. At 1280×900 the old-branding image is 765px tall. It holds at `top: 0` from scroll 1536 to 2301, exactly 765px of scroll, while the next section's top climbs 765 → 513 → 260 → 0 over it. Then both scroll away together (at 2601 both tops read −300). At 390×844 the hold is 233px, the same arithmetic. Three things must hold for this to work. First, the section must be `overflow: clip`, not `hidden`: `hidden` makes the section the sticky element's scroll container, and it never sticks. Second, the page's own `overflow-x: clip` on `body` must not interfere, and it does not. Third, the next slice must paint over the image. It does because it comes later in the page and is positioned (`relative`). An image taller than the screen sticks by its bottom edge (`top: min(0px, 100svh − height)`), so all of it shows before the next slice covers it. A pinned video does not pin, because its player needs the normal flow.

**The caption** is a one-paragraph rich text field (`paragraph,strong`), on images only. It is set 40px down at the content width in 16px black, with the bold lead-in as in the frame. It sits at `z-10`, under the fixed nav (`z-20`). Known rough edge: the nav is 48px tall at every width, so while the image is pinned at the top the nav covers the caption's top 8px. Tim's MarkUp can move it.

**Three review rounds narrowed the pin.** Round 1 found that a pinned image painted over any next slice that is not positioned (RichText, LeadText, the red CTA band after the SliceZone) and hid that slice's top for good. So the pin now applies only when the next _visible_ slice is a screen-width image. SliceZone hands every slice `slices` and `index`, so a slice can see its neighbour. Round 2 found the same bug one slice further down: a next image _shorter_ than the pinned one leaves the pinned image's last strip over the slice after it. So the next slice must also be at least as tall per width. Round 3 found only minors: "is the next slice a video" now uses the same `videoFor` test the template draws with, and an image slice with no file counts as height 0. Round 1 also moved the caption from `z-20`, where it drew over the nav, and found that the "does not pin a video" test passed with the video rule deleted. Every guard added since then has a test that I watched fail with the guard removed.

**What this does not deliver yet.** Prismic gets the two new fields only when `main` moves (maintenance's `prismic-models` workflow, `apply` job). So the captions and the pin are content that can be filled in only after #424 promotes, as a release the operator publishes. The old code ignores both fields, so the order of the two steps carries no risk.

Gates: unit 93 files, 2,007 tests, nine of them new. svelte-check and lint are clean. The `@smoke` tier runs in CI.

## 2026-12-08 — The menu shows no native scrollbar; boxes that can't fit get a designed thin one (#437, branch `claude/nav-menu-no-scrollbar`)

The operator's rule, 12-08: "no native scrollbars within the page, if it hasn't been styled it isn't intended (this is a style rule) doesn't include the full page scrollbar." His screenshot showed the menu overlay at 1440×900 with a grey browser scrollbar beside Meet With Us. It was staging only: #419 added Shop as a fifth link and capped the list at `max-h-[calc(100dvh-12rem)]` with `overflow-y-auto` as a backstop. Two different things made that box scroll.

**The 1px at 60px type, Chromium only.** Besley's content area is about 1.68em. Under `leading-tight` (1.25), the last link's glyphs hang about 0.215em, 4.9px at 60px, below the anchor's box. That is past the list's 4px padding, and Chrome counts the 1px as scrollable overflow, enough to draw a 15px classic scrollbar. WebKit doesn't count it. Neither the `::after` underline nor the transform was involved: each was ruled out by removing it. Six pixels of list padding at that tier absorbs it, and every link stays exactly where it was. `overflow-y: clip` on the links was tried first and abandoned: where a link's box ended on a fractional pixel, it shaved the lower half-pixel row of the 1.5px active underline, about 20% of its ink at 800×1000.

**Short windows.** Under about 490px of height the five links at 26px didn't fit: 61, 101 and 116px over at 932×430, 844×390 and 667×375, in Chromium and WebKit alike. Below 491px the menu now scales as a whole. The font size is `clamp(16px, (100dvh − 204px) / 11.173, 26px)`, where 11.173em is five links of 1.8654em plus four 0.4615em gaps. Padding and gap are in em, so they keep the 26px tier's 8px and 12px proportions. It fits down to 383px (378.8px is the true edge; 383 keeps 4px of slack), at 20.2px type on 932×430 and 16.6px on 844×390. From 492px up it is pixel-identical to staging. The first cut tightened spacing from 500px down; round 1 caught that it changed a menu that already fit.

**Rem against px.** The cap, gaps and padding were rem while the type is px, so a visitor with a 24px browser text size saw the list overflow by 135 to 162px. They are px now, identical at the default root.

**Below 383px of height the overlay itself scrolls.** Round 2 found the case no one had measured. At 400% zoom on an ordinary laptop window (1366×650 becomes about 341×162 CSS px), `100dvh − 192px` is negative, so the capped list was its 8px of padding. No link was in sight, Tab moved focus into an 8px window, and there was no room for a thumb. Round 1 had measured 400% only at WCAG's 320×256 reference, where the box is 64px and looked merely tight. Below 383px the list now drops into flow under the header and the overlay scrolls, with scroll padding so a focused link lands whole. There the overlay spans the layout viewport rather than `100vw`, because at `100vw` its bar sat under the page's own 15px bar. Every menu link's position and size is identical to the previous head at 28 home/site menu and window-size pairs from 383px up. The first measurement of that said otherwise, because it read geometry mid-way through the overlay's `fly`, which still runs under reduced motion.

**Hidden or designed: the operator's call.** The cart drawer, the inquiry card on a 375×560 phone, and the menu below 383px can't fit, so something must scroll. The first cut hid their bars. Round 1 showed that hiding left the drawer at 1280×530 ending in a gap that looked finished, with Checkout 269px below and no cue. The operator picked a designed thin bar (1:28pm PT): `scrollbar-designed` in `app.css`, the site's text grey at 40% on no track, proposals for Tim to restyle. It is faint, about 1.6 to 1.7:1 against paper and white. The cue shows at rest only with classic scrollbars; phones and default macOS overlay it while scrolling, as before.

**Belief corrected: `scrollbar-width` is not harmless in Safari.** In WebKit, any standard scrollbar value turns the `::-webkit-scrollbar` rules off (`usesStandardScrollbarStyle`). Safari 18.2 to 26.1 reads `scrollbar-width` but not `scrollbar-color`, so the first designed version would have drawn a system-grey thin bar there, unstyled. The standard pair now sits behind `@supports (scrollbar-color: auto)`. That rests on WebKit source and MDN compat data; no macOS Safari was available to see it.

**The sweep** crawled 19 routes at five sizes with real scrollbars (Chromium launched without `--hide-scrollbars`), plus the inquiry pop-up and the drawer with one to three items. It fixed the drawer, the inquiry card and the cart note's textarea. It listed without changing: the audit report's buyer-questions table, a horizontal bar on phones, where fitting it is a layout change to a prospect-facing page; the report's internal edit panel; and the contact and meeting-outcome textareas. The inquiry card's `100vh` cap can put its end below a phone's visible edge (#438).

**The gate** is `tests/smoke/menu-fits.spec.ts`, 23 cases. At one size per height band and at the band edges, the list has nothing to scroll and every link is wholly in view. On very short windows (341×162, 360×200, 667×375) a wheel reaches the last link, and each link once focused is wholly seen. It waits for `document.fonts.ready` but never names Besley, so a font outage or a typeface change doesn't turn it red. Each guard was watched fail:

- the pre-fix code at 1440×900 and 844×390;
- dropping the 6px padding;
- 26px instead of the clamp;
- a rem cap;
- the previous head's short-window cap (341×162 and 360×200);
- a short-tier overlay that can't scroll, which only the wheel catches, because `focus()` scrolls an `overflow: hidden` box from code.

Two instruments were wrong on first contact. 360×225 passed on the old code, because its 33px capped box still held one 29.8px link at a time. A synthetic touch swipe moved neither these boxes nor a plain `overflow: auto` control, so it was discarded, and touch scrolling is unmeasured. No gate can see a scrollbar at all, because headless Chromium hides them.

Three Opus review rounds. Round 1 was dirty: the spacing change where the menu already fit, the underline clip, rem spacing, 400% zoom at 320×256, and the drawer's hidden Checkout. Round 2 was dirty: the 8px strip at laptop 400% zoom, and the Safari 18.2–26.1 bar. Round 3 found minors only, all in the test and comments, and they are folded in. On touch phones held sideways, `LandscapeModal` covers the site, so the short tier is mainly desktop zoom and short windows.

## 2026-12-09 — Safari Favorites and iOS home screens show the red door, not a letter tile (#440, `1fbdbd2`)

Tim sent the operator a screenshot of his Safari start page: reddoorla.com was Safari's fallback, a red tile with a white "R", beside Chase, Harvest and Prismic with their marks. The site linked only the 32px `favicon.png`, and `/apple-touch-icon.png` answered 404, so Safari had nothing to draw. There is now a 180×180 `static/apple-touch-icon.png` and its `<link>` in `app.html`.

The tile is the red door on white, matching the favicon; the operator picked it mid-session ("red on white please") over the white door on a full-bleed `#e51937` tile, which the brief had proposed as the default because it kept the colour of the tile people already saw. Both are in the PR body, with the one-line `cp` that swaps them (the alternative lives in the home base, `briefs/2026-12-09-reddoorla-touch-icon/images/red-180.png`). The door is alone, no name, per the style guide's Logos rule.

The site had no vector of the whole mark. `OpeningAnimation.svelte`'s clip path is the door's outline only (290.72×183.85, no window). The window was measured off the 240×152 `reddoor_logo.png`: top at 14px, bottom at 65px, right edge at 224px, its left side parallel to the outline's diagonal; scaled by 290.72/240 that is (135.7, 17)–(271.3, 17)–(271.3, 78.73)–(33.3, 78.73), and the window's bottom lands exactly on the outline's 78.73 shoulder, which is how the two sources were confirmed to agree. The mark is 60% of the tile's width (108px of 180, 36px sides, 55px top and bottom), well inside iOS's corner radius. The PNG is RGB with no alpha (colour type 2, no `tRNS`), 1.2 KB, because iOS fills transparency with black.

No 192 or 512 icon and no manifest: without a manifest, a sized `rel="icon"` would compete with the 32px favicon for the browser tab.

The `@smoke` spec `touch-icon.spec.ts` follows the link from `/` and reads the served PNG's IHDR and chunk list. It was proved both ways locally: it passes with the change and fails against staging's old `app.html`; and after review round 1's one minor (a colour-type-2 PNG can still be transparent through `tRNS`) the chunk walk was added and fails on a type-2 copy of the icon carrying `tRNS`. The reviewer argued both sides of whether 180×180 is a design value the gate must not pin, and ruled it Apple's interface contract, not something Tim would restyle. A local run needed the container's Chromium through a throwaway config, because the repo's Playwright pins a newer headless shell than the container ships.

Verified on `staging.reddoorla.com` at 11:07am PT: 200, `image/png`, byte-identical to the committed file, and the link on `/`, `/about` and `/medtech`. This entry rides a follow-up PR because it was missed in #440.

## 2026-12-10 — The Brand Friction lead-gen landing page, `/friction-score`, staging only (#443)

Tim's Figma (RD-Sales-Funnel-LP, frame `5575:215`) is now a route, and its certificate (`5573:192`) is a component that takes a name, title, date, logo and score. The page is for the Brand Friction quiz that Nicole is still designing. Production waits on that quiz, by the operator's call in the 12-10 cockpit.

**"Staging only" is a gate in the code.** `staging` is promoted into `main` wholesale, so the branch can't keep the page off production. `+page.server.ts` returns a 404 unless `currentlyShowsHidden(undefined)` says yes. That happens only in dev or where `PRISMIC_HIDDEN_CONTENT=show` is set, and only the staging Netlify site sets it. Both Netlify previews checked it on real builds on 12-10: the staging site's preview served 200 with `x-robots-tag: noindex, nofollow`, and the production site's preview served 404.

The review's correctness lens corrected one belief. The first draft passed the preview cookie through, as hidden Prismic documents do, but any `io.prismic.preview` cookie, stale or forged, would then have served the page on production. A preview session no longer opens it, and a mutation restoring the cookie turns the test red. To launch the page, delete the gate.

**The bands are thirds**, 0–33 Low, 34–66 Hidden and 67–100 High. The comp names no cut points, but its bar SVG puts ticks at 0, 245, 490 and 735 of a 735 track, and the 62 fill is 455 of 735.6. The certificate is laid out in the frame's own coordinates: percentages of 997 × 721 and `cqw` type. So it is one piece at any width, and every element measured within about 2px of the frame when rendered flat at 997. The paper and guilloché border are one WebP, 226 KB (from a 1.05 MB export). The bar is the comp's SVG, with the fill computed from the score.

**Three defects the review found that I had shipped:**

- **The red band's paragraphs rendered at 18px/200, not 21px/300.** The band set its type on the column and relied on inheritance, but app.css's `@layer base` `p` rule targets the element and wins. The certificate footer's weight lost the same way. A role's type has to sit on the `<p>` itself.
- **The band's content column started 37px left of the comp.** `calc(20% + 51.6px)` in `grid-template-columns` resolves the 20% against the grid's content box, not the page.
- **The tilted, absolutely placed certificate covered text at both ends of the width range.** It hid the lead's line ends from 1024 to about 1120 (192 text pixels at 1024), and the headline above 1440 (1956 at 1600, 4936 at 2560). The headline's size is capped at 96px while the card grew at 45vw.

  The fix puts every section's content on a 1440 stage centred in the window. The certificate is sized and placed in stage units (`--u: min(1vw, 14.4px)`), and the stacked layout takes over below 1264. A pixel sweep that shows and hides the card measured no covered text at any width from 1024 to 2560.

**Lighthouse.** The first local run scored accessibility 96. axe read the tilted card's band labels against the bar's coloured `<span>`s, because the rotation makes their bounding boxes overlap, and `aria-hidden` did not stop it. Drawing the bar as an SVG, as the comp does, gave 100 on desktop and mobile.

**Kept from the comp, with reasons in the PR:** the site's red (#D71920) rather than #E31937, and the wordmark grey darkened to #6b6c6d for AA. The comp's raster mock-up is replaced by the live component tilted in CSS. The hero sub-copy says "Survey", as the frame does, though the brief called it the Quiz.

`mobile-overflow.spec.ts` caught one real overflow at 320: the header button ran past the edge until the wordmark was allowed to wrap. The layout's delayed scroll-to-top, which undoes a hash link clicked in the first 600ms, is filed as reddoorla/reddoor-website#444 rather than fixed here.

### 2026-12-10 (later) — `/friction-score` gets the site footer, and its wordmark goes home (#445)

The operator, looking at staging: "why doesn't it have the footer?" and "reddoor creative should link back to the main site". I had hidden all the site chrome (`siteChrome: false`) because Tim's frame ends at the red band and draws its own header. Read wrongly: the brief's "not linked from the site's nav or footer" was about the site not pointing at the page, not about the page having no footer. Now the page says `siteNav: false`, a new layout flag that drops only the site nav (as the shop's `shopChrome` already did for its own header), so the site footer follows the red band; and the "Reddoor Creative" wordmark is a link to `/`. A smoke test pins all three (the footer is there, the only home link outside it is the wordmark, so the site nav is gone, and the wordmark's href is `/`); each of the three went red when its piece was undone.

### 2026-12-10 (evening) — `/friction-score`: the certificate looks printed, and the page has its own share image (#446)

> Superseded in part by 2026-12-11 — `/friction-score`: the certificate matches Tim's Figma (#447).

Two asks from the operator. "Is there a way to make the text/images look more like they're actually on the diploma rather than floating above it?": everything on the certificate now multiplies into the paper (`mix-blend-mode: multiply`), so the sheet's grain and tone show through the ink, and the logo's white ground (Tim's comp drew it on a white rounded card) drops out, so a client's logo reads as printed on the sheet. The text also passes through a small SVG displacement filter (fractal noise, scale 0.8), so its edges have the slight unevenness of ink in paper fibres. It is applied to the text only: at 1.2, and on the logo, the logo's small tagline blurred.

"OG image could be better": the page shared the site's default card, which says only "Reddoor Creative". It now has its own 1200 × 630 card, `src/lib/assets/og/friction-score.jpg`, drawn from the page itself with Playwright (the headline beside the tilted, printed certificate). It is a static file, so a later change to the hero will not redraw it.

### 2026-12-11 — `/friction-score`: the certificate matches Tim's Figma (#447)

Tim, in Discord at 10:41am PT, beside a crop of staging and his comp: "hmmm.... these are not the same". Everything was measured rather than read off his crop. The flat certificate (`5573:192`) was matched into the 1440 frame and into a staging screenshot with SIFT features and a RANSAC homography, which put the comp's corners at (766, 495), (1373, 650), (1259, 1054) and (618, 884). Staging's were (787, 499), (1391, 621), (1257, 1010) and (601, 865): turned about 2.8° too little and sitting about 22px high. The comp's certificate is one raster, a photographed mock-up (`5575:253`) with no live layers, so its corners are the only ground truth there is. A Python model of the CSS transform was first shown to reproduce staging's measured corners to within 1px; then it was fitted to the comp. `perspective(272.044u) rotateZ(18.317deg) rotateX(27.327deg) rotateY(-8.164deg)` on a 45.107u box lands every corner within about 1.3px (the homography itself is good to about 1px), with no skew. The old `skewX(-6deg)` was standing in for the missing `rotateY`. The depth is now in `--u` too: the old `perspective(2600px)` did not scale, so 1264 was a flatter picture than 1440.

**This corrects the 2026-12-10 (evening) entry's belief that multiplying everything into the paper was the printed look.** It is right for the ink and wrong for the logo, because Tim's comp puts the logo on a white rounded card, and that card was one of the things he saw missing. Multiplying also darkened the red: the comp's "62" samples at rgb(226 67 91) on its paper, and staging's at rgb(197 20 31). The ink is now laid down at 80% opacity instead. Solving for the comp's colour over this paper gives 0.75 to 0.8, and the result reads rgb(218 63 72). The red stays the site's `primary` token, which the site maps Tim's `#E31937` to everywhere. The band labels now sit where the comp sets them: "Low" from x 210.6, "Hidden" centred on 512.8, "High" ending at 812 (of 997). They had been centred in thirds.

Review round 1 (one Opus reviewer, three lenses) was dirty with one major. The opaque card, painted after the recipient block, hid the date completely when a long name and a long title ran the block down into it. The overflow is older than this PR, and on staging the date overprinted the multiplied logo. The card now paints first, so the date prints over it again, and the overflow itself is filed as #448. Its minors were folded in: the label rules are now first, last and middle rather than counted to three, and this entry. The overlap check (the projected corners against every hero line box) passes from 1263 to 2560, with the tightest gap 44.5px at 1264 against staging's 45.8. My first figure, 48 against 51, came from a coarser method.

Tim also asked to "switch the scoring labelling", with no wording. The operator chose to land this now and take the labels later. They are one edit in `BANDS` in `src/lib/friction-score/score.ts`. The share card (`src/lib/assets/og/friction-score.jpg`) is static and still shows the old certificate.

### 2026-12-14 — `/friction-score`: a higher score is less friction, and the logo has a transparent ground (#450)

The operator, on #447 live: "this is better, flip the labels, (higher is less friction) and the medtech logo is missing its transparency".

The labels now run High → Hidden → Low along the bar, which fills from the left with the score. 0–33 is high friction and 67–100 is low; the cut points are still assumed thirds. That is the one edit `BANDS` was kept in `score.ts` for: the order is reversed and the ids follow, because `frictionBand` takes the first band whose `max` holds the score. The tests changed first. Ten went red for the right reason, then green on the flip. The sample's 62 stays "Hidden Friction".

**The logo, and a belief corrected on contact.** The white rounded card that #447 brought back from Tim's comp (`5573:205`) was what read as "no transparency": the logo sat in a white box on the cream paper. But removing the card alone would not have helped. Both the repo's asset and the Figma original (a 1672 × 941 RGB PNG with no alpha channel) are drawn on opaque white, at (254, 254, 254) in the asset. The sample logo is now rebuilt from the Figma original with colour-to-alpha against white. Each pixel gets the least alpha that explains it as a colour over white, so its anti-aliased edges keep their colour instead of a white fringe. Composited back over white, it matches the source to a mean of 1.12 of 255 (p99 8). It is trimmed and 480 wide, a 23.5 KB WebP with alpha, against the old 6.4 KB. The card is gone. A real client logo will need a transparent ground too, and the component's comment says so.

### 2026-12-14 — `/friction-score`: the share card is redrawn with the new certificate, by a script this time (#451)

The operator: "redraw the og share card with the new certificate". #446's card had been drawn by hand, so #447 and #450 left it showing the old certificate: the old tilt, the darker ink, and the Low-to-High labels. `scripts/og/friction-score.mjs` now draws it from the page itself. It loads `/friction-score` at 1200 × 630, hides everything but the hero's wordmark, headline and certificate, and sets those for the card. The certificate gets the hero's own fitted turn, with the depth at 6.031 × the box's width, as in #447. It writes `src/lib/assets/og/friction-score.jpg`: 1200 × 630, 133 KB, against the old 118 KB. Production 404s the page until the quiz ships, so it runs against dev or a preview.

**A defect met twice now.** The first draw lost the certificate's score bar, because a rule meant for the page header (`.bar`) also matched the certificate's `svg.bar`. #446 hit exactly this. The script's rule is `header.bar`, with a comment saying why. The first layout also had the headline's "?" touching the certificate's edge, so the headline is 60px and the certificate starts at x 585.

Later the same day, in the same PR: **the hero now shows Tim's own image, and the logo's white card is back.** Tim, in Discord at 10:14am PT: "Is there a reason you can't use the image I made? … The existing execution is not working. … now it looks fake again the way it's floating". His `score_card-mockup_3000px.png` (2998 × 2277, with alpha) is the Figma mock-up (`5575:253`) re-exported with the labels flipped. Registered against the Figma raster, it is a pure ×1.366 scale with no rotation, and the rest matches to a mean of 3.2/255; the differences are the swapped labels and the logo. So #447's fitted geometry was already right, within 1.3px of the same corners. What read as fake was the light. The photograph's paper falls from 234 at the top-left corner to 210 at the bottom-right, a lit sheet. #447's HTML certificate read 226 to 232 at every corner, flat lit, under a uniform CSS drop shadow. The hero now shows his image, as 900w and 1800w WebPs (98 KB and 314 KB), in the comp's own frame for it: 868 wide at x 558, y 471 of 1440, in `--u`. `FrictionScorecard` is no longer on the page. It stays as the certificate a real score will print on. The share card draws the hero, so it now shows his image too. The operator then reversed his own ask: "add the white back around the logo, it was my mistake to ask to remove it". The component's `.logo` has its white rounded card again, exactly as #447 had it. The alpha-keyed sample logo from #450 is no longer shown anywhere, since the page no longer renders the component; it stays in the repo as the sample for when the quiz renders a real certificate.

And then the image came back out, in the same PR before it landed. The operator, to Tim at 10:22am PT: "ideally not, that's wicked heavy on the page, the better way is figuring out what you did and having it happen clientside". To me: "I want to programmatically implement this so we can still deliver these dynamically". A static photograph can't carry a real recipient's name and score. Tim's sketch (10:27am PT) names the two things that make his read as real. The sheet's edges curve, where ours are straight: the "envelope" the design is rendered in. And the shadow is dark and tight where the sheet touches the ground along its lower edges, where ours is one even offset blur. So the hero is back on the live `FrictionScorecard`, as on `staging`; his WebPs are removed, and the share-card script is back to drawing the 3D certificate. What stays from this PR is the script, the redrawn card and the logo's white card. The curve and the contact shadow are the next piece of work.

### 2026-12-14 — `/friction-score`: the certificate bows, touches the desk and is lit, in code (Tim's "envelope") (#452)

Tim, at 10:14am PT, about the hero's certificate: "now it looks fake again the way it's floating". At 10:27am PT he sent a sketch of a straight sheet beside a curved one: "It's the 'envelope' the design is rendered in and then how the shadow makes it feel like it's touching the ground". The operator wanted it done in code, not with Tim's image, so the certificate stays dynamic. The live `FrictionScorecard` now sits inside a new `FrictionScorecardSheet` that adds three things: the bow, the shadow and the light. Every number below was measured against Tim's PNG, and every check ran at 1440 page px.

**The instrument came first.** Tim's PNG separates cleanly: the paper is opaque (alpha > 250), and the shadow is pure black at partial alpha (mean rgb 7). So a render of ours, isolated in Playwright with every other element hidden and `omitBackground`, can be read exactly as his is. One script (`analyse.py` in the session) reads three things off either image: the outline's corners and the bow of each edge against its chord; the shadow's alpha outward from each edge at 1–50px, at 10%, 50% and 90% along the edge; and the paper's brightness at the four inner corners. Before any verdict, it was run on staging's flat certificate. It found #447's corners within 2px ((765,495), (1373,649), (1258,1053), (619,882) against (766,495), (1373,650), (1259,1054), (618,884)) and straight edges (bows under 0.3px). It also read the brief's light numbers back: Tim's 235/214/212/227 against the recorded 234/212/210/220, and staging's 232/228/230/233 against 232/226/230/231.

**What Tim's sheet does, measured.** The two long edges bow toward the bottom of the image: the top edge sags 6.4px inward and the bottom edge bulges 5.6px outward (13.1 and 11.4px on his 1800-wide WebP), measured against the chord between the found corners. The fit below measures against the chord between points 2% in from each corner, which reads the same bows as 6.24 and 4.93. The short edges are straight within 0.5px. **There is no shadow on the top or left edges**: alpha is 0 by 2px out. The right edge carries a long, soft shadow: 67/56/44/31/21/14/9/6 out of 255 at 4, 6, 9, 13, 18, 25, 35 and 50px. The bottom edge is almost bare at its middle (13 at 2px, then nothing), and near both corners it is as wide as the right edge. The light falls off about 20 levels from left to right and 8 from top to bottom. The brief described the shadow as "lower and left edges", by eye; the alpha says lower and right.

**Belief corrected on contact: it is not a bent sheet.** The first model was physical. I fitted a cylinder (the ends lifted, the middle on the desk) through the hero's own transform chain, `perspective rotateZ rotateX rotateY`, to the whole outline. From every start it converged to the same answer, rms 1.32px, but with bows of 2.5/−2.2px against Tim's 6.2/−4.9. A real bend cannot give his bow and his corners together. His word was the right one: an envelope warp is a 2D drawing operation. So the sheet sags within its own plane by a parabola, 1.06% of its width at the middle and nothing at the short edges, and the 3D turn is applied after that. Refitted together, the turn is `perspective(245.206u) rotateZ(18.273deg) rotateX(27.09deg) rotateY(-7.792deg)`, in place of #447's `272.044u / 18.317 / 27.327 / -8.164`, on the same box. The whole outline then lands within rms 0.87px, 1.9px at worst. An extra term letting the sag differ from top to bottom took the bows to 6.21/−5.09 (Tim 6.24/−4.93). It was dropped, because it makes each strip's map bilinear rather than affine, and the strips would no longer meet exactly. The cost is about 1px of bow.

A first attempt at that fit matched each model point to a contour point by its fraction along the edge. That stalled at a sag of 2px, because the spacing errors along the edge outweighed the bow. Point-to-curve distance found the 6.9px sag.

**How CSS bends it.** CSS cannot bend an element, so the sheet is 8 vertical strips. Each strip is a full copy of the certificate, clipped to its slice by `clip-path`. Each strip is moved by `translateY(cqw) skewY(rad)` about its own left edge, so both of its edges sit on the parabola. Neighbouring strips land on the same two points, so the sheet is unbroken. The chord is off the curve by SAG / 8² of the width, about 0.1px. Each strip reaches 0.4% back over its left neighbour (it paints later) to hide antialiased hairlines, which is invisible because every copy's paper is opaque. Only strip 0 emits the ink filter's `<svg>` (a new `inkFilter` prop on `FrictionScorecard`), so the document holds one `#scorecard-ink`. An SVG `feDisplacementMap` warp was considered and not tried. Chromium samples displacement maps nearest-neighbour, which would step the guilloché's fine lines, and Safari's filters on HTML were a further risk.

**The shadow.** The flat drop-shadow the page used is gone, on both layouts and in the share-card script. The right-edge profile fits two blurred shapes tucked under the paper: a near one (σ 12.8px, its edge 7.6px inside the paper by the fit, 12 of 997 design units or 7.8px as drawn, alpha 1) and a far one (σ 54px, alpha 0.275). Their tops and lefts sit far enough inside the paper that nothing shows there. The bottom middle could not come out of a flat shape: the paper's bow covers only 4.5px more at the middle than at the corners. So each shape's bottom edge rises toward the middle by a cubed parabola: the ends lift, and the middle sits on the desk. They are drawn as one SVG polygon each, in the certificate's 997 × 721 units, blurred in `cqw`. A hairline drop-shadow on the bent paper is the contact line. Measured afterwards, the right edge's middle reads 65/55/41/29/18/11/8/5 (Tim 67/56/44/31/21/14/9/6). The bottom corners read 80/67/49/31/18 and 71/57/40/24/10 (Tim 95/67/41/23/14 and 69/67/52/34/21). The bottom middle, the top and the left read 0–1 beyond 2px, as Tim's do.

**The light** is a multiplied overlay inside each strip, so it bends with the sheet: white to 94% across and to 97% down. The corners read 232.5/215.7/211.6/225.6 against Tim's 234.9/214.2/211.6/226.9.

**A defect the eye caught, and its cause, measured.** In Chromium the whole certificate went soft once the far shadow was added. Laplacian variance on a 2× crop fell to 110, against 545 on staging; WebKit read 475. Turning off the paper's own filter changed nothing; removing the far shadow alone restored it. Chromium was rasterising the 54px blur and the paper together at a low scale under the 3D turn. `will-change: transform` on the shadow layers gives them a layer of their own, and the variance is back to 468, with the shadow numbers unchanged.

**Kept.** The no-overlap rule still holds. The certificate's nearest painted pixel to the hero copy's text boxes is 43.0px at 1264, 56.6 at 1300 and 73.0 at 1440. Staging's flat certificate reads 42.5px at 1264 with the same instrument (#447 recorded 44.5 with its own). 390 and 900 keep the in-column layout, with no horizontal overflow at any width. The logo's white card (#451) is inside every strip. `scripts/og/friction-score.mjs` drops its drop-shadow override, takes the new turn (perspective 5.436 × the box's width) and has redrawn the card. Screenshots before and after, at 1440, 1280, 900 and 390, are in the home base's `briefs/2026-12-14-friction-score-envelope/images/`, beside Tim's image.

**Cost.** The DOM holds 8 copies of the certificate. That means one image decode drawn 8 times, 8 copies of the text, and the ink filter drawn once per copy.

**Review round 1 (three lenses) found one real defect.** `aria-hidden` hid the seven extra copies from screen readers but not from find-in-page or crawlers. On the round-1 deploy preview, Ctrl+F for "Hammersmith" stepped through 8 matches, 7 of them clipped out of sight. Staging's flat certificate gives 1. Every strip is now `inert`, and the sheet is one `role="img"` whose label carries the certificate's words (a caller may pass its own). The same count on the fix gives 0. The hero's certificate is an illustration, and its words are in its label. The rendering lens found no seams, no double-darkening and no clipping, at 1440, 1280, 1264, 1263, 900, 390 and 320, in Chromium and WebKit, at 1×–3×. It measured one cost of the technique: skewing resamples each copy, so the certificate is 17% softer in Chromium (Laplacian variance 480 against 578 unskewed) and 33% softer in WebKit at 1× (574 against 855). That is accepted as the price of the bow, and filed as an issue.

**Review round 2 found round 1's fix half-done, and a corrected belief.** The round-1 count of 0 was Chromium's alone. In WebKit, `window.find` still matched all 8 copies, because WebKit's find does not skip `inert` text: on a control page, Chromium and Firefox skip `<div inert>` and WebKit finds it. Crawlers were never helped either, since `inert` leaves the HTML as it was, and `curl` counted the name 10 times. A second control showed what all three engines skip: text drawn as CSS generated content (`::before { content: attr(data-text) }`). It renders, but find does not match it and it is not in the HTML's text. So `FrictionScorecard` has a `ghost` mode. Each element's words go in `data-text` (the footer's tail goes in `data-after`, drawn by `::after`), and its text expression is empty. That is attributes and expressions only: an `{#if}` inside a snippet put hydration markers into the plain card's HTML and broke an existing test, and that test was left as it was. The sheet draws all 8 copies in ghost mode. Hammersmith now gets 0 find hits in Chromium, WebKit and Firefox alike. The hero renders pixel-identically, except for the logo's white card from #451, which was not in the earlier capture. The sheet's own label now carries the band, as the certificate's bar label did ("41 out of 100, Hidden Friction, prepared for …").

**Review round 3, on the round-2 fix alone, was clean.** Its instrument was SSR-rendered plain and ghost cards, screenshotted flat at 997 and 500px, after first checking that two plain renders were byte-identical and that a one-letter change was caught. Plain and ghost came out byte-identical in Chromium, WebKit and Firefox for five cases: the sample; a 79-character name with a 78-character title; quotes, `<` and `&`; score 100 with a one-letter name; and score 5. Its one minor, that no gate test proves the ghost words are drawn (deleting the `::before` rule would blank all 8 copies and every test would stay green), needs a browser test, so it is filed on #453. Rounds: 1 dirty (one major), 2 dirty (one major), 3 clean.

### 2026-12-14 — `/friction-score`: the certificate is drawn with WebGL, sharp again (#458)

> Superseded in part by 2026-12-15 — `/friction-score`: the WebGL ink is no longer roughened, which speckled it on retina screens (#469).

> Superseded in part by 2026-12-15 — `/friction-score`: the WebGL draws only on 1× screens; the HTML's softness was its ink filter, not the bow.

The bow from #452 cost the certificate its sharpness. The HTML draws it as 8 skewed strips, and the skew resamples every copy: WebKit lost a third of its Laplacian variance (574 against 855 for one unskewed strip at 1440@1, and 479 against 702 at 390@2), and Chromium lost 17%. The operator's call at 11:52am PT was "try 1, if that doesn't work we'll use webgl". Option 1 was supersampling, and it did not work. At 12:47pm PT he chose to ship the WebGL to every browser with WebGL2 and to move the ground shadows into it.

**What it is.** `src/lib/friction-score/sheet-gl.ts` is lazy-loaded on mount, 13.9 KB (6.0 KB gzipped) before the shadow and fill code; that code was not re-measured. It reads the server-rendered certificate's computed styles and draws the certificate in Canvas 2D at three times the canvas's resolution, capped at 2048 texels wide. It then draws that as a WebGL2 mesh, bent by the same parabola as the strips (`bow.ts`'s `SAG` and `drop()`), and turns and projects it with the homography of the page's own CSS turn. The canvas sits beside `.tilt`, screen-aligned, never inside the turn. The HTML sheet stays as the server render, the no-JS view, and the view where there is no WebGL2. `data-gl` hides its paper by opacity, not visibility, because the GL reads text out of it. The ground shadows are two polygons in `bow.ts`, read by both the SVG and the GL. The GL fills them on a 256-per-width grid, blurs them on the CPU (three box passes per axis, at Kovesi's widths), and samples them as a 327 × 264 R8 texture through the same homography.

**Measured on the deploy preview** (ink only; registered; bow ÷ one unskewed strip):

|                   | shipped HTML | WebGL at `96fe899` | WebGL at the final head |
| ----------------- | ------------ | ------------------ | ----------------------- |
| Chromium 1440 @1× | 0.989        | 1.378              | 1.378                   |
| Chromium 390 @2×  | 0.770        | 1.083              | 1.083                   |
| WebKit 1440 @1×   | 1.012        | 0.775              | 0.821                   |
| WebKit 390 @2×    | 1.028        | 0.657              | 0.707                   |

WebKit's rise between the columns is round 2's `precision highp int`. The fragment shader's default int precision is mediump. WebKit's GL here gave the ink-roughness hash 16 bits, the hash collapsed, and the ink lost its roughness. With highp the roughness is back: about 1.3 grey levels of mean difference in the crop, which reads as slightly rougher edges and a 6–8% higher variance. Chromium's ANGLE was 32-bit all along, and its numbers did not move. WebKit-Linux's own HTML still reads sharper than its GL; that was settled. GPU memory peaks at 39 to 58 MB while a draw is in flight. Round 1 freed the paper, ink and shadow textures once the draw is done, so what stays is the canvas's own buffers, 6 to 25 MB.

**Why it is built this way** (from brief 2's session, which built the path; don't re-try these):

- **Supersampling** did nothing in Chromium at 390: the layer list came out identical, because Chromium folds the scale into the raster.
- **A canvas under the CSS turn** reads 0.24. Chromium resamples a canvas under any transform; `rotateZ(5deg)` alone gives 0.435.
- **Giving the canvas the inverse turn** reads 0.10. The inverse is flattened before it is composed.
- **WebKit (Linux) draws its own CSS turn several degrees off its own `getBoundingClientRect` geometry,** 9.7px rms of outline at 1440, against 0.58 in Chromium. The CSS ground shadows follow WebKit's drawing, not the GL's, so a dark wedge showed past the GL sheet. That is why the shadows moved into the shader.
- **The instrument had to register the crops** (phase correlation) before comparing variance. An unregistered crop measured a 4px drift as a loss of sharpness.

**Beliefs corrected on contact.**

- **The dropped word spaces** ("Preparedfor") were not a `fillText` quirk. Chromium's canvas `measureText` returns whole pixels at small sizes: a space at 10.4px reads 2, and the footer measures 470 at 1×, 438.5 at 2× and 454.3 at 3×. Advancing each word by that width, scaled up, ate the spaces. A line's same-style runs are now drawn as one string. Chromium's HTML also spaces glyphs on whole pixels at that size, so its fallback footer runs about 4% wider than the GL's. The GL follows the font's own widths, as WebKit's HTML does.
- **The shadow texture** is `ceil(rect × 256)` texels, and it was drawn over the unrounded rectangle, stretched by up to a texel: 53/33 alpha at 4/9px off the right edge. Drawn over its own extent it reads 61/40, against the HTML's 57/36 and Tim's PNG's 65/41 on the same instrument.
- **"34 MB of GPU memory"** left out the canvas's 4-sample MSAA buffer, 50.5 MB at 1440@2. The edge is now antialiased in the shader (distance to the uv edge in pixels plus ½, on a mesh grown by 2 CSS px). Outline against the HTML: rms 0.58px, max 1.0px.
- **Two races of one kind.** The sharpness instrument added its CSS after load, after the GL had already drawn: a crop read 1.98 because it held the paper and the recipient. The share-card script did the same and committed a wrong card in `96fe899`. Both now inject their CSS at `DOMContentLoaded`. Re-proving the instrument taught one more thing: Chromium ignores a CSS blur of 0.6px or less on a canvas at 1×, so a 0.5px blur proves nothing there. A 1px blur reads 0.082.

**Review: 4 rounds, all Opus.** Rounds 1 and 2 were full three-lens rounds (correctness and a11y; rendering; tests and rules). Rounds 3 and 4 looked at the previous fix alone.

- **Round 1, dirty.**
  - A reproduced major: with the font CSS delayed 5s (`app.html` loads Typekit and Google Fonts async), the GL drew 1.9s after load with no faces and kept Helvetica and Times for the page view, because it redrew only on a width or DPR change. It now redraws on `document.fonts` `loadingdone`. A normal load draws twice: once with the fallback faces at about 1.0s, then with Pragmatica and Besley at about 1.8s, which matches the HTML's own `font-display: swap`.
  - A failed redraw cleared `data-gl` but left the last canvas over the paper. Every path that shows the HTML now hides the canvas.
  - Folded in: the textures are freed after the draw; a superseded draw stops before it rasterises; `placement()` is checked before a context is made.
- **Round 2, dirty, two majors, both in the original code.**
  - `setup()` assigned `prog` before compile and link, so after one failed compile the next redraw used an unlinked program, drew nothing, called `onState(true)`, and hid the paper. The certificate was simply gone. `prog` is now set only after the link succeeds, and a draw that leaves a WebGL error throws to the HTML.
  - Under `forced-colors: active` the canvas printed system white straight onto the cream paper, where the HTML gets backplates. The GL now keeps the HTML while forced colours are on.
  - Also: only the newest draw's failure shows the HTML; `precision highp int`.
  - Three mutations that had left every test green now go red: `planeOf` ignoring `m44` (the hero's turn has m44 = 1.0414, about 30px at the corners); a tent for the parabola; `collapseRuns` without its end trim.
- **Round 3, dirty, introduced by round 2's fix.** The forced-colours check at mount meant a page loaded with forced colours on never registered its listener, so the GL never came back when they turned off. The check was cut; `draw()` and the listener already cover it.
- **Round 4, clean.** It checked the round-3 fix alone and found no defect, only a nit: with forced colours on at load, the page now makes a WebGL2 context, the shadow texture and four listeners that sit unused until forced colours turn off. That is the price of coming back, and it is accepted. Rounds 1 and 2 were full three-lens rounds, so a clean fix-scoped round closes the 3-lens review.

Minors filed: #463 (canvas line breaks ignore hyphens, dashes and CJK), #464 (no gate test of the GL path or its fallback; the shader's copy of the bend is untested), #465 (redraw triggers that do more work than they need).

**Not covered.**

- Firefox in the cloud container has no GL driver ("Exhausted GL driver options"), so only its HTML fallback was exercised. Its WebGL path is unseen. The operator's own Firefox, or a runner with a GPU, is the check.
- The GL redraws on a width, DPR, font, prop or forced-colours change and on a context restore, but not on a turn that changes with no width change. The live page always changes width with its turn.
- At 390, Chromium breaks "John / Hammersmith" (its HTML lays the name out at 87.96px in an 84.75px box), and WebKit doesn't (83.4px). That was so before this PR. `wrapRuns` measures at the page's size, so a dynamic name near its box's width can break differently from Chromium's HTML by a pixel.

### 2026-12-15 — `/friction-score`: the WebGL ink is no longer roughened, which speckled it on retina screens (#469)

> Corrects in part "the certificate is drawn with WebGL, sharp again (#458)" above.

On 12-14 the operator saw "what looks like pixelation on everything" on staging after #458. It was the shader's ink roughness: value noise at 0.9 cycles per CSS pixel, displacing the ink by up to 0.8px, a stand-in for the HTML's `#scorecard-ink` filter. At 1440 wide at 2× (a retina Mac) it flecked every glyph fill and ragged every edge, in Chromium and WebKit alike. Retina desktop had never been measured: #458's table has 1440@1× and 390@2× only. Round 2's `precision highp int` made it worse in WebKit, where the collapsed 16-bit hash had been dropping the roughness.

The noise is removed, not set to zero: the hash, the value noise, `fractal()`, `u_rough` and `ROUGH`, and the `precision highp int` that existed only for the hash. Nothing else in the shader changed. The GL ink is now plain, with none of the HTML filter's roughness, and in the crops at 1440@2× and 390@3× it is clean. The operator chose this at 4:36pm PT on 12-14 ("Fix speckle, then split by data").

**Evidence**, GL before (`ae3a965`), GL after and the HTML, at 1440@2× and 390@3× in Chromium and WebKit: the workspace's `briefs/2026-12-14-friction-score-sharpness/images/s1-noise-*`. No unit test can run the shader (#464), so the screenshots are the only check that would catch the noise coming back.

**#458's sharpness table overstated the GL.** Its instrument, the Laplacian variance of the crop, counts noise as detail, so the readings above 1.0 (Chromium 1.378 at 1440@1×, 1.083 at 390@2×) were partly the speckle. A new instrument and the desktop/mobile numbers follow in the next entry.

### 2026-12-15 — `/friction-score`: the WebGL draws only on 1× screens; the HTML's softness was its ink filter, not the bow (`claude/friction-score-gl-1x-only`)

> Superseded in part by 2026-12-15 — `/friction-score`: on a desktop the certificate's ink is plain; a raised-cap WebGL was built, measured and not shipped.

> Corrects "the certificate is drawn with WebGL, sharp again (#458)" above: its sharpness table overstated the GL, and its account of why the HTML was soft was wrong.

**The instrument that rewarded noise.** #458 measured sharpness as the Laplacian variance of an ink crop. Variance counts noise as detail, so the shader's speckle (removed in #469) read as sharpness, and the GL's readings above 1.0 were partly speckle. Retina desktop was never measured either: only 1440@1× and 390@2×. The new instrument measures edges: on the registered ink crop it finds strong edges, samples each one's profile along its gradient, and takes the 10–90% rise distance in device pixels. The reading is the median width, against one flat, unskewed HTML strip (higher is sharper). It was proved before use. A second run reads 1.000 (within 0.2%). A 1px CSS blur on the flat strip reads 0.35–0.54, and a σ 0.5px blur on the GL crop 0.64–0.93. Staging's speckled GL (`ae3a965`) reads no sharper than #469's clean one (within 0.5%), where the old instrument gave the speckle +6–8%. Chromium ignores a 1px CSS blur on the canvas at 1×, so the GL's blur control is applied to the crop instead. The scripts and the proof are in the workspace's `briefs/2026-12-14-friction-score-sharpness/instrument-3.md`. Two full runs agreed within 0.1%.

**The numbers** (ink only; against the flat strip with the ink filter on; 1512@2 and 1728@2 read as 1440@2, since the certificate's stage stops at 1440 CSS px):

|               | Chromium HTML | Chromium HTML, no filter | Chromium GL | WebKit HTML | WebKit HTML, no filter | WebKit GL |
| ------------- | ------------- | ------------------------ | ----------- | ----------- | ---------------------- | --------- |
| 1440 @1×      | 1.001         | 1.002                    | 1.169       | 1.006       | 1.186                  | 1.118     |
| 1280 @1×      | 0.992         | —                        | 1.150       | 1.000       | —                      | 1.097     |
| 1440–1728 @2× | 0.905         | 0.993                    | 0.896       | 1.004       | 1.220                  | 0.758     |
| 900 @2×       | 0.892         | 0.954                    | 1.146       | 1.002       | 1.262                  | 1.106     |
| 390 @2×       | 0.913         | 0.999                    | 1.051       | 0.996       | 1.213                  | 0.987     |
| 390 @3×       | 0.935         | 0.999                    | 0.886       | 1.003       | 1.304                  | 0.856     |

**Belief corrected: the bow never softened the HTML.** #458 put the HTML's softness down to the skewed strips resampling each copy. On this instrument, the bowed HTML with `#scorecard-ink` turned off is as sharp as the flat strip in Chromium (0.95–1.00), and in WebKit it reads 1.19–1.30, sharper than anything else measured. What softens the HTML, where it is soft at all, is the ink filter's displacement. By eye, the GL and the filter-off HTML look the same at every size. The filter-on HTML differs in look more than in sharpness: its designed ragged edges show at 390@3×. The GL's measured lead at 1× is slight to the eye.

**What a draw costs** (Chromium, V8's sampling profiler on the GL chunk). About 190ms of main thread for the first draw and 75–100ms for the font-swap redraw, unthrottled. With the CPU throttled 4× to stand in for a phone, it is one draw of 0.6–0.7s in one burst: the fonts were already in, so there was no second draw. 55–60% of that is the texture upload (`texImage2D` of the two canvases).

**The split.** The operator was offered four ways (12-14, 5:20pm PT): remove the GL and drop the filter (my pick); remove the GL and keep the filter; GL on 1× screens only; or the GL everywhere. He chose the 1× split. `gl-gate.ts`'s `drawsGL()` is true only for a device pixel ratio below 1.5, read once in `onMount` before the GL's module is imported, so a denser screen never fetches it. Everywhere else the server-rendered HTML sheet stays, with its ink filter. So a 1× screen shows the GL's plain ink, and every other screen the HTML's roughened ink. A window moved to another screen keeps what it loaded with.

**Tests and mutations.** `gl-gate.test.ts` pins the gate (1 and 1.25 draw; 1.5, 2, 2.625, 3 and 4 do not; 0, negative, NaN and infinity do not). A scaffold spec in `friction-score.spec.ts` loads the page at 1×, 2× and 3×: the sheet gets `data-gl` at 1×, and at 2× and 3× no WebGL2 context is ever asked for. It needs WebGL2, so it stays out of the gate. Inverting the gate turned 2 unit tests red. Moving the threshold to 2.5 turned 1 red. Removing the gate's call from the component turned the 2× and 3× specs red.

### 2026-12-15 — `/friction-score`: the WebGL waits for the logo before it measures it (#472, `fix/friction-score-logo-race`)

In #469's browser check (Chromium, 900@2×, one load in about seven), the GL certificate drew the logo's white card empty. The cause: the logo's `<img>` has no size of its own in CSS (`max-width` and `max-height: 100%` only), so until it loads its box is 0×0, in Chromium and WebKit alike (it reads 129.3 × 32.0 at 1440@1× once loaded). `paint()` read that box, then awaited `drawable()`, which loads the image itself, and drew the loaded logo scaled into 0×0. Nothing redrew it: the GL redraws on the sheet's width, the DPR, font loads and forced colours, and an image arriving changes none of them. Most loads hid it because the logo, 24 KB and same-origin, beat the GL's lazy chunk and its fonts.

**Made deterministic first.** Holding the logo's response for 1.5s, staging (`e23302f`) drew an empty card on every load at 1440@1× in both engines: the darkest grey in the middle of the card read 206 in Chromium and 208 in WebKit, against 38 with the logo drawn. Evidence: the workspace's `briefs/2026-12-14-friction-score-sharpness/images/race472-*`.

**The fix.** `paint()` awaits the card's images settling (`imagesSettled()`: each `<img>` not yet `complete` resolves on `load` or `error`) beside the fonts, before it reads any box. A logo that fails stays failed: `drawable()` rejects, the draw throws, and the HTML sheet stays, as before. With the logo held for 0, 1.5 and 4s, the fixed build draws it every time in both engines.

**A test that first proved nothing.** The scaffold spec delays the logo and reads the darkest grey in the card's middle. Delayed by a fixed 1.5s on the dev server, it passed with the fix reverted: the dev server is slower, so a later draw measured the loaded logo. Holding the logo until 3s after the fonts were in then deadlocked, because `goto` waits for `load`, which waits for the held logo. And the route also held Vite's `sample-logo-medtech.webp?import` module, which held hydration, so no draw happened at all before the release. Holding only the image request, and loading to `domcontentloaded`, it reads 209 with the fix reverted (red) and passes with it.

**Tests and mutations.** Two scaffold specs (untagged, they need WebGL2): a logo released late is drawn (red with `imagesSettled` removed from `paint()`), and a logo that 404s leaves the HTML (red when `drawable()` swallows the error). Three unit tests pin `imagesSettled` with stand-in images: complete images settle at once, a loading one waits for `load`, a failing one settles on `error`. Dropping the `error` listener turned 1 red; waiting for nothing turned 2 red.

### 2026-12-15 — `/friction-score`: on a desktop the certificate's ink is plain; a raised-cap WebGL was built, measured and not shipped (#474, `claude/friction-score-desktop-plain-ink`)

> Corrects in part "the WebGL draws only on 1× screens; the HTML's softness was its ink filter, not the bow" above: what softens the text is drawing it through the filter at all, not the filter's displacement.

On 12-14 at about 8:50pm PT the operator said the text still read fuzzy at a glance on his desktop: "still better but what if we assume at least modern performance on desktop". Since #470 a retina desktop gets the HTML sheet with its `#scorecard-ink` filter.

**Tried first: the WebGL on desktops at any DPR, with the texture cap raised.** A desktop was `(pointer: fine) and (hover: hover) and (min-width: 1024px)`, read once per load. The pointer test leaves out phones and tablets, whose primary pointer is coarse. The width leaves out the 900 and 390 layouts and any phone that reports a fine pointer. At 1× the GL already asks for 2040 texels across, so 3 texels per device pixel at 2× needs 4081: the cap went from 2048 to 4096 there. Measured on instrument-3 (ink only, against one flat strip with the filter on):

|               | Chromium HTML | Chromium GL, 2048 | Chromium GL, 4096 | WebKit HTML | WebKit GL, 2048 | WebKit GL, 4096 |
| ------------- | ------------- | ----------------- | ----------------- | ----------- | --------------- | --------------- |
| 1440–1728 @2× | 0.906         | 0.896             | 0.941             | 1.004       | 0.758           | 0.792           |

The full texture bought Chromium +4% over the HTML and left WebKit 21% behind it, visibly softer to the eye. It cost 511ms of main thread for the first draw at 1440@2 and 280–390ms per redraw (2–3 draws a load), in this container's Chromium, which probably renders WebGL in software. Textures came to about 128 MB with mipmaps during a draw. It is kept, unmerged, on `claude/friction-score-desktop-gl` (`b687162`). Reviving it would take a different filter in the shader, not more texels: at full resolution, its 3×3 box average is softer than the browsers' own text raster.

**Belief corrected: the filter's roughness is not what softens the text.** A lighter filter was the next idea. A filter injected under its own id at the shipped scale (0.8) matched the page pixel for pixel, so the control held. At 0.4, and even at 0, with no displacement at all, the reading did not move (Chromium 0.906, WebKit 1.003–1.004): the mean pixel change was 0.002–0.004 grey levels, against 0.19–0.22 for no filter. What softens the text is drawing it through an SVG filter at all. So the choice was on or off, and at 2× the "printed" roughness was barely there to see. Readings and crops: the workspace's `briefs/2026-12-14-friction-score-sharpness/images/s4-filter-scale/`. (Changing the `scale` attribute of the page's own filter after load did not re-render in either engine, a trap for anyone retrying this.)

**What shipped.** The operator chose "Drop filter on desktop" at about 9:49pm PT (the workspace's `decisions/2026-12-15-0539-friction-score-desktop-crisp-filter.md`). It is one media query in `FrictionScorecard.svelte`, on the same desktop test, setting the ink's `filter` to `none`. It is CSS, server-rendered and live: a desktop window narrowed under 1024 gets the roughened ink back. Phones and tablets keep it. The 1× WebGL never drew the filter, so it is unchanged, and so is the share card, which `scripts/og/friction-score.mjs` draws through it at 1200 wide at DPR 1.

| ink, against the flat strip      | Chromium before     | Chromium after | WebKit before       | WebKit after |
| -------------------------------- | ------------------- | -------------- | ------------------- | ------------ |
| 1440, 1512, 1728 @2×             | 0.906               | 0.993          | 1.004               | 1.220        |
| 1280 @1× (the HTML under the GL) | 0.993               | 0.994          | 1.000               | 1.157        |
| 1440 @1× (the HTML under the GL) | 1.001               | 1.002          | 1.006               | 1.186        |
| 900 @2×, 390 @2×, 390 @3×        | 0.892, 0.913, 0.935 | the same       | 1.002, 0.996, 1.003 | the same     |

Two runs agreed to three places. Crops: the workspace's `briefs/2026-12-14-friction-score-sharpness/images/s4-plain-ink-crops/` and `s3-desktop-crops/`.

**Tests and mutations.** Five scaffold specs (computed style, so untagged) read the ink's `filter` in five contexts. A retina desktop and a 1× desktop must have `none`. A desktop window at 900, a phone (`isMobile`, touch, 390@3) and a tablet in landscape (1180 wide, touch) must have `#scorecard-ink`. Inverting the pointer test turned 2 red. Testing the width alone, which lets tablets through, turned 1 red. Dropping the width test turned 1 red. A rule that never applies turned 2 red. The pointer and hover tests are guarded only together: Playwright's touch contexts change both at once, so dropping either half alone leaves the specs green.

## 2026-12-14 — The Stripe shop lists only Products tagged for it (`claude/shop-opt-in-tag`)

The shop's Stripe account turned out not to be the shop's alone: Reddoor already takes invoices through it. Until now the catalogue was every active Product with a one-time USD default Price, which was right for an account that held nothing else. On go-live day the live account held one Product, "Design Services Test" at $1.00, made for invoicing, and the shop would have opened with it listed first, ahead of the six shop products. The operator asked for a way to hide a Product and then chose the opposite switch: a Product is the shop's only when its metadata says `shop = "true"`.

Opt-in and not a `hide` tag, because the failure of each is different. A forgotten `hide` puts an invoicing Product on a public page with a buy button, and nobody sees it until a visitor does. A forgotten `shop` leaves a new shop product off the page, which whoever added it notices at once. The check sits in `mapStripeProduct`, the one place a Stripe Product becomes a shop product, so the same line keeps an untagged Product off the listing, off its own page, and out of a cart: the carried cart re-reads every line from that catalogue, so neither the Product id nor its Price id can be put in a cart by a request that names it directly. The tests prove that last part with both ids. The value is matched exactly after trimming; `TRUE`, `yes` and `1` do not count, as `sold_out` already works.

Checked that the three new assertions fail with the one line removed (3 failed of 20 in `stripe.test.ts`) and pass with it (2046 of 2046 unit tests). No page changes: the fixture shop, which is what staging and every preview serve, never reads Stripe.

One thing to carry when this is promoted: every live Product the shop should sell must carry the tag first, or the shop opens empty. The six made on 12-14 were tagged before this branch was pushed.

### 2026-12-14 — The MedTech funnel's nav and footer carry no site links (Tim's MarkUp) (#456)

Tim pinned five notes at 10:57–11:05am PT on the "Brand Friction Offer" MarkUp board, for /brand-friction-audit. He then asked in Discord for them to "simplify this for approval". The brief that started this session named /medtech. MarkUp has no /medtech board, and all five pins sit on the offer page. Two of the five were Prismic content: the kicker "MedTech Founders" became "For MedTech Businesses", and the closing `cta_banner` was hidden through the slice's `hide` flag. The operator published both in a release at 11:37am PT. Three were code: pins 1 and 2 ("Remove about and Portfolio", "remove about"), and pin 5 ("Simplify footer for this landing page"), which gave the footer's three lines word for word.

**Scope, decided by the operator, not by me.** My first reading kept the code change to the offer page, because `INDUSTRY_NAV_LINKS` is shared with /medtech, /boise and /digital. The operator then said "apply to changes to medtech too". I took that to include the hidden band and staged /medtech's `cta_banner` hide in a second release. He corrected it: "just the header footer changes across the funnel pages, don't make content changes outside of the friction audit page". That second release was never published, and /medtech's content is untouched. The repo already names the funnel: `FUNNEL_PATHS` in `$lib/consent/metaPixel`, written for the Meta pixel, is /medtech, /brand-friction-audit, /schedule and /not-a-fit, and excludes /boise as "another funnel's front door". The layout keys on it, so one list decides both where the pixel fires and where the chrome is cut. A Prismic preview (`/preview/...`) is outside that list and shows the full chrome, as it does for the pixel.

**What a funnel visitor gets.** Every nav (the door nav over the hero, the absolute and fixed bars, and the mobile overlay) has no Portfolio or About. The industry pages keep Get Started, which opens the InquiryModal. Where a page would have neither links nor a CTA (/schedule, /not-a-fit), the phone's menu button is not drawn, since it would open an overlay holding only its close button. The footer is Tim's three lines in his order, in the old column's place and in label type. His "@copyright 2026" is written "©" with the year from the clock, as the old footer's was. Page content is untouched: /medtech's "Our Work" button and /not-a-fit's "look through our work" still link to /portfolio.

**Tests.** `industry-door-nav.spec` pinned Portfolio and About in /medtech's door nav; under "a human's design change wins" those assertions are inverted. It also found the normal nav with `getByText("Reddoor Creative", exact)`, which the new footer line would match too (strict mode would throw on two matches). It now finds the text link of that name, which leaves out the door nav's image link with the same accessible name. `funnel-chrome.spec` is new. It asserts the footer lines and no site links on the two Prismic funnel pages, plus Get Started but no Portfolio or About in their door nav, and it uses /boise as the control that keeps all of them. `schedule.spec` gains a phone check that /schedule offers no "Open menu". Mutations, each run against the tests: forcing `isFunnel` false turned 5 red; `hasMenu = true` turned the schedule check red; emptying every industry page's links turned the /boise control red.

**Browser check.** It ran on the deploy preview at 1280, 900 and 390, the top and the footer of all four pages, and the shots are in the home base at `briefs/2026-12-14-medtech-tim-markup/images/`. The script was proved first on production, which has 9 footer links and 2–3 nav site links per funnel page. On the preview it counted 0 and 0, with no horizontal overflow and no inner scrollbar. Its first footer shots were useless, because the consent bar and Netlify's preview drawer covered the footer. It now answers the bar (Reject) and hides the drawer before shooting.

**Review round 1 (three lenses) was dirty with two test majors.** No test proved that an industry page outside the funnel keeps its links: replacing the industry links with `[]` everywhere stayed green. And nothing guarded the hidden menu button from coming back. Both are closed by the /boise control and the schedule check above. Two minors were folded in. The tagline was a `<p>`, so the global `p` rule drew it at 18/30 against its siblings' 14/25 label type; it is now a `div`. And the footer test counted all links, which pins against a link Tim might add, so it now looks for site links by href. Two comments that the change made false (industry-page.spec, schedule.spec) were rewritten. The accessibility lens was clean. It noted two things that predate this PR: the footer's grey #6D6E71 on the paper texture measures 4.69:1 on average but 4.43:1 on the darkest specks, and the `<footer>` sits inside `<main>`, so it is not announced as contentinfo.

Separately, lighthouse failed once because `/health` answered 404 at 11:51am PT. The preview's function was not up yet; it answered 200 a minute later, and one re-run was requested.

**Review round 2, on the round-1 fix alone, was clean.** It confirmed each new check fails when it should. The /boise nav assertions retry until the door nav renders, the footer's site-link hrefs are the ones the full footer draws, and the schedule menu button is server-rendered, so its absence is not a race. It ran funnel-chrome and schedule (29 passed). Its one nit was folded in: the schedule check now waits for the nav's home link before counting menu buttons. Rounds: 1 dirty (two test majors), 2 clean.

## 2026-12-14 — A paid shop order emails Reddoor (#460, `claude/shop-order-email`)

The shop went live on Stripe this morning and told nobody when it sold something: the webhook wrote one line to the function log. The operator asked for an order notification at about 12:40pm PT and settled its shape in the brief (email, to info@reddoorla.com, through Resend, one per order, a failed send answers 5xx, no key means no email and a working shop). Stripe's own payment emails cover the whole account, invoices included, and show neither what to pack nor where to send it.

The handler now reads a paid order back from Stripe by session id, with the code the thank-you page uses, and sends one email: order number, each line with its quantity and total, the four sums, the shipping address, the buyer's email, the note, and a link to the payment in Stripe's dashboard built from the session's PaymentIntent id (no extra read, so no extra permission on the site's restricted key). `PackingOrder` extends the thank-you page's `PaidOrder` instead of widening it, because that object is sent to the buyer's browser as page data. The send carries `Idempotency-Key: shop-order/<session id>`, so Stripe's retry and the second paid event a delayed method brings are one email. This is the site's first outgoing email; it is one `fetch` to Resend, no SDK. The sender is `Reddoor Shop <shop@reddoorla.com>`: reddoorla.com is verified in Resend, checked with the key before building.

**The defect worth the entry is the fix for round 1, which was mine and wrong.** Round 1's security and correctness lenses both reproduced that any paid Checkout Session on the account, a Payment Link or a subscription, would be emailed as a shop order, and that one in another currency would get a 502 on every delivery for three days. The Stripe account also takes the studio's invoices. I fixed it by checking the event's session for `mode: "payment"` and `ui_mode: "elements"`, which is what `checkoutSessionParams` sends, what the recorded fixture holds, and what every test passed on. Then I read the live account before round 2 had finished: the webhook endpoint is on API version 2018-02-05, and this morning's real order (#XITAU3ZD) reads `ui_mode: "custom"` at that version and `"elements"` at the site's pinned 2026-11-18.endive. Stripe renamed the values in 2026-03-25.dahlia, and an event is written in its endpoint's version, not ours. On the event, every real order would have been acknowledged with a 200 and no email, silently, which is the one outcome the feature exists to prevent. The check now runs on the session as read through the site's own client, which pins the version; the test "emails a real order whose event names the session as the live endpoint's API version does" holds it. What hid it: the fixture's event claims the pinned version, so the tests agreed with the code about a world that is not the live one. The rule it breaks is the home base's first: the check had never passed on a known-good input, and a real order was one read away.

A second instrument of mine lied the same hour. My mutation runner reported all 16 mutants green after round 1's fix. It parsed vitest's summary line, which is coloured when captured. It now judges by exit code and runs a no-change control first; the control caught a third slip later, when a new assertion of mine failed on unmutated code.

Review, all on Opus. Round 1, three lenses, dirty: the non-shop sessions above (major, two lenses), no test pairing a quantity and a total with its line (major), the shared deadline untested (major, low impact), and a multi-line note able to imitate the email's own "Ship to" line in the text part (minor). Round 2, three lenses, one checkout each this time (round 1's shared one let one reviewer's probe file change another's test counts), dirty on one test gap: Subtotal and Total could be swapped and the suite stayed green. Its minors were folded in: the text part now indents what the buyer typed at every character a mail client may break a line at (U+2028, U+2029, NEL, VT, FF), in the address lines as well as the note. Round 3, two lenses on the round-2 fix alone, clean; a 20,000-order fuzz found no flush-left buyer line and no change to an ordinary order's email. 26 mutations each turn a test red, the brief's six among them. 2082 of 2082 unit tests.

Recorded, not fixed. A permanently refused send (a revoked key) answers 5xx on every paid order for Stripe's three days, and Stripe can disable an endpoint that fails that long: the brief chose 5xx, and the failed deliveries are at least visible in Stripe. Resend forgets an idempotency key after 24 hours, so an event delivered again a day later sends a second email. Filed: #461 (with Stripe Tax on, line totals include tax and do not sum to the subtotal; it predates this PR and tax is off) and #462 (untested nits).

Not proven: no real email has been sent. No test may reach Resend, the container cannot browser-test the payment step, and the work reaches production only when `staging` is promoted. The proof is one real purchase after promotion and an email arriving at info@reddoorla.com. Nobody has yet looked at a real webhook delivery either; the fields the handler takes from the event (`id`, `payment_status`, `amount_total`, `currency`) are read as present at 2018-02-05 on the evidence that `ui_mode`, a later field, is.

## 2026-12-14 — The order email's markup test ignores letter case (CodeQL alert 14, `claude/order-email-test-regex`)

CodeQL does not run on a PR into `staging`, so #460 never saw it. On the promotion PR (#466) it raised one alert rated high, "Bad HTML filtering regexp", on `src/lib/server/order-email.test.ts` line 138. It read the assertion's regex as an HTML filter that misses an upper-case `<SCRIPT>`. The line is a test, not a filter: it checks that the email's HTML holds none of the tags a buyer typed, and the escaping in `order-email.ts` was not flagged. The alert was still right about the test: a tag written in capitals would have passed it. The regex now carries the `i` flag. Checked both ways: 13 of 13 green as written, and with the `<` escape removed from `order-email.ts` the same test goes red. Nothing in production code changed.

## 2026-12-14 — The order email's markup test no longer uses a regex (CodeQL alert 14 again, `claude/order-email-test-no-regex`)

The `i` flag (#467, the entry above) did not clear the alert. On the promotion PR's next head CodeQL raised the same rule on the same line with a new message: the regex "does not match script tags where tabs are used between attributes", because it ended in `[ >]`. The rule (`js/bad-tag-filter`) has a list of ways a tag-matching regex can be incomplete, and patching it one message at a time is patching the patch. The assertion never needed a regex: it now lower-cases the HTML and checks that none of the five things the buyer typed (`<img`, `<script`, `<b>`, `<i>`, the hostile link) appears in it. That is stricter for `<img` and `<script`, which no longer need a space or `>` after them. 13 of 13 green; with the `<` escape removed from `order-email.ts` the test goes red. The belief corrected: I read the first message as the whole finding, and the fix as one character.

## 2026-12-16 — The video relay reads an org GitHub App's id and key (`claude/video-dispatch-app`)

The relay at `/.netlify/functions/prismic-video` dispatched `video-encode.yml` with `VIDEO_DISPATCH_TOKEN`, a fine-grained PAT tied to the operator that expires. On 12-15 he picked an org GitHub App instead (reddoorla/reddoor-workspace `decisions/2026-12-15-1945-video-r2-fleet-shared-secrets.md`, pick 2(b)), so the fleet's video sites share one key in a Netlify team shared variable and nothing lapses on a date. The library side is reddoorla/reddoor-maintenance#2395, released in `@reddoorla/maintenance` 0.125.0: given an App id and key, the relay signs a JWT, finds the App's installation on this repo, and mints a one-hour token narrowed to `reddoor-website` and Actions: write, once per webhook.

This site's part is one line in `buildRelayConfig`: it passes `VIDEO_DISPATCH_APP_ID` and `VIDEO_DISPATCH_APP_KEY` from the environment as `app`. The library decides which credential is used: the App when either variable is set, else the PAT. So this deploys safely before the operator sets the variables (the PAT keeps dispatching), and once both are set the PAT is not read and can be revoked. A half-set App is a 500 naming the missing variable even with the PAT present, on purpose: falling back to a PAT that is about to be revoked would hide the mistake until it broke.

The bump goes from `^0.117.0` to `^0.125.0`, so it also carries 0.118 to 0.124. The whole unit suite (2110 tests), `svelte-check` and lint pass on it. Three new relay tests and one extended assertion each went red with the `app` line removed (12 passing became 8).

Not proven here: a real dispatch through the App, which needs the App installed and its key in Netlify. **A belief corrected in review (round 1 of #476):** the plan, and the brief before it, was to prove the App with a signed test POST naming a video already on R2, "whose run must start and then SKIP". That proves nothing. The relay reads the manifest before it mints, and `needsEncode` is false for a video on R2 in its class, so the relay answers `200 {"dispatched":[],"skipped":[…]}` without one call to GitHub, whether the App is installed or not. An honest proof needs a video the relay will dispatch (one not yet on R2): the relay's answer lists it under `dispatched`, and the `video-encode` run it starts shows the App's bot (`<app-slug>[bot]`) as its actor. That alone tells the two paths apart, because with the App variables set the PAT is never read, and a run the PAT started shows the PAT's user instead. Until one such run exists, the PAT stays. Round 1's fix also proposed a negative control (the same publish with a wrong key, expecting a 502); round 2 cut it. Run after the proof, the video is already on R2 and the control skips without calling GitHub. A garbled key gives a different 500 before any video; only a valid key from another App reaches the 502, and only for a video that needs encoding. And it costs two production deploys, during which a real publish fails.

Two cautions for the key, also from review, neither checked from here: Netlify team shared variables reach every site on the team and, unless limited, every deploy context, deploy previews included. So `VIDEO_DISPATCH_APP_KEY` should be marked as containing a secret, scoped to Functions, and limited to production if the shared-variable form offers per-context values (not verified). And Netlify has documented AWS Lambda's 4 KB limit on a function's environment variables; this site's functions already carry many, and an RSA PEM is about 1.7 KB, so if the next deploy fails on the variables' size, that is the cause.

## 2026-12-17 — The MedTech funnel's nav loses its Get Started (#478, `ee6b6a7`); the Brand Friction Survey, and `/friction-score` launches (#480, `claude/friction-survey`)

**#478 first, because it landed without an entry.** Tim's MarkUp pin 7 on the 12-15 board ("remove this button too") sits on `/brand-friction-audit`, and its screenshot frames the top of the page: the nav's "Get Started". "Too" follows his pins 1 and 2, which had already thinned that header. The button came off across the whole MedTech funnel, not only the page the pin was on, by the operator's 12-14 rule for the funnel. Two things moved with it: the door-nav spec now runs on `/boise`, and `/medtech` keeps its hero's own CTA. `/brand-friction-audit` now has two buttons, both in the body. Pin 6 (the CTA heading's new words) is Prismic content, staged in a release that publishing makes live; it is not code.

**Then the survey.** `/friction-score` is Tim's lead-gen landing page (frame `5575:215`), built in #443 onward and kept staging-only behind a 404 gate with `noindex`, waiting for the questionnaire every CTA on it points at. #480 builds that questionnaire, Tim's "Brand Friction Survey", as a pop-up over the page (Tim, Figma 12-14: "This will be a pop-up. Most likely people will be filling it out on their phone"), with Nicole's column of frames (marked ready 12-14) for the look and Tim's Google Doc for every word. It deletes the gate and the `noindex`, and adds the page to the sitemap.

The scoring is one formula at every level: (sum − n) / 4n × 100, rounded, over the 18 answers for the overall score and over each category's three for the breakdown. Every 1 scores 0 and every 5 scores 100. The smoke run answers 1 fifteen times and 5 three times: (15 + 15 − 18) / 72 = 16.7, so the certificate reads 17. The Biggest Barrier is the lowest category, ties going to the earlier one in the doc's order; in that run five categories tie at 0 and Message Clarity wins.

Things worth knowing that the code does not say:

- **Central ingest files an unknown `formType` as `contact`.** A new `brand-friction-survey` type would have reached Reddoor as a generic contact form, so the survey rides ingest as `inquiry`, and the CRM tag (`brand friction survey`) and note say what it was.
- **The doc's fourth column ("A low answer tells you") is for Reddoor only** (Tim, in a doc comment: "This is info for us, not them"). The lines live in `$lib/server/friction-survey-notes.ts`, which SvelteKit refuses to bundle for the browser, so they cannot leak by import. The endpoint writes each low answer's line into the CRM note, and a smoke assertion reads the finished page's HTML for every one of them. Leaking them turned it red.
- **Round 1's fix caused round 2's major.** To keep the gate's email promise, round 1 wrote `funnel = "friction-score"` on the CRM contact. But `funnel` holds an industry uid that the chase emails link people back to, and `/inquiry` falls back to `/medtech` on an unknown one, so a survey taker's follow-up would have sent them to the wrong page. Round 2 caught it; the fix was a cut, not a patch: only `lead_source` is written now. The email itself is a GHL workflow on the tag, which the operator sets up (his answer to fork 1).
- **The smoke tier's dev server counts as staging**, so with the gate put back the page still rendered there and the smoke run stayed green. The gate's removal is pinned by the unit test on the page's `load` instead, which goes red on the 404.
- **A sticky close button measures its `top` from inside the card's padding**, not from the card's edge: `top: -40px` on a desktop and `-48px` on a phone put the × in the card's corner while it stays put as the screens scroll.
- **`overflow-x: clip`, not `hidden`, on the dialog** stopped a 4px sideways drift on phones (`hidden` would make the box a scroll container).
- **`trapFocus` focuses the first focusable on the next animation frame**, which overrode the survey's `heading.focus()` on each new screen. The heading kept focus only once every screen's heading carried `data-autofocus`, which trapFocus prefers.
- **Closing during the Turnstile wait posted the lead tokenless** (round 1's major): the visitor shut the pop-up while the submit waited up to 15s for a token, the wait gave up, and the post went out with no token, which ingest files as spam. `token-wait.ts` now aborts on close; removing that guard turns its test red.

The operator answered the five forks on 12-17 (the workspace's `decisions/2026-12-17-0035-rd-friction-survey-forks.md`): the GHL workflow keeps the gate's email promise; company and role are required and stage optional; the certificate prints first name and company with no logo; the intro button reads "Get Started" (Nicole's frame, over the doc's "Start"); and `/friction-score` joins `FUNNEL_PATHS`, so the Meta pixel's consent bar, PageView and Lead run there. It keeps the site footer anyway, through a `siteFooter: true` the layout honours, because `FUNNEL_PATHS` would otherwise swap in the funnel's three-line footer.

Mutations, each run against the tests and recorded in the PR: flipping the scale (9 red), dropping the tie rule (1), removing the honeypot (2), putting the gate back (the unit test red on the 404), leaking the low-answer lines (smoke red), removing the close-abort guard in `token-wait.ts` (1), and removing the `siteFooter` check in the layout (the smoke footer test red).

Review ran four rounds on Opus. Round 1 (three lenses) found the tokenless post on close; round 2 (three lenses) found the `funnel` write that round 1's fix had added, and it was cut; round 3, scoped to that cut, was clean but for a comment; round 4, scoped to the operator's answers, was clean. Joining `FUNNEL_PATHS` widened round 4 into everything that keys on it. The consent bar (z 25) sits under the survey's backdrop (z 60) and card (z 61), so it never covers Next or the submit; on a phone the full-screen card hides it. The server Lead now fires from the survey, deduplicated by the browser's event id, and four endpoint tests prove it; taking `/friction-score` back out of `FUNNEL_PATHS` turns the first red. One minor was filed: consent given mid-survey (close, Accept, reopen) sends no Lead, because the Lead decision is made once (#484). Issues #481 to #483 were filed in earlier rounds.

Not covered in a browser: the Turnstile path itself. The smoke server has no `PUBLIC_TURNSTILE_SITE_KEY`, so the wait is covered by `token-wait.test.ts`; on the deploy preview, headless, the widget gave no token in its 15s and the submit went out tokenless as designed.

## 2026-12-22 — A before/after comparison slice (#488, `claude/before-after-slider`)

Tim asked in Figma on 12-21 (RD-Portfolio, ROALSON frame `1248:70`): "is it a big lift to do a slider here for the before / after?". `before_after` is that slider. It shows two images split by a red divider and is added to the `project`, `page`, `industry` and `showcase` slice zones.

**The iMac is part of the images, not a component.** Tim's two sources are 4000×3000 mockups, and each already holds the iMac, the keyboard and its side's background. The slice draws them as he did, a cover crop in a 1018×876 box. A device frame in code would have been a second copy of a photo he already composed.

**Phones were the hard part, not the drag.** Three things went wrong on touch, in order, and each was found only by a real touch through CDP. A synthetic `PointerEvent` cannot hold capture.

- Round 1 found that a vertical scroll that started on the image moved the divider and took focus. Its fix put the press on hold until 6px of travel settles the direction.
- Round 2 found that the 6px was less than Chrome's own pan slop. A touch that went 8px right and 3px down, then up, started a drag, and then the browser cancelled it for a scroll. The divider stayed at 52 and the handle stayed focused.
- The fix in round 2 has two parts. A cancelled drag puts the divider back where it started. Focus moves on release, never on press.

**`focusVisible: false` was a trap (round 3).** Round 2 added it to hide the ring after a mouse drag. In Chrome, an element focused that way never shows the ring again for arrow keys either, so click-then-fine-tune ran without a ring. It was cut. A ring after a pointer drag costs less than none at all for a keyboard user.

**The handle clamp was cut too.** Round 1 clamped the handle inside the box so it wasn't half clipped at 0 and 100. Round 2 found the cost: the clamped handle stood up to 38px off its line, and a tap on it jumped the divider to 8. The handle is half clipped at the ends again.

**Two smaller things.** The padding is `pt-12`/`pb-12`, with an industry band-rhythm rule of 48px. As with every slice in that band, the padding toggles do nothing on an industry document. And `lostpointercapture` was removed: it bubbled up from the image layer when capture moved to the box, which ended a touch drag at 40.

Mutations are in the PR, and each one turns exactly the test it names red. Review ran three rounds on Opus:

- Round 1 (three lenses) was dirty: a type error that turned CI red, plus the touch scroll.
- Round 2 (three lenses) was dirty: the 8px scroll, a lost mouse release that left the drag stuck, and two regressions from round 1 (the clamp and inline padding).
- Round 3, scoped to the round-2 fix, found minors only, all folded in as cuts.

Filed: #489 and #490.

**Not done here: the Roalson content.** `reddoor-la` has no Roalson Interests document (53 `project` documents, none of them Roalson), which is why its page 404s. The slice model also reaches Prismic only at the staging→main promotion. How to stage it is with the operator: the workspace's `decisions/2026-12-22-0404-p-before-after-roalson-content.md`. The white AFTER label on Tim's taupe has a contrast of 2.26:1. That is with him as a design call, and an editor can set a darker colour per slice.

Usage: not readable (get_session returned no usage figures).

## 2026-12-22 — A light caption option on `screen_width_image` (#493, `claude/caption-colour-screen-width-image`)

The slice drew its caption only in black. Tim's Roalson frame sets "New Branding / Current and Custom" on a dark photo of business cards (RD-Portfolio `1257:160`), where black measures about 2:1, so that caption was left empty. `caption_color` is a dark or light choice, with dark for an empty value, so the three captions already published (Revogen's two, Roalson's one) draw as they did.

**A two-way select, not `before_after`'s free colour field.** The rest of that slice's pattern is kept: a `*_color` name, empty means the default, the colour set inline. A free colour would let an editor pick one that nobody has measured against the photo.

**The light colour does not finish the Roalson caption, and that was not expected.** At 1280 and 900 white sits on the concrete, at a median of 10.30:1 and 9.83:1. At 390 the photo is 219px tall but the caption keeps its 16px size and 40px offset, so the second line crosses the white part of a business card, at 1.00:1. No colour fixes a placement problem. No live page shows it, because that caption is empty. It is #494, and it needs a design choice before that caption is filled.

**The first unchanged-page check was wrong, not the page.** Shots of Revogen's pinned slices on staging and on the preview differed by millions of channel values. One staging shot was blank: it was taken before its image had painted. With each slice cloned alone onto the page, its image decoded, and staging also compared with itself as a control, the difference is 0 pixels at 1280, 900 and 390.

**The review's one useful catch was in the test.** It read the first `color:` in the HTML, so it stayed green with the colour on an empty sibling, or as a `background-color`. It now reads the colour of an element still open where the caption text starts, and it accepts `#fff` as well as `#FFFFFF`. A `text-black` utility on the caption's inner paragraph would still get past it, because the unit harness runs no CSS.

Review ran one round on Opus, three lenses: two clean, and one with minors only, folded in. The brief's mutations and the two from the review each turn a test red; the table is in the PR.

**Not done here.** The field reaches Prismic only when `staging` is promoted to `main`. The brief expected the caption to go into the open Roalson release, but the full Roalson page was published from it at 10:19am PT, still tagged `hide`, so the caption now needs a new edit. Figma's red label and 26px serif line are a separate question for Tim.

Usage: $5.48, 1700/35880 tokens, 7363266/537358 cache, rate limit allowed (read before landing).

## 2026-12-22 — The before/after divider glides to a click (#495, `claude/before-after-glide`)

The operator asked for the slider to "lerp to the click instead of snap". A click or tap now eases there; dragging, the keys, a cancelled touch and reduced motion are as they were in #488.

**The first version broke dragging, and its own check passed it.** It blended from where the glide began to the live pointer over 320ms with a cubic ease-out. The brief's trap (press far away, then move) worked, and so did every test. But the blend also damped a drag that had no distance to close: on the deploy preview, a drag from the middle of the handle trailed the pointer by up to 2.51 points, where the old code trailed by 0. The check allowed 3 points and called that a pass. It showed only on reading the number.

**What replaced it: only the gap eases.** The drawn divider is `position + gap`. `position` is the target at once, for the pointer and for `aria-valuenow`; `gap` decays with a 60ms time constant and is zeroed under 0.05 points. A drag away from the divider moves it 1:1, and a drag toward it uses the gap up, then locks on. So the gap can shrink but never grow, the divider cannot leave 0 to 100, and a drag starts with only the distance between the press and the middle of the handle. A plain chasing lerp was not tried: it trails a moving pointer for as long as it moves.

**Measured on the preview** at 1280, 900 and 390: a 30-point click shows 14 or 15 positions in between, is within 1 point after about 220ms and still after about 400ms; pressing 60 points away and dragging steps at most 12.7 points in a frame, against 60 before; a plain drag stays at 0 when pressed on the middle of the handle, and pressed 1.5 points off it peaks at 0.9 while that offset eases out (staging: 0, because it jumps the offset at once). The same script on staging before the change fails the click, tap and press-then-drag checks and passes the rest. Evidence: https://github.com/reddoorla/reddoor-workspace/tree/main/briefs/2026-12-22-before-after-glide

**This suite runs under reduced motion by default, so a motion test proves nothing until it opts out.** Review round 1 found the assertion added to the cancelled-touch test was always true for that reason. The glide tests sit in the nightly tier on Playwright's paused clock, so they step frames instead of racing them. Three other weak assertions were found by mutations that survived: a click at 80% lands at 79.98, so "less than 80" passed with the glide removed.

**Known and left:** pressing an arrow key while a mouse button is held mid-glide makes the next mouse move jump. It did before too, by one key step; now it can be the rest of the glide.

Usage: $6.06, 1149/56912 tokens, 6112142/589262 cache, rate limit allowed (read before review round 2 and landing).

## 2026-12-22 — A per-photo phone crop on `screen_width_image` (#496, `claude/screen-width-phone-crop`)

On phones the photo shrinks and its caption did not. At 390 the Roalson "New Branding" photo was 219px tall and the caption's second line crossed a white business card at 1.00:1 (#494). Asked where the caption should go, the operator answered "can we go a little smaller and change the crop?", and then picked a crop per photo. `phone_crop` is original, 4/3, square or 4/5, with original for an empty value. The caption is now 14px on a 20px line, 20px from the top, on every captioned photo at 767px and below.

With 4/3 at 390, no pixel behind either Roalson caption is below 4.5:1. The lowest is 5.70:1 on "New Branding" and 20.71:1 on "Old Branding". The crop keeps the left edge because the caption sits there: a centred square was worse on both "Old Branding" photos.

**The pin was the hard part.** Revogen's "Old Branding" photo is pinned and the next photo slides over it. Its spacer, sticky offset and pull-up were all inline `100vw * ratio`, one number for every width, and an inline style cannot hold a media query. They now read `--pin`, which a class switches between a wide and a phone value.

**The case that decided the design is a crop on the pinned photo alone.** Revogen's pinned photo at 4/5 is 487.5px tall at 390, and the uncropped photo after it is 419.3px, too short to cover it. Turning the pin off for that pair would have cost the desktop effect, so phones have their own answer: a pin height of 0, which scrolls normally there. The alternative, a pinned pair that ignores the crop, was not smaller, because the second photo would have to look backwards to know it is in a pair. It would also ignore an editor's choice without saying so.

**`sizes` follows the crop.** A 4/3 crop of a 16:9 photo is drawn 134vw wide, so a 3x phone now loads the 1920 file rather than stretching the 1280 one.

Existing pages, staging against the preview, each slice alone: 0 pixels differ at 1280 and 900 on all nine slices. At 390 only the three captions' areas differ. Staging against itself gives 0. The pinned pair holds for its own height at 1280, 900 and 390 with no crop, with 4/3, and with square on both photos.

Two notes for whoever measures this next. Published Revogen pages are prerendered, so an edited field value needs a build or a dev server, not `vite preview`. And Chrome refuses port 4045 (`ERR_UNSAFE_PORT`), which looks like a dead server.

Review ran one round on Opus, three lenses: one clean, two with minors only. The wording ones are folded in. The editor's note about pinning had been put in the crop's placeholder, which Prismic is understood to show only while the field is empty, so it would have been hidden whenever it applied. It is on the `pinned` field now. The unit tests read the values the slice emits, not whether the CSS uses them. That gap is #497.

**Not done here.** The field reaches Prismic only when `staging` is promoted to `main`; one promotion covers #493 and this. The Roalson crops and caption are set after that.

Usage: $5.30, 623/48143 tokens, 6095493/520973 cache, rate limit allowed (read before landing).

## 2026-12-22 — Related projects are picked by industry, then showcase (#498, `claude/related-by-content`)

The operator asked for the two Related Projects to be "more content oriented rather than medium oriented". On the live site GPJ & Reddoor was one of the two on 41 of the 44 public pages, and only 14 different projects were ever shown. The old score added up shared media, weighted by rarity, so a project that ticks many boxes scored high everywhere, and ties went to the newest.

**The brief's model would have published pages.** It asked for a link from `project` to the `industry` type. Those documents are not industries: the three published ones are `/medtech`, `/boise` and `/brand-friction-audit`. Every `industry` document gets a route, a sitemap entry and a share card, so a "Real Estate" one would have been live at `/real-estate`. The operator chose a dropdown on the project instead, and allowed a second one for the projects that span two.

**The order is compared, not summed.** Override, then an industry in common, then a showcase in common, then media and tags, then a hash of the two uids. Each step is read only when the one before it ties, so there are no weights to tune and no pile of shared media can beat an industry. Media are compared as shared over total, so ticking every box no longer helps.

With the confirmed industries, 38 different projects are shown and 78 of 88 cards share an industry with their page (5 before). The most repeated is Texas Organ Sharing Alliance, on 9 pages, because it is one of two projects with a second industry.

**The fields ship empty.** Between the promotion and the release that fills them, showcases and media decide alone. That is already better than before (32 projects shown), but LA County's CEO is on 14 pages.

**Staging and production now agree.** The scoring drops `hide`-tagged projects and showcases itself, even as an override, so staging shows what production will. Two showcases that look like industry groups, `cre-branding-design` and `medical-companies`, are hidden, so they count for nothing.

**Tests that passed by luck.** With a hash deciding ties, a test can be green because one uid happened to land first. "Does not repeat an override" survived its own mutation for that reason. The review found seven more survivors, among them a sort by date, because no fixture had a date, and an exclusion by object identity, because the tests passed the page object that was also in the list; the route never does. The scoring tests now run for five page uids, on a cloned page, with dated fixtures, and all 22 mutations turn one red.

The deploy preview's picks matched the function's on all 44 pages, and the cards are the same size at 1280, 900 and 390. Review ran one round on Opus, three lenses, minors only, folded in. Clipped text on narrow cards predates this: #500.

Usage: $6.35, 1702/58933 tokens, 7921434/587353 cache, rate limit allowed (read before landing).

## 2026-12-24 — Checkout no longer cites policies that do not exist (#503, `claude/r10-checkout-sentence`)

Checkout told the buyer "By placing your order, you agree to Reddoor Creative's privacy notice and conditions of use." Neither exists: `/privacy`, `/privacy-policy` and `/terms` answered 404 again today. The operator's call was to remove the sentence now. The two pages are queued, and their wording is Reddoor's own, with Erik and Tim.

**It was in two places, not one.** The audit named both files, but they are easy to take for one step. With Stripe connected, the review is a step of the payment page, and that copy is the one a buyer saw. `/shop/checkout/review` is the page the shop draws without a processor. Fixing only the page whose address says "review" would have changed nothing live.

The test renders both steps with Place Order on them and fails if either cites a policy. When the pages exist and the sentence comes back with links, that test is the one to change.

The live step was checked by render only. Opening it on a deployed copy starts a real Stripe checkout session, because previews carry the live keys (F08-26). The screenshots are of the keyless review page, from a local server.

Usage: not readable (the session's first turn was still running).

## 2026-12-24 — A booked call reaches Reddoor's store (`claude/r12-bookings-stored`)

No booking ever had a row in Reddoor's submissions store: 162 rows, 0 bookings, read today. `/api/book` sent `formType: "booking"`, and central ingest accepts five types, none of them that one. The refusal was one `console.error` after the visitor had been told they were booked. The CRM always had the appointment; only our copy and its notification were missing.

**The type was one of two reasons.** The page also sent no Turnstile token, and reddoor's site row requires one: ingest files a tokenless row as spam and emails nobody. Fixing the type alone would have put every booking in the spam bucket. The booking form now renders the widget and sends its token.

**It rides as `inquiry`, marked `kind: "booking"`,** the way the friction survey already does. A `booking` type in maintenance would be cleaner, and would need a release there and a bump here.

**The row has no top-level email, on purpose.** Ingest answers an inquiry that has one with "Thanks for your inquiry… someone will be in touch with the details you asked about", to a person whose call the CRM has just confirmed. The address is in `booker`. The cost: replying to the notification does not reply to the visitor.

**An address can look like spam.** Ingest scores the message and every top-level string in `extra` as something the visitor typed. The first version put the booker's address in both, and review ran the real classifier on it: `info@brndstrtgy-group.com` scored 55, and 50 buckets. The address and the two CRM ids are nested, where the scorer does not look.

**The token wait made backing out book the call.** Before, Confirm sent at once. With a wait in front, a visitor who pressed "Pick another", chose a different time or left the page during it was still booked for the first one, because the form treated an abandoned wait like a missing token. Two of three reviewers found it; no test had. The page now checks that the time is still the chosen one before it sends, and books what was validated, not what the fields say later.

A widget that cannot mint a token never stops a booking: after 8 seconds, at once if Cloudflare's script fails, or after 60 if Cloudflare asks for a click and none comes, it goes up without one. That row is spam-bucketed and silent; telling Reddoor about it is the next PR's job.

The payload was run through maintenance's own `normalizeSubmission`, `classifySpam` and email builders: the old type is refused, the new one is accepted, with score 0 for that sample, a notification to info@reddoorla.com, and no email to the visitor. No real booking was made. The smoke suite has no sitekey, so `/dev/schedule-turnstile` is the page that has one.

Usage: not readable (the session's first turn was still running).

## 2026-12-24 — A lead that fails somewhere is kept, and Reddoor is told (`claude/r12-failed-leads`)

After a form was accepted, every later failure was one log line that nobody reads. The site now emails info@reddoorla.com, with everything the visitor sent, when the store does not confirm a lead, when the CRM does not take an inquiry or a survey (or saves the contact without its note, tag or pipeline card), when the CRM fails a booking, and when a booking goes up without a Turnstile token. The email is the copy of last resort: it exists even when the lead was stored nowhere.

**The contact form no longer thanks a visitor for a message nobody will see.** A tokenless message is stored as spam and emails nobody, and the visitor was told "your message is on its way". Two comments in the code said the opposite, "fail-open, never a dropped lead", which stopped being true when the site row began requiring the token. The form now waits for the token on submit. If Cloudflare is asking for a click, it says so and sends nothing. If the check cannot run, the message still goes to the store, and the visitor is asked to email instead, with their text still in the form.

**No alert for a tokenless contact message.** The audit read all 13 since 10-25 and every one was a solicitation. Alerting on them would teach people to ignore the alert.

**The fleet's probe is why the wait has an exception.** maintenance's form check submits `/contact` from a headless browser that never gets a token, and waits for the thank-you. Without the `testMode` exception, in the page and in the action, it would have reported the form broken.

**What this does not cover.** The two real inquiries of 2026-11-10 were stored, and the store's own notification failed. The site cannot see that: ingest answers before it sends. They are `sub_77efae3e-e14c-40ba-aa36-3c91891b7f77` and `sub_b9de9ea4-9a5f-4040-9036-a263cde007d7`. Closing that gap is maintenance's job. An inquiry or survey sent without a token is also still only a spam row plus its CRM contact.

**Review found four majors, and two were the same kind of bug this change exists to fix.** A booking the CRM refused was kept nowhere and alerted nobody, because the store is only written after the appointment. The alert dropped the company a visitor typed on `/contact`. A Cloudflare challenge that failed left the form refusing every later send, with no email address offered. And the survey's older tests had started calling the real api.resend.com, with a fake key, because the test helper defaulted to the global `fetch`.

**"That time was just taken" was the answer to every 4xx.** Round 2 found it: a refused CRM token or a rate limit told each visitor to choose another time, for every time they chose. Only a 400, 409 or 422 means taken now (the live double-booking answered 400); anything else says the booking could not be confirmed, and alerts.

The alert stops at 20 an hour per warm instance, because a bot can set some of these off and Resend's quota is shared with the shop's order email. `/health` now says whether the CRM, Stripe, Stripe webhook and email keys are set, as booleans.

Checked in a browser at 1280, 900 and 390 against a local stand-in for the store, with Cloudflare's real widget and its published test key: sent with a token, blocked, and asked for a click.

Usage: not readable (the session's first turn was still running).

## 2026-12-24 — A lead carries where the visitor came from (`claude/r12-lead-source`)

None of Reddoor's 162 stored leads had a source. The `utm` column was empty on every row, because no form ever sent it. Two forms sent `location.href` and `document.referrer`, but those describe the page the form was sent from: a visitor who lands on an ad's URL and clicks on to `/contact` has lost both.

**The first page is now remembered in sessionStorage and sent with all four forms.** The root layout keeps the landing page, the referring site and the campaign fields (`utm_*`, `gclid`, `gbraid`, `wbraid`, `fbclid`). The campaign fields go in the `utm` column as a query string, which is how maintenance's webhook reads it. The other two go in `extra.source`. A later arrival with a campaign replaces a first one that had none.

**The rest of the query never goes in.** The CRM's own links put a lead's email, name and phone in it, so the campaign fields are an allowlist and a value with an "@" is dropped. The referring site is kept as its origin alone. The paths of `/audit`, `/reschedule`, `/cancel` and `/calendar` are cut to the first segment, because what follows is a secret or a booking's id.

**`extra.source` is nested on purpose.** Ingest scores every top-level string in `extra` as something the visitor typed.

**Long ad URLs were the hole.** Review found that a campaign over 500 characters was dropped whole, which is what a Meta ad with descriptive names produces. It is now cut by whole fields at 1,000 typed characters, click ids first. The same URLs did worse before this change: `/api/inquiry` and `/api/book` refused any page URL over 500 characters with "One of the fields is too long", so the visitor could not send at all. They now cut it at 2,000, and the inquiry cuts its referrer too. Our code for Meta's server copy reads the uncut URL, because it takes the click id from it and half an id is a wrong one.

Nothing written to the CRM changes, except that a visitor on such a URL now gets there. Leads already stored stay without a source; it was never recorded.

Usage: not readable (the session's first turn was still running).

## 2026-12-24 — Staging and previews say noindex; every page names one address (`claude/r12-staging-noindex`)

`staging.reddoorla.com` answered 200 with no `noindex` and production's own `robots.txt`, and no page on either site had a canonical. The same pages also answer at `reddoorla.netlify.app`, `reddoor-staging.netlify.app` and under `/preview`.

**The build decides, not the request.** Most pages are prerendered and never learn their host. `noindexBuild` reads Netlify's build variables: any context but production, or staging's own main address. The context alone is not enough, because staging is its own Netlify site whose production context is the `staging` branch.

**In doubt it says index.** A preview in Google is untidy. Production dropping out of Google because a variable went missing is not a risk worth taking, so a missing `CONTEXT` or `URL` leaves the page indexable, and that is tested.

**Checked with two real builds of the same commit**, one with production's variables and one with staging's. Production: 59 of 63 prerendered pages indexable with a canonical; the other 4 already asked not to be indexed. Staging: 63 of 63 noindex.

The canonical is production's address for the path, without the query or `/preview`. Pages that ask to stay out of search, and errors, name none.

**Review changed three things.** Nothing tested that the build's answer reached the page: deleting the line in `vite.config.js` left every test green. The two tags are now `SearchTags.svelte`, tested from Netlify's variables to the rendered tag. The host check named production's hosts, so a new production domain would have said noindex; it now names staging's. And `/home` named itself, though it is the home page.

**The one risk left:** a deploy preview published as production in Netlify carries its noindex with it. Merge instead.

Not touched: `/showcase` is indexable by its own tags and kept out only by `robots.txt`.

Usage: not readable (the session's first turn was still running).

## 2026-12-24 — Rescheduling blames the time only when the time is the problem (`claude/reschedule-crm-refusals`)

`/api/appointment/[eventId]/reschedule` called every 4xx from the CRM "just taken". When the CRM let the site read the booking but refused the move (a rate limit, a token without write access), the visitor was sent round every slot, and each one failed the same way. #505 fixed this for new bookings and left this route.

**Both routes now ask one function, `slotTaken`:** 400, 409 and 422 mean the slot is gone, and anything else answers 502 with "try again or email". Each route had its own check, which is how this one was missed.

**The 400 is measured on a create, not on a move.** `PUT` with a taken time has never been tried against the live CRM (docs/inquiry-funnel.md), so it is assumed to refuse as `POST` does.

**No email goes to Reddoor**, unlike a failed booking: the call is still in the CRM, usually at its old time. After a timeout it may have moved.

The route had no tests of its own; the smoke spec stubs it wholesale. Checked in a browser at 1280, 900 and 390, on a production build with a stand-in for the CRM. The stand-in first read every `PUT` as a `GET`, because SvelteKit hands `fetch` a `Request`, and so showed a success that never happened.

Usage: see ledger, session_013FT5PFASzLWbUZvrQNjpcn

## 2026-12-26 — Eighteen issues: private links and GA4, the report's untested half, the layout's motion (#511 to #516)

**Private addresses could reach Google Analytics.** The booking pages, calendar downloads and audit links are credentials: whoever has the address can use it. The app shell kept GA4 off audit reports and the shop's thank-you page only (#246), and only at first load: a client-side navigation carried a running GA4 onto any of them (#247). Crossing between the two kinds of page is now a full page load, both ways. The shop's thank-you page is skipped only when it carries a `session_id`; without one it is a design preview. Whether anything was recorded before today is not known: it needs someone with GA4 access.

**The unit suite could not render a component that nests another**, so most of the audit report had never been tested and comments said it could not be. `vitest.config.js` loads the Svelte plugin alone and it can. The first link test found a live fault: a report with nothing to fix offered "jump to what to fix", a link to a section that page does not have.

**The layout ignored reduced motion, and undid early scrolls.** Its transitions are Svelte's, which run as JS animations no CSS can reach. The return to the top also ran on the first load, 600ms in, so a visitor who had scrolled or followed an in-page link was thrown back; and once more at hydration, which review caught. That was the flake in `offer-hero.spec.ts` (#296): 50 of 50 now.

**Removing the fade crashed another page.** With no fade, `/twenty-for-twenty` mounts while the old scroll position is still in force. Its setup effect read and wrote the same state, and re-ran until Svelte replaced the page with "Error 500". Review found that the page landed mid-deck; the crash showed only in the screenshots, because the new test checked the address and the scroll position, and an error page has both right. It depends on the card: 4,000px down did not crash and 2,500px did. Afterwards all 63 prerendered pages were opened the same way with no error.

**The built-site server would have broken every nightly run.** `playwright.config.ts` starts it whenever `CI` is set, and `nightly.yml` never built the site. It does now.

**A green dev server hid a broken build.** Passing `url.search` to the header function in `hooks.server.ts` passed types, lint, unit tests and every browser spec, and failed `pnpm build`: SvelteKit throws when a prerendered page reads the query. The hook now skips it while building.

**What the tests turned out not to test**

- The edit-mode key test passed with the page's own cleanup deleted, because the dev server's redirect drops the key first. Netlify's puts it back.
- axe does not report the giant "404" when it is text: another element lies over it, so it answers "incomplete". #248 wanted the unit test deleted on the strength of that scan. It stays.
- The floating button's browser test passed twice with the button left showing beside the closing band. It read the page before the layout's scroll reset and before the observer had run.
- A dev server left running from one worktree answered for another: the suite reuses whatever holds the port. Six false failures. The built server never reuses; the dev server and the edit stub still do.

**Abandoned: checking environment names with regular expressions (#265).** The patterns alarmed on the word "env" in a string and missed a spread, a cast and a destructure with a comment in it. The gate now walks Svelte's own parse tree, and refuses any use whose name it cannot read. That also showed the shop's Stripe names had never been checked, because the shop passes the whole namespace to two functions.

**Left as it is:** after a booking the site now waits at most 1.5 seconds on the CRM for the call's length (#287). The other booking steps keep 6 seconds each, so a CRM slow at every step can still pass Netlify's limit.

Usage: see ledger, session_013FT5PEN8gHuey82fd5PdkM

## 2026-12-28 — The Meta tracker: an answer that can be taken back, and a notice that names everything (#517)

**A cookie answer was for good.** Someone who accepted on a MedTech page had no way to change their mind (#333). The footer of those pages now has "Cookie settings". Forgetting the answer was the small part. A tracker already running has to be told to stop, Meta's two cookies have to go, and an application opened before the change of mind must not send its Lead. Review found three ways something still went to Meta afterwards: an application already on its way, a tracker script still loading, and a second open tab.

**A follow-up link carried the recipient's details into the page view.** Those links open with a name, email and phone in the address, the tracker reports the whole address, and the page view was recorded before the page removed them. This is older than the change and was found in its review. Whether Meta's script ever sent one was not measured. The page view now waits for a clean address.

**A forwarded link sent the wrong person's details (#356).** Whoever opened it was reported to Meta with the first recipient's email and phone. Each detail the link filled in and the visitor left alone is now left out of Meta's copy. The CRM still gets everything.

**Both notices were short of the truth (#361).** They named the hashed contact details and left out the IP address, browser and cookie details. The operator chose the wording for the application form on 12-26 and for the friction survey on 12-28. The survey's names no phone, because it asks for none.

**A mutation that passed.** Of the first 13, one stayed green: a page view still waiting to be posted when the answer is taken back. It has a test now.

**Not fixed, noted in the code:** when the Back button restores a whole page, Meta's script sends its own page view, on pages outside the funnel too, for a visitor whose consent stands. That was read in the script, not measured.

The five last pull requests of the package waited two days, reviewed and green. Auto mode refused the landing command until the operator approved it in the session that ran it.

Usage: see ledger, session_013FT5PEN8gHuey82fd5PdkM and session_013FT5PGT5PugfbkZzupxtPH

## 2026-12-28 — Twenty-odd issues: Lead counting, the report's own words, an empty shop (#521 to #524)

**Our fixes to the report made as many mistakes as they removed (#523).** The report holds back topics we have not checked, by matching words. Review round 1 found a hole: a bolded figure ("a **4.8** rating") passed the match and printed without its stars. The same round widened several patterns, and round 2 found all five of its defects in that widening. "Places workers at a competitive rate" and "a Class A rating" were held back as ratings, and the page would have told the prospect so. Cutting them back was wrong in the other direction, and round 3 found that too, so two of the mechanisms were removed and round 4 was clean. What they would have caught is in #525. A pattern that must catch a wording needs a row beside it for the nearest innocent sentence.

**The visibility check that failed used to vanish (#341).** A section whose check ran and failed now says so on the web page. The printed report still omits it and says why under "How we measured this".

**One Lead per application, and every applicant counted (#521).** A limit meant for abuse had dropped the fourth applicant from one address without a word. Review caught that one in this PR's own first version, along with an Italian landline that lost its zero.

**The slice simulator went to every visitor (#327, #524).** A barrel import kept it in the shared script. Marking the package's components free of side effects moved it to its own page. The build shows it; no test does.

**The home clip does not slow the page (#297).** Once it was self-hosted, the clip was expected to compete with the page's largest paint. Measured on the deploy preview, alternating the clip with the clip held back: median 840ms against 848ms on a throttled phone (4 pairs), 276ms against 296ms on a desktop (5 pairs). Two of the held runs were outliers, at 2.6s and 30.9s. The largest paint is the opening headline, and the clip is asked for seconds later. No delay was added. The missing pause control is still Tim's.

**An industry page's menu had gone.** #439 asked for a short-window test on `/medtech`, which has had no menu since 12-14. The test uses `/boise`.

**Beliefs corrected.** The scrollbar thumb was thought to be clipped by the inquiry card's corners: in Chromium on Linux it is whole at both ends. macOS and Windows were not checked.

Usage: see ledger, session_013FT5PCuARhnh4y2JA4dLyz

## 2026-12-29 — Thirty-two issues: the shop's edges, the certificate's line breaks, and leads that ingest refused (#528 to #535)

**A forged post could write in the CRM (#483).** Central ingest files a submission it does not trust as spam and still answers "ok", because a bot must not learn it was caught. This site took "ok" for "real", so the CRM record was overwritten and the Lead sent all the same. Ingest now says what it decided, and both routes act only on a submission it passed. The rest are still stored. Each held-back one emails Reddoor, and that was the review's catch: the first version said nothing about a real applicant with a verified token whose answer held an Instagram or Google Drive link, which the spam filter scores as spam. They would have been stored, chased for "not finishing", and never seen.

**SvelteKit 3 runs every navigation hook for a shallow step.** Moving the checkout's review step off the deprecated `pushState` (#434) made the page scroll to its top and the page-change work run for a step that changes no page. Skipping shallow navigations fixed that and broke another: going Back to the review from a different page also reports `shallow: true`, although the whole page is new, so it opened halfway down. The rule is: skip a shallow navigation unless it is a Back or Forward. A Back between two shallow steps therefore still counts as a page change.

**The arrow, not the text, pushed the card's last line off (#500).** The issue blamed the text. The arrow took its width from the row's height, so the row was measured at one width and drawn at a narrower one, and the text wrapped once more after the card had settled its size. With an arrow of its own size the last line sits 28px inside the card at 1280, 900 and 390, where it had run 2px past it at the two narrow ones.

**The certificate now breaks lines where the browser does, nearly (#463).** The canvas knew only spaces. Copying the rules one character at a time went wrong twice in review; sorting characters by their Unicode line-break class held. Lines were compared with what Chromium draws for about 80 names, titles and companies at every width, and then break by break for 1,024 pairs of characters: 18 still differ, all at a soft hyphen or `?-`. Chromium does break before small kana and the long mark here, which the plain Unicode table forbids: CSS's normal line-break mode allows it. A wide space at the end of a nearly full line, and Thai, are still wrong and are in #525.

**A test that never ran far enough to fail.** Scoping the shop nav test to the new `<nav>` (#418) used a locator that was already the link it then looked inside, and the PR was red on two heads before anyone read why. "A finished survey fires one Lead" failed its first try in 31 of 44 CI runs that day, on staging and twelve other branches, for a related reason: the heading it waited for also matched the form's own "Your Brand Friction Scorecard is ready.", which is up before the survey is sent. The first fix, waiting longer for the Lead, treated the wrong thing.

**Later findings came from the fixes.** Seven pull requests took two to five review rounds each. The Back button above was one. A stock notice that a screen reader never spoke was fixed three times, and each fix or the review of it found another way to miss it (#534). The worst was not a wrong fix at all: a script that broke the code on purpose, to prove a test, put the file back without the line that clears a declined card's message. The tests stayed green because none covered it. Compare the file with its commit after every such run.

**Left open:** a failed root layout load is still kept at the CDN (#536), a refused order note blocks Checkout on the cart page (#537), and the site's own nav rows sit inside `<main>` (#538).

Usage: see ledger, session_013FT5PGD8WFHcPp7t5PiXmN

## 2027-01-01 — The production gate's file, and the fleet's own width check (`fix/config-drift-and-main-gate`)

**`main-gate`.** The fleet's check that `main` takes only a promotion from `staging`, or a small Renovate update, is now here (reddoorla/reddoor-maintenance#545), byte for byte the shared template, with its stricter retry rule (#1897 there). It does nothing until it reaches `main`, and blocks nothing until the operator makes it a required check.

**Renovate still sends everything to `staging`.** The other sites with `staging` let patches and minors go straight to `main`. Following them would change how this site's updates reach production, so it was left for the operator. Until then `renovate.json` is the one file the weekly drift sweep still names.

**Two exceptions had outlived their reasons.** `renovate.json` refused satori 0.35.1 and 0.35.2; the site is on 0.63.2. `eslint.config.js` switched off a rule for `+error.svelte` until a maintenance release did it; v0.78.0 did, in August, and the lint is clean without it.

**The width check is the shared one.** `mobile-overflow.spec.ts` carried an older copy of `measure()`; it now imports `@reddoorla/maintenance/smoke`, which also sees text cut at the left edge and lines a box cuts mid-word. All 66 route and width pairs pass, and a page made too wide on purpose fails.

## 2027-01-01: a send that gets no answer keeps what was typed (`fix/keep-message-on-dropped-send`, into `staging`)

When the connection drops while the form is sending, SvelteKit hands the form an
`error` result, and applying one swaps the whole page for "500 Internal Error".
The visitor lost the message and was told nothing useful. Reproduced in a
browser on this site's production build by cutting the POST: the form was gone
and nothing had been sent. The page now stays as it is, with everything typed
still in it, and says "We couldn't send that. Check your connection and try
again." Pressing send again with the connection back delivered the message once,
whole.

Focus now moves to the error, for every failed send: the button is disabled
while sending, which dropped focus to the page body, and the error is drawn
below the button, where it can be off screen. An old error is taken away while a
new send is running, so the same words are announced again.

The fix came from reddoorla/reddoor-starter (#284). The browser test cuts the
POST; putting the old line back turns it red.

Review found two ways the security check could still spoil the retry. Offline,
the wait for a token gives the widget up, so the first send after the connection
came back went without one and was filed as spam; a send that gets no answer now
makes the next one wait again. And when the check held a send back, answering it
brought an older refusal back on screen, now with focus; an old refusal stays
gone once a new send starts.
