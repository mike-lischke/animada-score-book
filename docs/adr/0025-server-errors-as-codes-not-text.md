# ADR-0025: Report server errors as codes with parameters, never as free text

- Status: accepted
- Date: 2026-12-10
- Related: issue #39, ADR-0004, `docs/design/localization-contract.md`, `src/server/RequestContext.ts`,
  `src/server/archive/ArchiveFormatError.ts`, `src/core/ScoreBookDataModel.ts`
- Relevant when: API errors, `sendError`, validation results, error messages in the UI, localization, website
  auth client, new backend actions

## Context

The interface becomes translatable (en, de, pt, pt-BR) and switches its language immediately. The backend answers
errors with English sentences in `error`; the app and the website show them verbatim. A server text cannot follow the
language the client has chosen, and internal exception texts can reach the user. A few actions already send a
machine-readable `code` (`registrationDisabled`, `ArchiveErrorCode`), but inconsistently and partly as numbers.

## Decision

We will let the backend report every API error as a code from one shared, string-valued `ApiErrorCode` enum, plus
named parameters for variable data. The client owns all user-facing wording and renders a code through its message
catalog in the current language.

Wire shape: `{ code, params?, issues?: [{ code, params? }] }`. `issues` carries several validation results at once.

## Invariants

- No backend action sends user-facing text; `sendError` takes a code and parameters, not a message.
- Code values are strings and never change once released; a removed code is not reused. Released values keep their
  spelling; the website reads `unverified` and `mailMissing` by value.
- Parameters carry data only (names, numbers, ids). Anything that needs translation is itself sent as a code.
- An unexpected failure becomes `ApiErrorCode.Internal`; its details go to the server log only.
- The English catalog covers every code (`Record<ApiErrorCode, string>`); other languages may omit entries and fall
  back to English.
- Client-side failures (network, timeout, unreadable answer) use the same catalog.
- Server logs stay English and are independent of any client language.

## Alternatives considered

| Option | Why not / why chosen |
|---|---|
| Codes plus parameters, text on the client | Chosen: one place for language, type-checked coverage, no leaked internals. |
| Server translates via `Accept-Language` | Rejected: second catalog, server must know the client's choice, immediate switching breaks. |
| Numeric codes as in `ArchiveErrorCode` | Rejected for the wire: reordering silently changes meaning, unreadable in logs and network traces. |
| Positional placeholders (`<arg2>`) | Rejected: translations reorder words; named placeholders stay unambiguous. |

## Consequences

- Positive: errors follow the selected language; one catalog per language; missing texts fail the type check.
- Trade-off: every new backend error needs a catalog entry; the website must translate the codes it shows.
- Transition: for one release the backend still sends `error`, rendered from the English catalog, so older clients
  keep working. `ArchiveErrorCode` moves into `ApiErrorCode` with string values.
- Follow-up / verification: a test asserts that every `ApiErrorCode` has an English text; a backend test asserts that
  error responses carry a known code and no free text beyond the transitional `error`.
