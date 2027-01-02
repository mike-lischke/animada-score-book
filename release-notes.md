# Animada Score Book Release Notes

Version history, newest first. The current release is **3.2.0**.

## 3.2.0

- Playback: `Space` starts and stops playback while the Play button is visible and no text field or control claims the key. The button sizes itself to its label. Stopping keeps the position, `Play` resumes from there, and the rewind button returns to the start and scrolls the view there even while stopped. Changing the tempo during playback keeps the current position without duplicate events.
- Selected bars: the bar control that limits playback and looping is now `Select bar` / `Deselect bar`, with tooltips explaining that only selected bars are played. No selected bar means the whole score.
- Metronome: `Settings` → `Metronome` selects the sound (`Beep`, `Click`, or `Muted`) and its volume from 0 % to 100 %, with a preview when the sound changes. The three sounds are synthesized: a square beep, a short clave-like click and a low damped tone. Count-in remains spoken numbers.
- Score header: the score title is 50 % larger. User tags moved into a compact menu that counts them and adds or removes tags, instrument tags stay filter data and are no longer shown in the player, and Zen mode hides the tags as well.
- Sharing and permissions: an icon-only `Share score` button left of `Print` (also in the compact overflow menu) copies the score URL. Administrators can change group permissions for several selected scores at once, and set lists have their own group access editor for read-only sharing.
- Score library: durations up to one minute use seconds; longer durations use `m:ss min`. Loading a score from the library returns focus to the viewer, so `Space` works immediately.
- Grid editing: entries always take one grid step or the subdivision slot length, multi-cell edits are one undo step, every selected cell appears in the selection overlay, and tuplet ranges follow the selected cell span, including nested tuplets inside subdivision slots.

## 3.1.0

- Interface languages: `Settings` → `Language` offers English, German, Portuguese and Brazilian Portuguese, or
  `Automatic`, which follows the browser. A switch applies at once without a reload, is stored per browser, and also
  decides number, date and plural forms. Server failures arrive as codes and are worded by the interface in the chosen
  language, and the document states its language to screen readers and spell checkers.
- Tags: every tag now belongs to an owner, a group or an account. The new `Tags` dialog in the user menu lists the
  vocabulary with owner, usage count and audience, and creates, renames, recolours and removes tags. Only administrators
  create tags or move one to another owner; a group's members manage the tags their group owns, and an account manages
  its own. Further groups receive a tag read-only. Tags without an owner move to the `Admins` group during the upgrade.
- Score library: read the collection once per opening and filter, search and switch set lists from that answer, so the
  cards stay in place and switching is immediate. Instrument tags are listed before user tags and follow the tracks of
  the score. Dialog headers stay in place while the body scrolls.
- Footer: a `Documentation` button opens the published handbook in a new tab, with the running score, selection and
  playback untouched. Builds that serve the application from `/app/` below a site offer it.
- Phones: the on-screen keyboard stays closed until a text field is tapped, so dialogs open with their content visible.
- Link previews: the application page carries Open Graph metadata and a preview image for chat and social links.
- Mail and accounts: confirmation mails send from the address resolved from `mail.from` and the SMTP account, which
  avoids a provider's `Sender mismatch` rejection and logs the effective sender on start. Expired confirmation links are
  pruned on start, and the unused login audit table is dropped.
- Documentation: the English handbook and German translation describe the interface languages, tag ownership and the
  documentation link.

## 3.0.0

- Score collection: replace the folder drawer with a responsive `Scores and Repertoires` dialog, score cards,
  instrument lineups, title search and OR-of-AND tag filters. Instrument tags follow instrumentation automatically.
- Set lists: organize tag-defined membership into a shared running order, with per-score descriptions and icons,
  pauses and announcements. Owners and administrators edit lists; group sharing is read-only and never grants
  score access. Drafts offer save, discard or continued editing, and stale updates are refused.
- Accounts: use email addresses for login and require confirmation mail for public registration, initial setup and
  administrator-created accounts. New invited users choose their password on the backend's confirmation page.
  SMTP is configured through `mail` or `MAIL_*`; public registration remains opt-in.
- Administration: redesign Users & Groups and the user and group forms, show pending accounts and resend verification,
  and provide searchable administrator and member pickers.
- Backup & Restore: export portable content archives and preview dependencies, conflicts and destination bindings
  before a transactional restore. Archives exclude accounts, memberships, credentials, sessions and uploaded files.
- Identity and database: use stable 96-bit IDs for portable objects and snapshot schema 8 while retaining readable
  arrangement snapshots from schemas 5–7. Support MySQL and MariaDB only; PostgreSQL support is removed.
- Demo catalog: the built-in `Demo` tag publishes through an explicit World read grant. Removing it withdraws
  that grant. The old `demo.scoreIds` and `DEMO_SCORE_IDS` configuration is no longer used.
- Fixes: refresh the collection after imports, deletions and archive restores without changing the loaded score's
  identity; resolve replaced BananaDrum subdivisions and preserve rest lengths after subdivisions; select notes, cells
  and bars again at zoom levels other than 100 %.
- Installation baseline: no deployed pre-3.0.0 installations are assumed. Earlier schema work is consolidated largely
  into the SQL baseline. Users of older repository versions must completely empty the application database before
  starting 3.0.0; there is no in-place conversion. Regular upgrades start from 3.0.0 or newer.
- Documentation: revise the English handbook and German translation for the collection, set lists, confirmation
  mail, content archives and the 3.0.0 upgrade policy, with new and recaptured screenshots.

## 2.1.0

- Demo mode: the application starts without a login in an explicit demo mode, and `Continue Anonymously` is gone. A demo offers the curated catalog from the header, edits and autosaves exactly one local score, persists no settings, and keeps `Import BananaDrum Song…` as its only import. No user, group or permission surface appears, and the library drawer never opens.
- Signing in: `Sign In` and signing out belong to the site that handed the application over and open its `login` page. An installation without such a site keeps the built-in dialog, whose second action is labelled `Demo` and returns to the demo. The handover travels in the short-lived `asb-entry` cookie, so no start mode and no site address appear in the URL.
- Demo catalog: `demo.scoreIds` (`DEMO_SCORE_IDS`) lists the songs a demo may open, in order. The new `listDemoScores` action publishes their ids and names only, and `getScore` grants read for an allowlisted id without a session. An empty or unusable list opens a blank one-bar sheet instead of an empty screen.
- Public registration: the new `register` action creates an account with a username and a password, gated by `registration.enabled` (`REGISTRATION_ENABLED`, default `false`) and rate-limited like the login. A registered account starts without group membership and without capabilities.
- Permissions: newly created scores and folders are no longer granted to `World`, and the first administrator no longer adopts orphaned entities into it, so new content is private by default. Existing grants stay, old share links keep working, and a `World` grant remains read-only.
- Deployment: the frontend accepts a build-time base path (`--base`), so one build serves the application from the origin root and another from `/app/` below the other documents of the same origin.
- Session and demo: a session that ends while the application runs no longer opens a login dialog when a site handed the application over — the application continues as a demo, loads the catalog and reports the end of the session in a notification. The demo score reaches the session on the next sign-in and loses its server identity, so it becomes a new score instead of overwriting its source.
- Fixes: the repeat dots of the bar actions, the endpoint resolution of BananaDrum tuplets, nested tuplets in the first slot of a subdivision in the staff view, the glyph placement in WebKit, a crash with blocked storage, and `My Groups` now also lists the groups a non-admin user is a member of.
- Documentation: the German handbook is complete; the deployment package ships the English edition.

## 2.0.1

- Zoom: selecting works at every zoom level. Clicks and drags address the notes, cells, and bars the pointer is on, and the selection card hangs under the content it belongs to, while both used to land on other parts of the score at zoom levels other than 100 %.
- Visitors without a login: entering `Edit Mode` no longer asks for a session. The score is edited locally and the visitor is told once that the changes stay in this browser. `Save Score` reports `Sign in to save this score.` instead of opening the login dialog, which would reload the score and drop the edits.

## 2.0.0

- Interface: a compact, token-based app shell with a slim header, a floating mode bar for view and entry mode, a draggable tools bar, a restyled playback bar and footer, and overflow menus that keep every action reachable on tablet and phone widths. A failure inside the application now ends on a branded error page with retry, reload, and a report link.
- Zen mode: the score fills the screen without header or mode bar, pans with the pointer, and keeps the instrument names in the track column. Each bar carries a `Play Focus` switch that confines playback and looping to the marked bars.
- Selecting and editing: selections are contiguous and keep the granularity they started with — track, bar, note group, or note — and a shared card carries the actions for the selected content. The radial menus of both views are gone; the track sidebar and the selection card hold the actions instead.
- Staff notation: stems, flags, and beams are derived from one beam line per group, beams slope with their notes, staff rows follow the ink height of their content, and tuplet labels sit above an outer and below a nested tuplet. A rest run takes the value you choose as a single rest instead of rippling the content behind it, a bar with a single event follows its column width, staff lines take their tone from the notation so they stay visible in the high-contrast themes, and a simile shows its stored content while it plays and refuses note entry on itself.
- Subdivisions: nested tuplets are created from a fractional span, and a copied subdivision can be pasted as a new tuplet, tiled over a span, or dissolved into plain notes.
- Printing: a full-window print preview arranges the sheet with orientation, per-side borders, print scale, and track selection, shows the score's bar widths with their own resize handles, zooms from 10 % to 400 % with `Fit width` and `Fit page`, and prints with needs-based staff spacing and a reworked page layout.
- Backend and operations: the backend reports the real database state on start and in the setup dialog instead of assuming a working schema, a failing database reset is reported instead of leaving an empty schema behind, and the seed data now brings the demo scores Ijexá and I-Break in the folder `Common Scores`. Node.js 24.15 or 26 is required.
- Deployment: `npm run package` produces `animada-score-book-<version>.tar.gz`. Its `server.js` is the backend bundled with all of its dependencies, so an unpacked package starts with `node server.js` and needs no install step.
- Documentation: a complete English handbook under `docs/en/` with 65 screenshots and notation crops, a rewritten README that links into it instead of repeating it, and this version history. The deployment package ships the handbook, its images, and the README.
- Renamed and removed: the footer, the print overflow warning, and the selection toolbar say `Bar` instead of `Measure`, `Display Options` is now `Settings`, the onboarding tutorial is disabled for this release (rework tracked in issue #63), and the grid view's radial note menu gave way to the note style bar both views share.
- Upgrading: scores keep snapshot schema 6, and the database schema and its migrations are unchanged since 1.5.0, so an existing installation runs the new version without a migration step.

## 1.5.0

- Range dynamics: add crescendo and decrescendo hairpins and forte markings in the staff view, with support for editing, playback, clipboard operations, snapshots, undo and redo, and printing.
- Score editing: preserve articulations when pasting and fix selection looping.
- Editor polish: hide controls unavailable in the grid view, separate repeat controls, and improve toolbar spacing and the grid-view simile sign.
- Reliability: dispose animation engines cleanly and surface permission errors.

## 1.4.0

- Music font rendering: the score draws its notation symbols from the selected music font, with the percussion clef, time signature, noteheads, rests, flags, dots and technique marks coming from the font's own glyphs and catalogue, and staff lines, stems, beams and barlines derived from its engraving defaults. The bundled fonts are verified at build time, and the music font is picked in the settings with a per-font sample and live preview.
- Repeats: `|:` and `:|` barlines are drawn from the font metrics, stored on the arrangement (undo, clipboard and snapshots included) and played in performed order, as are one-bar repeats (simile) on track pieces. The transport, play range, play head and status bar follow the resolved play order.
- Staff view performance: only a window of measures is rendered instead of the whole score (26,663 → 6,331 DOM nodes on a 79-measure score, view switch 206 → 44 ms). Measures carry a data-backed width that is resized by dragging the closing barline, travels through copy/paste, undo and snapshots, and packs the print view's rows.
- Note entry: insert and overwrite modes with a mode button in the toolbar, and the input logic moved into the active measure editor, so the grid and staff views own their cursor, entry values and preview.
- Selection and editing: note groups (tuplets, beams) are derived from the measure composition, so rendering, hit testing and selection share one rule set; a selection rectangle selects the groups it covers; subdivisions are atomic blocks; subdivisions can be pasted across tracks and mixed ranges; selection rectangles align with the elements they decorate and note decorations highlight in the selection colour.
- Rests: a measure keeps the rest structure it holds, split rests stay visible and selectable, and a whole-measure rest can be selected and addressed like any other run.
- Snapshot format: the legacy packing readers are gone in favour of a single v5 schema plus BananaDrum share links; measure labels were dropped, and optional data now travels in a versionless extension-chunk container. Schema 6 adds the one-bar repeat mark and upgrades v5 on load.
- Backend: a full database reset (drop → migrations → seed → anonymous user) from the user menu, which also fixes the setup overwrite path; seeding is idempotent and runs only into an empty database, and the migration runner only maintains the schema.
- Fixes and polish: tuplet brackets include rests, stems follow their head's line offset, press roll marks sit on the stem, the staff prefix stays mounted in the windowed view, smoother play-head movement, a split vendor chunk, and the play state and setup mode became enums.

## 1.3.0

- Note editing in the staff view: note entry with note length, note style and articulation toolbars, editing down to single notes, keyboard navigation, backspace removal and rest handling.
- Per-view measure editors: the grid view keeps its fixed raster and its virtual sub-note projection, while the staff view places notes at free fractions. Making room follows the view — the staff shifts later notes, the grid shortens the new one.
- Fraction-based measure model: events tile their bar exactly, and selections, clipboard and edits are addressed by model events and fractions instead of DOM position, so a selection survives a reload.
- Extended notation: dotted note lengths, rest lengths that follow the span, thirty-second notes (entered in the staff view and drawn in the grid as a subdivision of the step), tuplet editing and subdivision selection.
- Subdivisions can be copied and pasted, and created from the staff view, with the offered split sized by the length of the selected notes.
- Selection rework: selections are stored as coordinates and resolved back on load, rendered score elements are resolved through a typed DOM registry, measures and events reference their parents, and track ids stay unique across restored scores.
- Backend: file-based database migrations with branch-specific databases and startup checksum verification, better handling of an unreachable database or a schema mismatch, plus runtime validation and permission cycle detection in the auth code.
- UI: the codicon font was replaced with tree-shakeable inline SVG Material Design icons, the note length, note style and articulation toolbars got new icons, the collapsible header and the undo/redo selection invalidation were reworked, and the app version is shown in the status bar.
- Removed the legacy selection infrastructure, dead UI components and the `ScoreBookUiServices` wrapper.
- The architecture decisions made along the way are recorded as ADRs in `docs/adr/`.

## 1.2.0

- Added an interactive tutorial wizard for first-time onboarding.
- Fixed permission updates of a score library entry.
- Fixed the database reset when no users exist.

## 1.1.0

- The backend was rewritten from PHP to Node.js.
- User and group management with permissions and an audit trail, and backend hardening: CORS configuration, proxy trust, brute-force rate limiting, upload validation and `nosniff`.
- Notification center with a VS Code-like API, and a status bar.
- Articulation model with ghost and damped decorations and an accent mark; snapshot format v3.
- Multi-level selection system; the current selection is persisted and restored on app load.
- Scores can be loaded and shared through a direct URL.
- Menu framework components (Menu, MenuBar, MenuItem, TagInput), a collapsible header, and a modal reconnect dialog when the backend goes away.
- Database schema versioning, awaitable dialogs and a database reset pipeline; `backend-config.json` became optional.
- Fixes: thirty-second note beams, beat ticks taken from the meter's beat groups, pulse markers in the grid view, staff-view 1:2 subdivision rendering, tuplet label alignment, tuplet detection and nested polyrhythm migration.
- Integration tests against a real database, and more stable Playwright runs in CI.

## 1.0.0

- First public release: a browser-based score management and playback platform for Samba groups.
- Score library in a tree view with database-backed storage and fine-grained access control (private, group-shared, world-readable), including user and group administration.
- Arrangement playback with the Web Audio API: multiple tracks, per-track mixer, tempo and volume control, loop and bar-range playback, metronome with optional count-in.
- Two display modes, switchable on the fly: the grid view for learning and the notation view for seasoned players, including a minimap and smooth automatic scrolling.
- Samba-first notation with special note heads and markings for playing techniques, printing of both views, MP3 export, and customizable themes.
- Import of scores from BananaDrum URLs to bring an existing repertoire on board.
