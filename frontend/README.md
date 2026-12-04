# Hopsnop Frontend

The web frontend of Hopsnop: Next.js (App Router) with React, TypeScript and
Tailwind CSS. It renders pages and calls the [API](../backend/README.md)
from the browser; it has no data of its own and no server-side logic beyond
setting security headers.

## Setup

```bash
cp .env.example .env.local    # once
npm install
npm run dev                   # http://localhost:3000
```

The API has to be running as well; see the [root README](../README.md).

| Variable | Meaning |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Base URL of the API, e.g. `http://localhost:8000`. Built into the pages, so it is public: never put a secret in a `NEXT_PUBLIC_` variable |

In the production image (`frontend/Dockerfile`, run by
[`deploy/`](../deploy/README.md)) `NEXT_PUBLIC_API_URL` is a build argument,
`https://api.` and the site's domain, and fixed for that image along with the
CSP's API origin. `.env*` files never enter the image, and Next.js's telemetry
is off (`NEXT_TELEMETRY_DISABLED`).

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build`, `npm start` | Production build, and serving it. The build is `standalone` (`.next/standalone/server.js` with only the traced `node_modules`), which `frontend/Dockerfile` runs; `npm start` still works but warns about it |
| `npm run lint` | ESLint |
| `npx next typegen && npx tsc --noEmit` | Type check, including the [API contract](#api-types) |
| `npm test`, `npm run test:watch` | Unit and component tests (Vitest) |
| `npm run api:types` | Regenerate `lib/api-schema.d.ts` from `../backend/openapi.json` |

## Layout

| Path | What is there |
| --- | --- |
| `app/(auth)/` | Register, log in and forgot password, for signed-out visitors only; verify email and reset password, which a link can open for anyone |
| `app/(main)/` | Home (stories and the feed), search (by exact username), own profile, settings. Only for signed-in users |
| `app/(public)/` | A single post with its replies, and a user's public profile. For everyone |
| `components/` | The UI, by area; each component's tests sit next to it |
| `lib/` | API calls and their types, validation, formatting, security headers |
| `proxy.ts` | Gives every page its Content-Security-Policy |
| `test/` | The test harness: a fetch mock, fixtures and render helpers |
| `e2e/`, `playwright.config.ts` | The browser end-to-end tests against the real API, see [End-to-end tests](#end-to-end-tests) |
| `content/privacy/` | The privacy notice's text and the facts it states, see [Privacy notice](#privacy-notice) |

Every page is rendered on the server for the request it answers and then
runs in the browser. All data is fetched from the browser, straight from the
API, with the session cookie (`lib/api.ts`).

## Design system

A dark theme made of tokens in `app/globals.css` and a few components in
`components/ui/`. Tailwind CSS generates the classes; there is no UI library.

**Tokens.** The palette is a set of CSS variables on `:root`, mapped into
Tailwind's theme, so a light theme would only have to redefine those variables.

| Kind | Classes |
| --- | --- |
| Surfaces | `bg-bg` (the page, `#0f0e0e`), `bg-tile`, `bg-well`, and the utilities `surface-shell`, `surface-tile`, `surface-well`, `surface-raised`, `surface-glass`, `surface-popover` (menus), `surface-primary`, `surface-danger`, which add each surface's border, highlight and shadow |
| Text | `text-primary`, `text-secondary`, `text-muted` |
| Colours | `ink` (links, focus, blue text), `accent` (primary buttons only, never text), `like`, `success`, `warning`, `mention`, `danger`, `danger-solid` (destructive buttons), `edge` (borders and hairlines, used at 4 to 12%), `highlight` |
| Type | `text-meta` 12/16, `text-body` 16/24, `text-control` 16/20, `text-lead` 20/28, `text-title` 24/32, `text-display` 28/36, in Bricolage Grotesque; `font-mono` (JetBrains Mono) only for recovery codes and the two-factor key. Both are self-hosted, see Fonts below |
| Radii | `rounded-chip` 8, `rounded-item` 12, `rounded-field` 16, `rounded-popover` 20, `rounded-tile` 24, `rounded-shell` 32; buttons and pills `rounded-full` |
| Shadows | `shadow-shell`, `shadow-raised`, `shadow-primary`, `shadow-danger`, `shadow-popover`, `shadow-story` (the story viewer's card), `shadow-story-preview`, `inset-shadow-well` |
| Gradients | `--story-ring`, around an author with an unseen story and nowhere else; `profile-cover`, the decorative band above every profile, the same for everyone |
| Widths | Tailwind's breakpoints, plus `wide` (1100px); `max-w-main` (640px) for the page column |

- Spacing follows a 4px grid. Borders are inset rings, so a 1px border never
  changes an element's size, and tiles sit 8px inside a shell, so their
  corners stay concentric.
- Every control shows `focus-ring` when focused from the keyboard: an `ink`
  border and a 4px `accent` ring. Anything else focusable gets an `ink` outline.
- The dotted page background (`dot-grid`), the glow behind the sign-in card
  (`glow`), the light along the stories tile (`glow-top`) and the one in the
  privacy checkup (`glow-success`) are CSS gradients: no image is loaded.
- What is behind a dialog is blurred by 6px under a 64% scrim, and behind the
  story viewer by 16px under an 86% one (`viewer-backdrop`); glass surfaces
  blur by 8px.
- Transitions run only with `motion-safe:`, so they stop for anyone who asks
  for reduced motion.

**Fonts.** Bricolage Grotesque 1.001 and JetBrains Mono 2.211 are files in
`app/fonts/`, each with its licence (SIL Open Font License 1.1, `OFL.txt`). They
are the files Google Fonts serves, with the same subsets and unicode ranges, so
the pages look exactly as they did when the fonts were fetched at build time.
Neither the build nor the browser contacts Google: the build passes with every
outbound connection blocked. `app/fonts/index.ts` declares one face per file with
`next/font/local`; the font stacks, and the Arial fallbacks sized to each font's
metrics, are in `app/globals.css`, because Turbopack names a font's CSS variable
after its constant rather than its declared family.

**Icons** are Next.js's file conventions in `app/`, which add the `<link>`
tags themselves: `icon.svg` (dark H on off-white, the colours swapped under
`prefers-color-scheme: dark`), `favicon.ico` (16, 32 and 48px of the light
one, for browsers without SVG icons) and `apple-icon.png` (180px of the dark
one, opaque). The two raster files are rendered from the SVG's artwork.

**Components** (`components/ui/`):

| Component | What it does |
| --- | --- |
| `Button`, `ButtonLink` | Primary, secondary, outline, ghost, link, danger, danger-soft or danger-ghost; 36 or 48px tall; an optional leading icon. A button is `type="button"` unless told otherwise |
| `IconButton` | A button with only an icon; its `label` is required and is its accessible name. `overlay` is for controls on a picture |
| `Field`, `TextAreaField` | Label, hint, error, prefix and a trailing slot. An error replaces the hint, sets `aria-invalid` and is linked with `aria-describedby`. `appearance="code"` is for one-time codes, `"pill"` for search; `counter` is shown by the label and linked like the hint; `labelHidden` keeps the label for assistive technology only |
| `CodeInput` | Six boxes drawn over one real input for a 6-digit code, so typing, pasting and autofill work as in any input. It never sends by itself |
| `Badge` | A short label next to a title, e.g. On |
| `Slider` | A native range input |
| `PhotoInput` | A file input for a JPEG, PNG or WebP that looks like a button |
| `Checkbox` | A native checkbox with a label, a hint and an error |
| `Card` | A `shell` holding `tile`s |
| `SegmentedControl` | Tabs, with the WAI-ARIA keyboard behaviour |
| `Avatar` | A picture from the API or the initials; optionally a story ring |
| `Dialog` | A modal `<dialog>`, named by its title. Tab stays inside it, Escape or Cancel closes it, the page behind it doesn't scroll, and focus goes back to what opened it. `headerStart` takes Cancel's place, e.g. for a back button, `flush` lets the body reach the panel's edges, and `header={false}` leaves the heading to the body; `variant="fullscreen"` shows only its content, over the darker backdrop, for the story viewer |
| `Menu`, `MenuItem` | A menu under a button, with the WAI-ARIA keyboard behaviour: arrows, Home and End move, Escape goes back to the button, Tab or a click elsewhere closes it |
| `Notice` | An error (`role="alert"`), or a warning or information (`role="status"`), with an optional title |
| `IconBadge`, `TextLink`, `Wordmark` | The round icon above a sign-in card's heading, a link in running text, the logo |
| `icons.tsx` | Outline icons on a 24-unit grid, drawn 2px wide from 20px and 1.5px below, with filled versions for the current page and other "on" states. Only icons in use are included |

**The app shell** (`components/layout/`). From 1024px: a 240px sidebar with
the navigation, New post, the signed-in user and Log out; the page in a 640px
column; and from 1100px a 240px panel on the right, which shrinks the column
rather than overflow. A page can put a card of its own there with `RailCard`,
which shows the page's own state. Between 640 and 1024px the sidebar is a 72px rail of
icons. Below 640px there is a top bar with Settings and a floating bar at the
bottom with Home, Search, New post and Profile. On screens lower than 480px
(`short:`), such as a phone on its side, the sidebar's spacing tightens so that
Log out stays in view; if even that doesn't fit, the rail scrolls by itself.

**Posting** (`components/posts/`). New post, in the sidebar, the phone bar or
Home's "What's new" tile, opens a dialog on whatever page is showing. Its ring
fills towards the 300-character limit the backend counts (Unicode code points,
after trimming), turns `warning` within 20 characters, where the count also
shows, and `danger` over it. Closing it with unsent text asks first, inside the
dialog. A published post goes to the top of Home's For you, and from another
page the dialog goes Home. The reply box on a post's page follows the same
rules. Copy link, Copy text and Share use only the post's plain address; Share
uses the system share sheet when the browser has one and copies the link
otherwise, and every outcome, including a refused clipboard, is said in a line
under the post.

## Sessions

The API keeps the session in an `HttpOnly` cookie, so no script on these
pages can read or steal the token, and nothing is kept in `localStorage`.
`components/auth/auth-provider.tsx` asks the API who is signed in
(`GET /auth/me`) and shares the answer with the pages.

`RequireAuth` and `GuestOnly` only decide which page to show. They run in
the browser and can be bypassed, which is fine: the API refuses every request
that lacks a valid session, whatever the frontend shows. The frontend is not
a security boundary.

Every request is sent with `credentials: "include"` and, for a body, only a
`Content-Type` header, which is all the API's CORS policy allows. There is no
CSRF token: the API checks the `Origin` of every request that changes
something, and the cookie is `SameSite=Lax` ([Cookie and
CSRF](../backend/README.md#cookie-and-csrf)). That requires the frontend and
the API to be on the same site, for example `hopsnop.com` and
`api.hopsnop.com`.

## Two-factor login

The API's [two-factor login](../backend/README.md#two-factor-login), with an
authenticator app.

**Logging in.** When `POST /auth/login` answers `202` with a challenge, the
login form asks for a code on the same page, at the same address
(`components/auth/two-factor-login-step.tsx`). One field takes the 6-digit
code or a recovery code, so it has no `inputMode`: a numeric keypad couldn't
type a recovery code. A wrong code keeps the step; an expired or voided
challenge goes back to the password, which has to be typed again. A code of the
wrong shape isn't sent, as it would only count as a wrong one.

**In [Settings](#settings)** a row says whether it is on and how many recovery
codes are left, with a warning at 3 or fewer. Turning it on takes three steps
in a dialog: the password; a QR code of the `otpauth://` URI, the same key as
text and a code from the app; the recovery codes. Replacing the codes takes the
password and a code from the app; turning it off takes the password, a code or
a recovery code, and a confirmation. Each ends the other sessions, so the
sessions list is loaded again.

**Recovery codes** are shown once, with Copy and a `.txt` download made in the
browser. Done asks for the confirmation that they are saved, and Escape asks
before they are lost. Closing the tab isn't caught.

**Secrets.**

- The login challenge is kept only in the login form's state and sent only to
  the API: never in the address, storage, a cookie, the page or a log.
- The password typed to turn it on is kept in the setup's state until the code
  is confirmed, because `POST /auth/two-factor/confirm` needs it again. It is
  never shown back, and goes when the setup ends: confirmed, cancelled, expired
  or left.
- The secret, the URI and the recovery codes live in the state of the dialog
  that shows them, or of the page that opened it, and go when it closes. They are marked `translate="no"`, as a
  browser's page translation would send them to a third party.
- A page can only drop a string; JavaScript can't wipe it from memory. Whatever
  the user copies stays on the clipboard.

**The QR code** (`components/ui/qr-code.tsx`) is drawn in the browser with
[`qr`](https://github.com/paulmillr/qr), which has no dependencies. Its module
grid becomes one SVG `<path>`: no markup string, image address or inline
style, so the CSP needed no change.

## Settings

`components/settings/`, one page of cards whose changes happen in dialogs.

- **Account.** One `GET /users/me` gives the profile, the email and the
  two-factor status. The email is kept only in the page's own state, never in
  the auth provider, and is gone once the page is left. The name opens Edit
  profile; the API can't change the username or the email.
- **Sessions.** The API keeps no browser or device, on purpose, so a row says
  when it signed in and when it was last active. That time can be 5 minutes
  behind, so only "This browser" is ever called active now.
- **Log out** is here too, because the sidebar, and its button, isn't shown on
  phones. It doesn't depend on the list loading.
- **Password, data and deletion** each ask for the password in a dialog, which
  forgets it when it closes. With two-factor login on, they ask for a code too,
  in the field the login step uses (`TwoFactorCodeField`, which takes a recovery
  code as well); if it was turned on elsewhere since the page loaded, the field
  appears once the API asks for it (`use-step-up-code.ts`). A wrong password
  stays on the password field and a wrong code on the code field. The download
  is a ZIP, saved from memory.
- **Deleting the account** lists what goes, and what doesn't: replies by others
  stay under a placeholder, the username becomes available, and copies in
  backups last as long as those backups.
- **Privacy checkup**, in the right panel from 1100px: two-factor login, and
  whether other sessions are logged in. It shows only once both are known.

## Privacy notice

`/privacy`, public, signed in or not. Registration and login link to it under
their forms, and Settings from Your data. There is no consent checkbox: an
account is a contract (Art. 6(1)(b) GDPR), and the notice says so.

- `content/privacy/notice.ts` is the text, as sections of paragraphs, lists and
  one table; `components/privacy/privacy-notice.tsx` renders it with the
  usual parts. Nothing on it is loaded from elsewhere.
- Every period in it comes from `content/privacy/facts.json`.
  `backend/tests/test_privacy_notice.py` reads that file and fails when a value
  stops matching the backend's setting, a constant in the code, or `deploy/`
  (the purge, its timer, the backups, log rotation). The application never
  reads the file.
- `[CONTACT EMAIL]`, `[HOSTING PROVIDER]` and `[RESEND TRANSFER TERMS]` are
  placeholders, shown marked on the page until they are filled in.
- `deployment.offsite_copies` in `facts.json` is `false`: the notice says there
  are no copies of the backups anywhere else. Set it `true` once the off-site
  copy runs ([deploy/README.md](../deploy/README.md#off-site-copy), Going live),
  and the notice names `[OFF-SITE STORAGE PROVIDER]` as a recipient and says the
  copies are deleted the same way. Both texts are tested.
- Changing what Hopsnop does with data means changing the notice, and
  `LAST_UPDATED` in `notice.ts`.

## Profiles

One's own profile (`/profile`) and anyone else's (`/users/{username}`) share
one layout (`components/profile/`): Edit profile on one's own, Follow or
Following on others'. "Joined" is the month of `created_at` in UTC, so everyone
sees the same one. There is one list of posts, replies included, because the
API has one; splitting it in the browser would make its pages wrong. The button
next to them copies the profile's plain address and says whether that worked.

- **Edit profile** is a dialog with the display name, the bio, counted to 160
  as the backend counts it, and the username, which can't be changed. Only what
  changed is sent. Closing it with unsaved text asks first.
- **Profile photo** opens over it and saves on its own: Save uploads and Remove
  photo, which asks first, deletes at once. Both show everywhere straight away,
  and closing Edit profile afterwards doesn't take them back, so its Cancel
  becomes Close.
- **The crop** (`lib/crop.ts`) is a square inside the photo, zoomed from 1 to 3
  times: by dragging, with the slider, or with the arrow keys, + and − while
  the photo has focus. The browser turns the photo by its EXIF orientation and
  draws the square on a canvas, at most 800px a side and never enlarged, as a
  JPEG for a JPEG and a PNG otherwise, to keep transparency. Only that is
  uploaded, without the file's name. The API redraws it at 400px and removes
  any metadata in any case.
- **Blocked canvases.** Some privacy settings make a canvas give back noise. A
  small test square is drawn and read first; if it comes back different,
  nothing is uploaded and the dialog says why.

## Search

Looks up one account by its exact username with `GET /users/{username}`, 400ms
after typing pauses or on Enter; the API can't search names or posts. A missing
account, a deactivated one and one whose email address was never verified get
the same answer and the same message. Nothing that was looked up is kept, in
the browser's storage or anywhere else.

## Stories

The row at the top of Home (`components/stories/`) shows the signed-in
user's active stories and those of the people they follow, which
`GET /stories` returns as one flat list, newest first. The list is loaded
once, every page of it up to 250 stories, and grouped by author in the
browser: one's own first as "Your story", then the others by their newest
story. A 2px gradient ring (`--story-ring`) marks an author with a story not
viewed yet, and a muted one an author whose stories are all viewed; the
button's name says the same. One's own entry has no ring, only the + badge for
adding a story. The row loads on its own, and if it fails it
offers to try again without touching the feed.

The viewer is a full-screen `Dialog`. On phones the story fills the screen;
from 640px it is a 9:16 card, at most 432×768 and smaller on short screens,
with round Previous and Next buttons beside it; from 1100px the authors before
and after it are shown at half size, dimmed, at the story each would open on. A
picture is always shown whole, on black. The viewer plays an author's stories
oldest first, from the first one not viewed yet (one's own always from the
oldest), and moves on 5 seconds after a picture has loaded: to the author's
next story, then to the next author, and it closes after the last.

- **Controls.** ← and → or the outer thirds of the picture move back and
  forward, Space or Pause (a toggle, `aria-pressed`) holds the story until
  pressed again, and Escape closes. It also pauses while the picture is
  pressed, while a control has focus from the keyboard, while the menu is open
  and while a deletion is being confirmed. With reduced motion it never moves
  on by itself, so Pause is left out.
- **The authors either side** are for pointers only: a click opens them, but
  they are hidden from screen readers and never take focus, since Previous and
  Next reach them too. Loading their pictures records no view.
- **One's own stories** have a ⋯ menu with Delete story, which asks first.

- **Views.** A view is posted once, when the picture of someone else's story
  that is not viewed yet has loaded, and never for one's own. The ring changes
  when the API has recorded it. Only the author sees "Seen by", because the API
  tells the count to nobody else.
- **Stories that are gone.** A story that answers `404` to its view, to its
  deletion, or to `GET /stories/{id}` after its picture failed to load, is taken
  out of the row and skipped without a message. A story is also taken out at
  its `expires_at`, by this device's clock, also while it is being viewed.
- **Pictures** are loaded through `apiAssetUrl()` in a plain `<img>`, which
  sends the session cookie, with `width` and `height` set so that the space is
  reserved before they arrive. A picture chosen for a new story is shown from a
  `blob:` address, which is revoked once it is replaced, published or the
  dialog is closed.
- **Adding a story** takes two steps in one dialog. The first takes a photo,
  chosen or dropped on it, and checks its type (JPEG, PNG or WebP) and size
  (10 MB) before anything is sent; Next waits for one. The second shows it as
  it will look, with a caption of up to 150 characters, counted as the backend
  counts them, and Replace photo. Both steps say that stories disappear after
  24 hours and that location and camera details are removed, which the backend
  does for every story. Escape or Cancel closes it without asking, except while
  it is being shared.

## Security headers

The API sends its own headers. These are for the pages, where scripts run
(`lib/security-headers.ts`, `proxy.ts`, `next.config.ts`).

**Content-Security-Policy**, a new one for every page:

| Directive | Value | Why |
| --- | --- | --- |
| `script-src` | `'self' 'nonce-…' 'strict-dynamic'` | Only scripts that carry the page's nonce run. Next.js puts it on its own scripts; an injected `<script>`, an inline event handler or a `javascript:` URL has none |
| `style-src` | `'self' 'nonce-…'` | The same for inline styles |
| `connect-src` | `'self'` and the API's origin | The pages talk to nothing else |
| `img-src` | `'self' data: blob:` and the API's origin | Pictures are uploaded to the API and served by it, never loaded from another host. `blob:` is the preview of a picture chosen for upload |
| `font-src` | `'self'` | The fonts are files in `app/fonts/`, served from this origin; neither the build nor browsers contact Google |
| `frame-ancestors` | `'none'` | No other site can show these pages in a frame (clickjacking) |
| `object-src`, `base-uri` | `'none'` | No plugins, no rewritten base URL |
| `form-action` | `'self'` | Forms post nowhere else |
| `upgrade-insecure-requests` | when the API is on HTTPS | An `http:` address is upgraded, not sent in the clear |

A nonce only works on a page rendered for the request, so the root layout
waits for one (`connection()` in `app/layout.tsx`) and no page is built
ahead of time. `next dev` needs `'unsafe-eval'` for scripts and
`'unsafe-inline'` for styles; those are added in development only.

Static files get no CSP: `proxy.ts` skips `_next/static`, `_next/image` and
the three icons (`proxy.test.ts`). `icon.svg` needs that, since its dark
colours are an inline `<style>` the page policy would block.

**On every response:** `X-Content-Type-Options: nosniff`,
`Referrer-Policy: no-referrer` (reset and verification links carry their
token in the address), `X-Frame-Options: DENY`,
`Cross-Origin-Opener-Policy: same-origin`, and a `Permissions-Policy` that
refuses the camera, microphone, location, payment and USB. No
`X-Powered-By` header is sent.

`Strict-Transport-Security` belongs to whatever terminates TLS in
production, as for the API.

**No image optimizer.** Nothing uses `next/image`, yet `next start` would
still fetch and decode any same-origin path at `/_next/image?url=…`, the
endpoint of [GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw).
`images.unoptimized` in `next.config.ts` makes it answer `404` to every
request before it fetches anything. `outputFileTracingExcludes` keeps sharp
and its libvips out of `.next/standalone`, so the container has neither; the
server only loads sharp to optimize an image, which it never does.

## API types

The response and request types in `lib/` are written by hand, with what each
field means. `lib/api-contract.ts` makes the compiler check them against
`lib/api-schema.d.ts`, which is generated from the backend's OpenAPI schema:
every response type must be exactly the backend's, and every request type
something the backend accepts. A field the backend adds, removes or renames
fails the type check, and CI fails if the generated file is out of date. How
to regenerate it is in the [root README](../README.md#api-types).

## Tests

```bash
npm test
```

Vitest with React Testing Library in jsdom. The tests never reach a backend:
`test/api.ts` replaces `fetch`, every test states the replies it expects, and
a request without one fails the test. They show that each component behaves
correctly for every answer the API can give, including errors, rate limits
and repeated clicks. They do not show that the frontend and the API work
together; the [end-to-end tests](#end-to-end-tests) do.

Fill a field with `fill()` from `test/user.ts`, which pastes the text in one
input event. `user.type` re-renders the form once per character, and that made
the form tests slow enough to pass Vitest's 5-second limit on a busy machine.
Type only where the keystrokes are what is tested, such as the code input or a
character counter.

## End-to-end tests

```bash
npm run e2e        # builds .next/ for the suite's API, then runs it
npm run e2e:run    # runs it again on that build
```

Playwright drives the production build in Chromium against the real API and a
real PostgreSQL database: a smoke suite of the main flows, not every edge case.
It needs Docker's PostgreSQL running (`backend/`, `docker compose up -d`), the
backend's virtual environment, and once `npx playwright install chromium`.

| Spec | Covers |
| --- | --- |
| `account.spec.ts` | Register through the form, verify by the emailed link, log in, log out |
| `posts.spec.ts` | Post, delete a post, and from a second account like, repost and reply; follow, and the post in Following |
| `profile-stories.spec.ts` | Name and bio, an avatar upload, a story a follower opens and its author sees as seen |
| `two-factor.spec.ts` | Turn it on with a TOTP worked out from the setup key; log in with a code and with a recovery code; export (a ZIP), change the password and delete the account, each with a code |
| `browser-security.spec.ts` | A nonce CSP that every script follows and no page breaks; injected markup with an inline handler blocked; the session cookie `HttpOnly` and absent from `document.cookie` |

**What it starts** (`e2e/support/stack.ts`), and removes when it ends:

- a database named `hopsnop_e2e_<random>`, made and migrated for the run and
  dropped after it. Only names of that form are ever made or dropped, so
  `hopsnop` and `hopsnop_test` can't be; one left by an interrupted run is
  dropped at the next start, and named in the output;
- the API on `localhost:8100`, in an empty temporary folder with only the
  variables it is given: `ENVIRONMENT=development` and the database, and no
  `RESEND_API_KEY`. No `.env` is in reach, so it never reads `backend/.env`,
  and no email is sent: the development sender writes each link to the API's
  log, which is where a test reads its verification link. The log is copied to
  `test-results/api.log`;
- the pages with `next start` on `localhost:3100`. Neither port is the usual
  one, so a dev server can keep running.

Every request comes from 127.0.0.1, so the two per-address limits a run would
reach, registrations and link redemptions, are raised for that API only
(`REGISTRATIONS_PER_IP`, `TOKEN_REDEMPTIONS_PER_IP`). Every other limit is as
in production.

**`npm run e2e` replaces `.next/`** with a build whose pages talk to
`localhost:8100`, as `NEXT_PUBLIC_API_URL` is built in. It says so when it
ends: run `npm run build` again before `npm start` against the usual API.
`npm run e2e:run` refuses to start on a build made for another API.

Each test makes its own accounts, with names no other test uses, so the tests
run in parallel. A failure keeps its trace and screenshot in `test-results/`,
and the report is in `playwright-report/` (`npx playwright show-report`); there
is no video and no retry, so a flaky test shows. CI runs it as its own job, and
keeps the report for a week when it fails.

`E2E_DATABASE_ADMIN_URL` (default
`postgresql://hopsnop:hopsnop@localhost:5433/postgres`) and `E2E_PYTHON`
(default `../backend/.venv/bin/python`) point it at another server or
interpreter.

## Dependency audit

CI runs `npm audit --omit=dev --audit-level=low` on every push and pull request
and once a week (job Dependency audit in `.github/workflows/ci.yml`). It fails on
any known advisory in what the pages need, and today finds none.

The full `npm audit`, development dependencies included, reports one advisory,
left open until its fix has been out for 14 days:
[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m),
command injection in `cross-spawn` when it spawns batch files on Windows. It
comes in only with ESLint (`eslint` → `cross-spawn` 7.0.6), which runs here on
macOS and Linux. The fix, 7.1.0, was published on 2026-11-28, so it can be taken
from 2026-12-12.

The two `minimatch` advisories that came in with ESLint,
[GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) and
[GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), are
fixed: `typescript-eslint` 8.73.0 accepts `minimatch` 11, and the lock holds
11.0.9.

`vite` is listed only so that the `"$vite"` override holds vitest's copy at
`^7.3.7`, the first release without
[GHSA-rq7h-c2jc-7f22](https://github.com/advisories/GHSA-rq7h-c2jc-7f22) and four others.
