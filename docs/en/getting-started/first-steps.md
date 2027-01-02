# Your First Session

This chapter takes you from the first start to a score that plays and saves.

## Reaching the Application

Open the address your administrator gave you, for example `https://scores.example.org/`. The backend serves the application, the music fonts, and the sound samples from the same address, so nothing else has to be installed.

During development the frontend runs separately at `https://localhost:5173`; [Development Setup](../development/setup.md) describes that setup.

On a fresh installation the application asks for the database connection first and then for the first administrator account, before the application opens. [Installing Animada Score Book](../administration/installation.md) walks through both.

Without a session the application opens in demo mode: no dialog stands between loading and the score. The header offers the curated catalog instead of the score library, and every change stays in this browser. [Demo Mode](overview.md#demo-mode) describes what a demo can and cannot do.

If the backend cannot be reached, the application shows a connection dialog with a retry counter instead of the score. [Troubleshooting and Known Limitations](../troubleshooting.md) explains what to check.

## Signing In

`Sign In` in the header leaves for the `login` page of the site that handed the application over, and signing out returns there as well. An installation without such a site keeps the built-in dialog instead.

That dialog has two tabs and two actions:

- **User** takes an `Email` address and a `Password` for a confirmed personal account.
- **Group** takes a group from a dropdown and that group's password. Use it when several people share one login.
- **`Log In`** confirms either form.
- **`Demo`** closes the dialog and continues in the demo, without a session of its own. A mandatory dialog, which an installation without a site shows after a session ended, offers only `Log In`.

![The Sign In dialog on the User tab](../../images/en/getting-started/login.png)

*The `Sign In` dialog: the `User` and `Group` tabs, `Email` and `Password`, and `Demo` beside `Log In`.*

Your session stays open while you work, and the backend renews it in the background. This renewal uses a secure cookie, which is why the installation has to be reachable over HTTPS; see [Security Notes](../administration/security.md).

To end the session, open the user menu in the header and choose `Sign Out`.

New accounts must confirm their email address before signing in. An administrator-created account chooses its
password on the invitation page. If a link has expired, ask the administrator to send verification again.

## Opening a Score

1. Press `Score Library` in the header to open `Scores and Repertoires`.
2. Choose `All Scores` or a set list, narrow the cards by tags or title text, then click a score title to open it.
   Card actions include `Copy Score URL`, `Remove Score` and `Group Access` where permitted.
3. The header shows the path (`Score Library › <title>`) together with the score's name and performance statistics.
   Closing the library returns focus to the score, so `Space` starts playback right away.

A demo has no library. The same place in the header holds the `Demo Scores` dropdown with the curated catalog, and picking a song there replaces the current demo score.

A shared link opens the same score directly. Such links look like `https://<host>/?score=<id>`, and both the direct link and the library need read access to the score.

## Playing the Score

The playback bar controls the transport:

- Rewind, play, and stop. `Space` toggles playback while the button is visible and no other control has the key.
  Stopping keeps the position so `Play` resumes there; rewind returns to the start.
- Tempo in BPM, using `-` and `+`. A star next to the value means the playback tempo differs from the tempo stored in
  the score; enter edit mode to keep the change.
- `Loop playback`, `Metronome`, `Count-in`, and the master volume. Narrow layouts fold these into the `More playback
  controls` menu. The metronome sound and volume are under `Settings` → `Metronome`.

The [Playback and Practice](../using/playback.md) chapter covers the mixer, selected bars, the playhead, and the
metronome settings.

## Switching between Grid and Staff View

The mode bar near the score switches its presentation:

- `Grid` shows the note grid, tooltip `Show the score as a note grid (G)`.
- `Staff` shows the staff notation, tooltip `Show the score as staff notation (S)`.

Pressing `G` or `S` does the same, as long as the focus is not in a text field. The chosen view is remembered in your browser and is restored the next time you open the application.

## Zoom and Zen Mode

The footer holds the zoom buttons and the Zen mode toggle:

- `Zoom out` and `Zoom in` change the track viewer zoom in 10 % steps between 50 % and 150 %. The same value is
  available as `Track viewer zoom` in the settings, together with a `Reset` button.
- `Enter Zen mode` hides the surrounding controls so that only the score remains, and the same button then reads `Exit
  Zen mode`. The [Reading a Score](../using/presentation.md) chapter describes what else changes.

## Interface Language

`Settings` → `Language` switches the interface between English, Deutsch, Português and Português (Brasil). The default
`Automatic (…)` follows the browser. The change applies at once and is remembered in this browser; [Reading a
Score](../using/presentation.md#interface-language) describes the details. The handbook itself stays English and German
and quotes the English labels.

## Saving Your Work

A badge next to the score title tells you where the score stands:

| Badge             | Meaning                                                  |
| ----------------- | -------------------------------------------------------- |
| `Unchanged`       | The score was loaded and has not been edited since.      |
| `Unsaved changes` | The score differs from the version stored on the server. |
| `Saved`           | The score was saved during this session.                 |

`Save Score` in the header writes the score to the backend and is enabled while there are unsaved changes. In edit mode, `Ctrl+S` or `Cmd+S` does the same. Leaving edit mode saves first when a session is active and keeps you in edit mode if the save fails. Without a signed-in account, `Save Score` reports `Sign in to save this score.`, and the edits stay in the browser copy.

Two independent things happen here:

- **The browser keeps a copy** of the score you are working on, so a reload does not discard your work.
- **The server keeps the score** only after a save, and only if you have write access to it. A save without write access
  fails, and the application reports it.

If you try to leave the page with unsaved changes, the application asks whether to save them first.

## Where the Controls Are

| Area         | Contents                                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| Header       | `Score Library`, `New Score`, `Edit Mode`, `Share score`, `Print`, `Export`, `Save Score`, undo and redo, `Settings`, user menu |
| Playback bar | Rewind, play and stop, tempo, loop, metronome, count-in, master volume                                                              |
| Mode bar     | `Grid` and `Staff`                                                                                               |
| Footer       | Bar navigator (`Bar 5 of 32`), zoom, Zen mode, the documentation button of combined builds, version button with the release notes, notification center |

## Next Steps

- [The Score Library](../using/score-library.md) explains tags, set lists, new scores, imports and sharing.
- [Reading a Score](../using/presentation.md) explains the two views, music fonts, and themes.
- [Editing in the Staff View](../using/staff-editing.md) starts with note entry.
