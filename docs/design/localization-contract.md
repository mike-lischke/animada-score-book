# Localization contract

- Status: accepted as the working inventory and error-code contract for issue #39, phase 1
- Scope: where interface text lives today, what the backend reports to the client, and the `ApiErrorCode` list the
  later phases build on. [ADR-0025](../adr/0025-server-errors-as-codes-not-text.md) holds the decision itself.

The interface becomes translatable (en, de, pt, pt-BR) and switches language without a reload. This document records
what phase 1 found, so phase 2 can build the catalogs and phase 4 can replace the `sendError` call sites without
another survey.

## 1. Where interface text lives today

There is no translation layer. Every sentence is a literal in the component that shows it, with a handful of
exceptions listed under 1.7.

### 1.1 Text by area

Counts are lines that hold at least one quoted literal starting with a capital letter, in the named `.tsx` files.
They size the work per area; a line can hold two strings and object lists repeat a caption for each entry, so neither
the sum nor a single row is exact.

| Area | Files | Lines | Remarks |
| --- | --- | --- | --- |
| Application shell | `src/App.tsx` | 93 | Phase splashes, startup errors, score loading, sign-in state, MP3 export, help texts |
| Startup and backend setup | `BackendSetupDialog`, `AdminSetupDialog`, `BackendDisconnectedDialog` | 49 | Shows configuration, connection and schema problems verbatim |
| Session dialogs | `LoginDialog`, `EmailConfirmationDialog` | 31 | Repeats the backend's login wording client-side |
| Settings | `SettingsDialog` | 16 | Section captions, theme names, music font |
| Score collection | `ScoreLibrary`, `ScoreCard` | 39 | Cards, search, set-list notices, confirmations |
| Tags | `TagManagerDialog`, `TagFilterBar`, `TagInput` | 47 | Create, rename, share, delete, filter |
| Set lists | `SetListEditor`, `SetListBar`, `SetListNameDialog`, `SetListElementCard` | 45 | Editor, entry kinds; `src/core/SetListIcons.ts` adds the icon picker captions |
| Administration | `UserGroupEditor`, `PermissionEditor`, `PermIndicator`, `InstrumentManager`, `InstrumentEditor` | 88 | Largest single surface: users, groups, memberships, instruments |
| Content transfer | `ArchiveDialog` | 60 | Export, preview, conflicts, apply |
| Transport views | `PrintPreview`, `PrintSystemView`, `TranscriptionEditor` | 18 | Print output is interface text as well |
| Score editor | `components/ui/Arrangement/*` (22 files), `Bar/`, `Note/` | 98 | Toolbars, mode bar, track controls, selection toolbar, action strip |
| Header and navigation | `ArrangementIdentity`, `AppFooter` | 17 | Footer links, score identity |
| Notifications | `NotificationCenter` | 5 | Empty state, history controls, timestamps |
| Error surface | `ErrorBoundary` | 7 | Crash page with details and copy action |
| Shared components | `components/ui/composites/*`, `components/ui/framework/*` (without `TagInput`) | 50 | Dialog buttons, list placeholders, combo boxes |

### 1.2 Attribute-borne text

These are easy to miss when a component's markup is migrated, because they are props, not children.

| Kind | ≈ count | Examples |
| --- | --- | --- |
| `caption` prop (`Label`, `Button`) | 120 | Section headings, button labels |
| `title` literal | 69 | Tooltips on every toolbar button |
| `title` template | 56 | `Whole note (Alt/Cmd+1)`, `Insert bars to the left` |
| `label:` in option arrays | 58 | Dropdown entries, tool button models |
| `placeholder` | 21 | Search fields, name fields |
| `aria-label` | 9 | Icon-only buttons, navigator |
| `tooltip:` in option arrays | 14 | Note length, articulation, track edit, selection toolbar |
| JSX text nodes | 53 | Headings, paragraphs, dialog bodies |

Shortcuts never appear in a separate keyboard help panel. They are part of the tooltip text: note lengths
(`NoteLengthToolbar`), entry and view modes (`ArrangementModeBar`), and the editor commands in
`TrackViewerInputController`. Translating the keyboard help therefore means translating these tooltips.

### 1.3 Notifications

Notifications travel through the requisitions `showInfo`, `showWarning` and `showError`, which take a finished
sentence. There are 51 call sites (37 requisition calls, 14 through `NotificationCenter.show…`). Many compose their
text with data:

- `Confirmation email sent to ${user.email}.`, `Group "${group.name}" deleted.`, `Password reset for …`
- `Score URL copied to clipboard.`, `Archive downloaded.`, `The archive was applied.`
- `Save failed — the backend could not be reached.`, `The MP3 could not be exported. Please try again.`
- `Fatal error: ${text}` in `src/main.tsx`

The toast, the history list and the new/old counter live in `NotificationCenter`. The topic signature has to change
from text to a catalog key plus parameters in phase 3; otherwise every producer keeps its own English.

### 1.4 Server messages that reach the UI today

| Source | Field | Displayed by |
| --- | --- | --- |
| `sendError` | `error` | Every dialog and `ScoreBookDataModel` throws it as an `Error` |
| `sendJson` conflict answers (`SetListRoutes`, `AdminRoutes`) | `error` + `conflict` + `revision` | Set-list editor, library |
| `TagFilter.problemMessage` | `error` + `filterProblem` | Collection filter |
| Health answer | `configError`, `dbError`, `dbStatus` | Startup flow, `BackendSetupDialog` |
| `testConnection` answer | `error: String(e)` | `BackendSetupDialog` |
| Configuration status (`config.ts`) | `error` | Health answer → setup dialog |

The client pastes these strings into labels and notifications. `ScoreBookDataModel` also has English fallbacks for
missing fields, for example `HTTP ${status} ${statusText}` or `Score is locked by another user.`

### 1.5 Client-generated failure texts

| Location | Kind | ≈ count |
| --- | --- | --- |
| `src/core/ScoreBookDataModel.ts` | `throw new Error(…)` | 24 |
| `LoginDialog`, `AdminSetupDialog`, `BackendSetupDialog`, `SetListNameDialog`, `SetListEditor`, `ScoreLibrary` | Dialog-local error states | 20 |
| `src/main.tsx`, `ErrorBoundary`, `LoadAudioError`, `MP3Export` | Startup, crash and media failures | 10 |
| `src/ui/MeasureEditor.ts`, `GridMeasureEditor.ts`, `StaffMeasureEditor.ts` | Editor warnings | 3 |

These strings never travel over the wire and can be replaced by catalog keys without an API change.

### 1.6 Constructs the catalog must support

The survey found four shapes that a plain key/value lookup cannot express. Phase 2 has to cover them from the start,
because retrofitting them later touches every call site.

1. **Named placeholders.** `The group "${conflicting}" already holds a set list with that name.`,
   `The score still uses the instrument of "${tag.name}".`, `A tag name may hold at most ${max} characters.`
2. **Plurals.** `1 bar` / `${n} bars` (`App.tsx`), `1 score` / `${n} scores` (`TagFilterBar`,
   `TagManagerDialog`), `object` / `objects` (`ArchiveDialog`), `1 voice` / `${n} voices` (`ScoreCard`),
   `1 group` / `${n} groups` (`TagManagerDialog`).
3. **Word choice inside a sentence.** `The set list could not be created.` vs `… renamed.` is built with a ternary
   inside the string. It has to become two keys or a parameter that names a key.
4. **Formatting.** Dates use `date.toLocaleString()` (`App.tsx`) with the browser default, sorting uses
   `Intl.Collator(undefined)`, and tempo, measure counts and durations are formatted by hand.

### 1.7 Text that stays as it is

- Score content, arrangement titles, track names, tag names, instrument names and set-list notes.
- Release notes, the handbook and the confirmation page the backend renders as HTML.
- CSS class names, element ids, data attributes, requisition topics, icon keys and log messages.
- Theme names (`Light+`, `Dark+`) and other product names.
- The `aria-labelledby` and id pairs the framework builds from strings.

## 2. Server error call sites

### 2.1 Numbers

| Measure | Count |
| --- | --- |
| `sendError` calls in `src/server` (excluding specs) | 208 |
| Distinct literal texts | 96 (89 on one line, 7 spanning two lines) |
| Distinct templated texts (interpolation in the message) | 10 |
| Additional `sendJson` answers carrying `error` | 5 |
| Existing string codes (`registrationDisabled`, `noPassword`, `unverified`, `mailMissing`) | 4 values, 7 sites |
| Numeric enum values sent as `code` (`ArchiveErrorCode` 13, `TagFilterProblem` 3) | 16 |
| Configuration, health and test-connection texts shown by the setup dialog | 11 |
| Confirmation-page texts rendered as HTML | 6 |

Per file: `AdminRoutes.ts` 56, `TagActions.ts` 38, `SetListRoutes.ts` 37, `ScoreRoutes.ts` 29, `AuthRoutes.ts` 28,
`Router.ts` 8, `StaticRoutes.ts` 7, `archive/ArchiveRoutes.ts` 5. The definition in `RequestContext.ts` is not a
call site.

### 2.2 Classification

| Class | Sites | Examples | Status today |
| --- | --- | --- | --- |
| Permission | ≈ 50 | `Forbidden`, `Only admins can change the group owner.`, `Only the owner of the score or an administrator can change its Demo tag.` | 403 |
| Missing or malformed parameter | ≈ 35 | `id required`, `scoreId and tagId required`, `Invalid type: x` | 400 |
| Not found | ≈ 20 | `Score not found`, `Tag not found`, `Set list not found`, `The list holds no such element.` | 404 |
| Conflict | ≈ 28 | duplicate names, `Score is locked by another user.`, `The set list was changed in the meantime.`, `Cannot delete the last admin user` | 409, partly 400 |
| Validation | ≈ 25 | `Please enter a valid email address.`, `A tag name must be valid Unicode.`, `A note may hold at most N characters.`, `Invalid colour index` | 400 |
| Authentication and session | ≈ 17 | `Authentication required.`, `Invalid email address or password`, `No refresh token`, `Too many attempts. Try again later.` | 401, 403, 429 |
| Installation state | ≈ 10 | `Registration is disabled on this installation.`, `mailMissing` texts, `Database not initialised.`, `Admin user already exists.` | 403, 500, 503 |
| Internal failure | ≈ 5 | `Internal server error.`, `Anonymous user not found`, `Database … failed: <detail>` | 500 |
| Archive format | 13 codes | `ArchiveErrorCode` members passed through from `ArchiveFormatError` | 400–422 |
| Tag filter | 3 codes | `TagFilterProblem` members with `problemMessage` | 409 |

Two patterns must change in phase 4 beyond the mechanical replacement:

1. **Details leaked to the client.** `Database overwrite failed: ${Router.summarizeError(e)}`,
   `Database initialisation failed: …`, `String(e)` as the message of `MissingArchive`, and `testConnection`'s
   `error: String(e)` pass raw exception text. They become a code; the detail goes to the log only.
2. **The message is ignored anyway.** `LoginDialog` shows `Invalid email address or password.` for every failed
   login, so "no password yet", "email not confirmed" and "rate limited" are indistinguishable to the user today.
   `AdminSetupDialog`, `BackendSetupDialog` and `SetListNameDialog` at least show `data.error`.

### 2.3 Codes that already exist

| Code | Sites | Consumed by |
| --- | --- | --- |
| `registrationDisabled` | `AuthRoutes.handleRegister` | nothing yet |
| `noPassword` | `AuthRoutes.handleLogin` | nothing yet |
| `unverified` | `AuthRoutes.handleLogin` | website auth client (`AuthFailure.Unverified`) |
| `mailMissing` | `AuthRoutes` (2), `AdminRoutes` (2) | website auth client (`AuthFailure.MailMissing`) |
| `ArchiveErrorCode.*` | `ArchiveRoutes` (4) | nothing yet |
| `TagFilterProblem.*` | `SetListRoutes`, `TagActions` | nothing yet (client shows the text) |

The website reads `unverified` and `mailMissing` by value and maps the HTTP status otherwise. Their spellings are
therefore fixed, and the archive and tag-filter enums move into `ApiErrorCode` as strings.

## 3. Proposed `ApiErrorCode`

### 3.1 Rules

- Members are PascalCase, values are lowerCamel strings and equal the member name with a lowercase first letter.
  The four released values keep their established spelling (`registrationDisabled`, `noPassword`, `unverified`,
  `mailMissing`).
- One code per reason the client may act on. Codes that differ only in the object they concern share a generic
  text: `nameRequired`, `nameInvalid`, `nameTooLong` serve score names, tag names and set-list names.
- Parameters carry data only: `{ name }`, `{ max }`, `{ tag }`, `{ group }`, `{ allowed }`, `{ keys }`, `{ engine }`.
  Anything that needs translation is a separate code.
- The HTTP status stays with the call site; the same code may appear with two statuses where the reason allows it
  (`mailMissing` 403 during registration, 503 during setup).
- An unexpected exception becomes `internal`; the exception text goes to the server log.

### 3.2 General and transport

| Code | Status | English text | Params |
| --- | --- | --- | --- |
| `forbidden` | 403 | You are not allowed to do that. | — |
| `authenticationRequired` | 401 | Please sign in first. | — |
| `internal` | 500 | The server could not complete the request. Try again later. | — |
| `missingAction` | 400 | The request does not name an action. | — |
| `unknownAction` | 404 | The server does not know this action. | — |
| `missingParameter` | 400 | The request is missing `{name}`. | `name` |
| `invalidParameter` | 400 | The value of `{name}` is not valid. | `name` |
| `invalidId` | 400 | `{name}` is not a valid identifier. | `name` |
| `noFieldsToUpdate` | 400 | There is nothing to change. | — |
| `nameRequired` | 400 | Enter a name. | — |
| `nameInvalid` | 400 | The name contains characters that are not allowed. | — |
| `nameTooLong` | 400 | The name may hold at most `{max}` characters. | `max` |

### 3.3 Sessions and accounts

| Code | Status | English text | Params |
| --- | --- | --- | --- |
| `missingCredentials` | 400 | Enter the email address and the password. | — |
| `invalidCredentials` | 401 | The email address or the password is not correct. | — |
| `noPassword` | 403 | This account has no password yet. Open the link in the invitation mail to choose one. | — |
| `unverified` | 403 | This email address is not confirmed yet. Open the link in the mail we sent you. | — |
| `tooManyAttempts` | 429 | Too many attempts. Wait a few minutes and try again. | — |
| `invalidEmail` | 400 | Enter a valid email address. | — |
| `passwordTooShort` | 400 | The password needs at least `{min}` characters. | `min` |
| `emailAlreadyRegistered` | 409 | That email address is already registered. | — |
| `emailAlreadyConfirmed` | 409 | That email address is already confirmed. | — |
| `confirmationMailFailed` | 502 | The confirmation mail could not be sent. Try again later. | — |
| `registrationDisabled` | 403 | Registration is disabled on this installation. | — |
| `mailMissing` | 403, 503 | This installation has no mail account. Add the mail settings to `backend-config.json` and restart the backend. | — |
| `adminAlreadyExists` | 403 | This installation already has an administrator account. | — |
| `missingGroupCredentials` | 400 | Enter the group name and the password. | — |
| `invalidGroupCredentials` | 401 | The group name or the password is not correct. | — |
| `sessionEnded` | 401 | The session has ended. Sign in again. | — |
| `accountMissing` | 404 | That account does not exist any more. | — |

### 3.4 Scores

| Code | Status | English text | Params |
| --- | --- | --- | --- |
| `scoreNotFound` | 404 | The score does not exist any more. | — |
| `scoreLocked` | 409 | Someone else is editing this score. Refresh and try again. | — |
| `scoreNotInSetList` | 404 | The score is not part of this set list. | — |
| `invalidToken` | 403 | This link is not valid any more. | — |

### 3.5 Tags

| Code | Status | English text | Params |
| --- | --- | --- | --- |
| `tagNotFound` | 404 | The tag does not exist any more. | — |
| `tagNameTaken` | 409 | A tag with that name already exists. | — |
| `instrumentTagNotDeletable` | 409 | Instrument tags cannot be deleted. | — |
| `instrumentTagNotAssignable` | 400 | Instrument tags follow the tracks of a score and cannot be assigned. | — |
| `tagInUse` | 409 | The score still uses the instrument of `{tag}`. | `tag` |
| `invalidTagCombination` | 400 | The tag combination is not valid. | — |
| `invalidColour` | 400 | The colour is not valid. | — |
| `unknownGroup` | 404 | The group does not exist. | — |
| `tagOwnerRequired` | 400 | A tag needs an owner. | — |
| `tagSingleOwner` | 400 | A tag can have only one owner. | — |
| `tagOwnerImmutable` | 409 | The owner of a tag cannot be changed. | — |
| `demoTagRestricted` | 403 | Only the owner of the score or an administrator can change its Demo tag. | — |
| `demoScoreStaysReadable` | 409 | This score is in the demo catalog, so everybody may read it. Remove its Demo tag to withdraw that. | — |
| `tagFilterMalformed` | 409 | The tag filter is not valid. | — |
| `tagFilterUnavailable` | 409 | The filter names a tag that no longer exists. | — |
| `tagFilterNotUsable` | 409 | The filter names a tag you cannot use. | — |

### 3.6 Set lists

| Code | Status | English text | Params |
| --- | --- | --- | --- |
| `setListNotFound` | 404 | The set list does not exist any more. | — |
| `setListNameTaken` | 409 | You already own a set list with that name. | — |
| `groupSetListNameTaken` | 409 | The group `{group}` already holds a set list with that name. | `group` |
| `worldGroupSetList` | 400 | A set list cannot be shared with the World group. | — |
| `setListChanged` | 409 | The set list was changed in the meantime. | — |
| `setListOrderMismatch` | 409 | The order must name exactly the entries the list shows to you. | — |
| `setListElementMissing` | 404 | The list holds no such element. | — |
| `entryNotInSetList` | 404 | The entry is not part of this set list. | — |
| `noteTooLong` | 400 | A note may hold at most `{max}` characters. | `max` |
| `unknownIcon` | 400 | The icon is not known. | — |

### 3.7 Groups and administration

| Code | Status | English text | Params |
| --- | --- | --- | --- |
| `groupNotFound` | 404 | The group does not exist any more. | — |
| `groupNameTaken` | 409 | A group with that name already exists. | — |
| `worldGroupImmutable` | 400 | The World group cannot be edited. | — |
| `adminsGroupNotDeletable` | 400 | The Admins group cannot be deleted. | — |
| `adminsGroupPassword` | 403 | A shared password cannot be set on the Admins group. | — |
| `groupOwnerChangeRequiresAdmin` | 403 | Only an administrator can change the group owner. | — |
| `lastAdminUser` | 400 | The last administrator cannot be removed. | — |

### 3.8 Uploads

| Code | Status | English text | Params |
| --- | --- | --- | --- |
| `expectedMultipart` | 400 | The upload is not a multipart request. | — |
| `missingMultipartBoundary` | 400 | The upload does not state its boundary. | — |
| `noFileUploaded` | 400 | The request carries no file. | — |
| `unsupportedImageType` | 400 | This file type is not allowed. Allowed: `{allowed}`. | `allowed` |
| `imageContentMismatch` | 400 | The file content does not match its extension. | — |

### 3.9 Setup, database and health

These codes do not travel through `sendError`. The health answer carries them in `configErrorCode`,
`configErrorParams`, `dbErrorCode` and `dbErrorParams` instead of the current text fields; `dbStatus` keeps its
existing string values.

| Code | English text | Params |
| --- | --- | --- |
| `databaseNotInitialised` | The database is not set up yet. | — |
| `databaseInitialisationFailed` | The database could not be set up. See the server log for details. | — |
| `databaseOverwriteFailed` | The database could not be replaced. See the server log for details. | — |
| `connectionTestFailed` | The connection test failed. Check your credentials and the server settings. | — |
| `configNotRead` | The configuration has not been read yet. | — |
| `configMissing` | No `backend-config.json` was found. | — |
| `configInvalidJson` | `backend-config.json` is not valid JSON. See the server log for details. | — |
| `configMissingDatabase` | The configuration is missing the database settings for `{keys}`. | `keys` |
| `configUnsupportedEngine` | The database engine `{engine}` is not supported. Use `mysql` or `mariadb`. | `engine` |
| `databaseUnreachable` | The database is not reachable. | — |
| `databaseSchemaIncomplete` | The database schema is incomplete. Rebuild it with Reset Database. | — |

### 3.10 Archives

The 13 members of `ArchiveErrorCode` move here with string values, same order, same meaning.

| Code | Status | English text |
| --- | --- | --- |
| `archiveInvalidJson` | 422 | The archive is not valid JSON. |
| `archiveUnsupportedFormat` | 422 | This file is not an Animada Score Book archive. |
| `archiveUnsupportedVersion` | 422 | The archive uses a format version this installation does not read. |
| `archiveInvalidManifest` | 422 | The archive manifest is missing or malformed. |
| `archiveChecksumMismatch` | 422 | A checksum in the archive does not match its content. |
| `archiveTooLarge` | 413 | The archive or one of its parts is too large. |
| `archiveMissing` | 400 | The request carries no archive. |
| `archiveInvalidSelection` | 400 | The selection is not valid. |
| `archiveInvalidMapping` | 400 | The destination mapping is not valid. |
| `archiveMissingPlan` | 400 | The request does not confirm a plan. |
| `archivePlanBlocked` | 409 | The plan has blocking conflicts and cannot be applied. |
| `archiveStalePlan` | 409 | The destination changed since the preview. Preview it again. |
| `archiveRestoreBusy` | 409 | Another restore is running. Try again when it has finished. |

The detailed archive diagnostics (`The selection is not an object.` and similar) stay in the exception text and the
log. `blockers` remains a data field of the plan-blocked answer.

### 3.11 Client-side failure codes

Client failures never come from the backend, but they use the same message catalog (ADR-0025). They belong in a
separate enum so `ApiErrorCode` stays the server's vocabulary:

| Code | English text |
| --- | --- |
| `networkUnreachable` | The server is not reachable. Check the connection and try again. |
| `requestTimeout` | The server did not answer in time. Try again. |
| `unreadableAnswer` | The server answered in an unreadable way. Try again. |
| `unexpectedStatus` | The server answered with an unexpected status. |

## 4. Mapping of the current texts

Every distinct `sendError` text and the code that replaces it. Texts that differ only in the object they name share
the generic code from 3.2.

| Current text | Code |
| --- | --- |
| `Forbidden` | `forbidden` |
| `Authentication required.` | `authenticationRequired` |
| `Internal server error.` | `internal` |
| `Missing action` | `missingAction` |
| `Unknown action` | `unknownAction` |
| `id required`, `Score id required`, `Set list id required`, `scoreId required`, `scoreId and tagId required`, `scoreId and token required`, `id and content required`, `id and scoreId required`, `id and entryId required`, `id and revision required`, `id, before and durationSeconds required`, `type and id required`, `order required`, `userId and groupId required`, `groupId required`, `entityType and entityId required` | `missingParameter` with the names of the missing fields |
| `Invalid type: x`, `Invalid entityType: x`, `sharedGroupIds must be a list of group ids` | `invalidParameter` with `name` |
| `Invalid admin id`, `Invalid owner id`, `Invalid group id`, `Invalid user id`, `Invalid instrumentId` | `invalidId` with `name` |
| `No fields to update` | `noFieldsToUpdate` |
| `Name required`, `Group name required` | `nameRequired` |
| `A tag name must be valid Unicode.`, `A set list name must be valid Unicode.`, `A score name must be valid Unicode.` | `nameInvalid` |
| `A tag name may hold at most N characters.`, `A set list name may hold at most N characters.`, `A score name may hold at most N characters.` | `nameTooLong` with `max` |
| `Email address and password required` | `missingCredentials` |
| `Invalid email address or password` | `invalidCredentials` |
| `This account has no password yet. …` | `noPassword` |
| `This email address is not confirmed yet. …` | `unverified` |
| `Too many attempts. Try again later.` | `tooManyAttempts` |
| `Please enter a valid email address.` | `invalidEmail` |
| `The password needs at least 6 characters.`, `Password must be at least 6 characters` | `passwordTooShort` with `min` |
| `That email address is already registered.` | `emailAlreadyRegistered` |
| `That email address is already confirmed.` | `emailAlreadyConfirmed` |
| `The confirmation mail could not be sent. Please try again later.` | `confirmationMailFailed` |
| `Registration is disabled on this installation.` | `registrationDisabled` |
| `Registration is not available: …`, `Finishing the installation needs a mail account. …`, `Creating an account needs a mail account. …`, `Sending a confirmation mail needs a mail account. …` | `mailMissing` |
| `Admin user already exists.` | `adminAlreadyExists` |
| `Group name and password required` | `missingGroupCredentials` |
| `Invalid group name or password` | `invalidGroupCredentials` |
| `No refresh token`, `Invalid or expired refresh token`, `User no longer exists` | `sessionEnded` |
| `That account does not exist any more.` | `accountMissing` |
| `Score not found` | `scoreNotFound` |
| `Score is locked by another user. Refresh and try again.` | `scoreLocked` |
| `The score is not part of this set list.` | `scoreNotInSetList` |
| `Invalid token` | `invalidToken` |
| `Tag not found` | `tagNotFound` |
| `A tag with that name already exists.` | `tagNameTaken` |
| `Instrument tags cannot be deleted.` | `instrumentTagNotDeletable` |
| `Instrument tags follow the tracks of a score and cannot be assigned.` | `instrumentTagNotAssignable` |
| `The score still uses the instrument of "x".` | `tagInUse` with `tag` |
| `Invalid tag combination` | `invalidTagCombination` |
| `Invalid colour index` | `invalidColour` |
| `Unknown group` | `unknownGroup` |
| `A tag needs an owner` | `tagOwnerRequired` |
| `A tag has a single owner` | `tagSingleOwner` |
| `The owner of this tag cannot be changed.` | `tagOwnerImmutable` |
| `Only the owner of the score or an administrator can change its Demo tag.` | `demoTagRestricted` |
| `This score is in the demo catalog, so everybody may read it. …` | `demoScoreStaysReadable` |
| `The tag filter is not valid.` | `tagFilterMalformed` |
| `The filter names a tag that no longer exists.`, `The filter names tags that are not available.` | `tagFilterUnavailable` |
| `The filter names a tag you cannot use.` | `tagFilterNotUsable` |
| `Set list not found` | `setListNotFound` |
| `You already own a set list with that name.` | `setListNameTaken` |
| `The group "x" already holds a set list with that name.` | `groupSetListNameTaken` with `group` |
| `A set list cannot be shared with the World group.` | `worldGroupSetList` |
| `The set list was changed in the meantime.` | `setListChanged` |
| `The order must name exactly the entries the list shows to you.` | `setListOrderMismatch` |
| `The list holds no such element.` | `setListElementMissing` |
| `The entry is not part of this set list.` | `entryNotInSetList` |
| `A note may hold at most N characters.` | `noteTooLong` with `max` |
| `Unknown icon.` | `unknownIcon` |
| `Group not found` | `groupNotFound` |
| `Group name already exists` | `groupNameTaken` |
| `The World group cannot be edited.` | `worldGroupImmutable` |
| `The Admins group cannot be deleted.` | `adminsGroupNotDeletable` |
| `Cannot set a shared password on the Admins group.` | `adminsGroupPassword` |
| `Only admins can change the group owner.` | `groupOwnerChangeRequiresAdmin` |
| `Cannot delete the last admin user`, `Cannot remove the last admin user.` | `lastAdminUser` |
| `Expected multipart/form-data` | `expectedMultipart` |
| `Missing boundary in multipart request` | `missingMultipartBoundary` |
| `No file uploaded` | `noFileUploaded` |
| `Invalid file type. Allowed: jpg, jpeg, png, webp` | `unsupportedImageType` with `allowed` |
| `File content does not match its extension.` | `imageContentMismatch` |
| `Database not initialised.` | `databaseNotInitialised` |
| `Database initialisation failed: …` | `databaseInitialisationFailed` |
| `Database overwrite failed: …` | `databaseOverwriteFailed` |
| `Connection test failed. Check your credentials.`, `Connection failed.`, `String(e)` from the test connection | `connectionTestFailed` |
| `Anonymous user not found` | `internal` |
| `The request does not confirm a plan.` | `archiveMissingPlan` |
| `The request carries no archive.` | `archiveMissing` |
| `ArchiveFormatError.message` | the `archive*` code of the exception |
| `The configuration has not been read yet.` | `configNotRead` |
| `No backend-config.json found.` | `configMissing` |
| `backend-config.json is not valid JSON (…)` | `configInvalidJson` |
| `Missing database settings: host, port, …` | `configMissingDatabase` with `keys` |
| `The database engine "x" is not supported. Use "mysql" or "mariadb".` | `configUnsupportedEngine` with `engine` |
| `Database unreachable: …` | `databaseUnreachable` |
| `The database schema is incomplete. Use Reset Database to rebuild it.` | `databaseSchemaIncomplete` |

## 5. Consequences for the later phases

1. **Phase 2** builds the catalogs from section 3 and the shell texts; placeholder and plural syntax comes first,
   because section 1.6 shows how common both are. The first slice (login, settings, one server error) touches
   `LoginDialog`, `SettingsDialog`, the `mailMissing` path and `AppStorage`.
2. **Phase 3** replaces the notification topics: `showInfo`, `showWarning`, `showError` take a catalog key and
   parameters instead of a sentence. The same change reaches `ErrorBoundary`, `main.tsx` and the editor warnings.
3. **Phase 4** changes `sendError(res, code, status, params?)`, folds the two numeric enums in, and keeps an English
   `error` field for one release, rendered from the catalog.
4. **Phase 5** maps the codes in the website's auth client. It already branches on `unverified` and `mailMissing`;
   those two values are frozen.
5. **Phase 6** edits the three translations against the finished English catalog and checks the layout in the
   dialogs named in 1.1, which hold the longest strings.
6. **Phase 7** gives the catalogs their own spell check. `cspell.json` gains an `overrides` block for
   `src/i18n/catalogs/*.ts` that adds the German and Portuguese dictionaries and words, so only those files are
   checked in those languages while the project dictionary stays English. The `cspell: disable` headers in the
   catalogs go away with it.
7. **Phase 8** adds a test that every `ApiErrorCode` and every catalog key exists in English, that no `sendError`
   call passes a literal text, and that the website's known-code list is a subset of the enum.

## 6. Open points

- **Server-rendered confirmation page.** It is out of scope for translation, but it shows six outcome sentences.
  They map to `emailAlreadyRegistered`, `adminAlreadyExists` and four new codes (`confirmationUnknown`,
  `confirmationAccountGone`, `confirmationRegistrationIncomplete`, `confirmationInstallationIncomplete`). Decide in
  phase 4 whether the enum carries them or the page keeps its own English.
- **Notification history.** Entries are stored as finished text. If the language switches while the app runs, old
  entries either keep their language or have to store key plus parameters. The second is preferable and cheap while
  the topic signature changes anyway.
- **Instrument names and tags.** They stay as authored. Only the surrounding labels ("Instrument", "Tag") translate.
- **German and Portuguese lengths.** The longest strings today sit in `ArchiveDialog`, `App.tsx`,
  `UserGroupEditor` and the track-edit tooltips. They set the layout budget for phase 6.

## 7. Implementation

Phase 2 built the layer and its first slice. Phase 3 then moved the whole interface onto catalog keys: the notices,
the editor toolbars, the library, set lists and tags, the administration, the setup and archive dialogs, the shell
(`App.tsx`, header, footer, error boundary, `main.tsx`), the print preview and the dialog composites. Phase 6
translated Portuguese and Brazilian Portuguese completely, so all four catalogs are `Record<MessageKey, MessageValue>`
and a new English key without a translation does not compile. Phase 7 gave the three translated catalogs their own
spell check, and phase 8 pinned the acceptance in tests. Only the animation diagnostics overlay and the server's own
texts still hold English literals.

| Part | Where |
| --- | --- |
| Supported languages, tag matching, endonyms | `src/i18n/Language.ts` |
| Plural forms and placeholder filling | `src/i18n/types.ts` |
| Active language, catalog lookup, `lang` attribute | `src/i18n/Messages.ts` |
| English catalog, the source of the keys | `src/i18n/catalogs/en.ts` |
| German, Portuguese, Brazilian Portuguese catalogs | `src/i18n/catalogs/de.ts`, `pt.ts`, `pt-BR.ts` |
| Spell check of those three catalogs | `cspell.json`, `catalogs/*.words.txt` |
| Shared error codes | `src/core/types/api.ts` |

- `IUISettings.language` sits next to `theme` and is stored per browser. Missing means "the browser's choice".
- The Settings dialog sends the pick through `settingsChanged` while the dialog is open, so the switch is immediate
  and a Cancel restores the previous language. The App applies it through `Messages.setLanguage` and re-renders the
  tree once when the effective language changed.
- `main.tsx` sets the browser language before the first paint; the stored preference follows once the session mode
  is known, like the theme.
- The first translated slice is the login dialog, the settings dialog and the `invalidCredentials` error, which the
  backend now states as a code.
- Numbers and dates are written through `Messages.number` and `Messages.date`, which use the active language as the
  `Intl` locale, so a format follows the switch as the sentences do.
- A catalog entry may hold `{ one, other }` for a count. The plural form is chosen with `Intl.PluralRules` for the
  language the entry comes from, which is the active one unless the key fell back to English. Lineups, counts of
  scores, tags and groups, the archive plan and the print overflow warnings use it.
- `cspell.json` imports `@cspell/dict-de-de`, `@cspell/dict-pt-br` and `@cspell/dict-pt-pt` and gives `de.ts`, `pt.ts`
  and `pt-BR.ts` an override that adds the matching language. English stays in the list, because the keys and the
  comments of a catalog are English. The dictionary packages are dev dependencies, so the check runs offline; the
  catalogs themselves carry no `cspell: disable` header any more.
- A word the language dictionary lacks goes into the word list next to the catalog: `de.words.txt`, `pt.words.txt` or
  `pt-BR.words.txt`. Each list applies to its own catalog only, because the override names it, and the editor writes an
  added word straight into it. A leading `!` forbids a spelling instead of accepting it. The lists are left out of the
  check through `ignorePaths`, as they hold nothing but words.
- The acceptance tests pin the contract. `tests/server/error-codes.spec.ts` reads every server source and fails on a
  `sendError` call that states a literal text, `tests/server/request-context.spec.ts` checks the answer of every code
  (`code`, the transitional English `error`, the echoed `params`, status 400 by default), and `resolveMessage` holds the
  English fallback for a key a catalog leaves out. All catalogs are complete by type, so only a direct call reaches that
  branch. The codes the website's auth client branches on live in the other repository and are compared by hand: they
  are all members of `ApiErrorCode`, so that list is a subset of the enum.
- The visual pass ran for all four languages over the shell, the settings dialog and the archive dialog, the surfaces
  with the longest strings, and its screenshots show no clipped label. `tests/e2e/language-layout.spec.ts` keeps that
  checked: the stored preference applies after a reload, the settings title, the footer counter, the menu entry and the
  archive title of that language are on screen, and the header may not clip its save chip.
- A comparison of the visible English and German texts, plus a scan of the sources for literals, found the texts that
  had never reached a catalog: the bar counter of the footer, the arrangement statistics, the default name of an imported
  score, the theme option "Auto", the import title, the score card badges and their tooltips, the set-list tooltip of a
  card, the default caption of a dropdown, the default title of a confirmation, the password length message and the two
  share-link failures. All of them read from the catalog now.
- The same pass found a layout fault: a long title and long statistics pushed the save chip out of the header, which
  clipped it in German and Portuguese. The identity row now takes the width of its column, so the title and the
  statistics ellipsize before the chip loses a pixel.

