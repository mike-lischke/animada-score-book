# The Score Library

The Score Library opens a collection of score cards in the `Scores and Repertoires` dialog. Use tags and title search
to find a piece, or select a set list to see a concert's running order. There is no folder tree.

## Opening the Library

Press `Score Library` in the header. The current score stays loaded behind the modal dialog. `Escape`, the close
button or a click on the backdrop closes it. Each opening reads the collection once from the backend; narrowing the
filter, searching titles and switching set lists then work on that answer, so the cards keep their position and no
interaction waits for a request.

![The Scores and Repertoires dialog with the filter field, the set list chips and the first score cards](../../images/en/library/collection.png)

*The collection over the open score: the filter field with the score count, `Active set list` with `All Scores`, and
the score cards; the first card has its `Lineup` expanded.*

## Browsing Score Cards

Each card shows the title, tags, permission indicators and read-only badges for tempo, meter, bar count and duration.
Durations up to one minute use seconds; longer durations use `m:ss min`.
`Lineup` expands the instruments and their individual voices; repeated instruments remain separate tracks.
Click the title to open the score and close the collection.

The card actions include `Edit Tags`, `Copy Score URL`, `Group Access` and `Remove Score`, where permitted.
Read-only access never becomes write access merely because a button is visible. The dialog header stays in place while
the card list scrolls.

On a phone the dialog fills the screen and the cards stack in one column. Long titles are shortened so the card
actions stay reachable.

![The collection on a phone with stacked score cards](../../images/en/library/mobile-collection.png)

*The collection on a phone: the set list chips scroll sideways, and each card keeps its actions next to the title.*

## Filtering with Tags and Titles

Pick existing tags in the filter field and type text to search titles. Every condition within one row must match:
two tags and a title fragment mean **tag A AND tag B AND title contains the text**.
`Add a further tag group` adds an alternative row. The rows are combined with **OR**.
For example, one row with Caixa and another with Repinique finds scores with either instrument.

![Two filter rows: Carnival and Caixa in the first, Beginner in the second](../../images/en/library/tag-filter.png)

*Two tag groups: scores tagged both `Carnival` and `Caixa`, or scores tagged `Beginner`. `Reset` clears both rows.*

`Reset` clears the manual filter. While a set list is selected, the manual filter narrows that list rather than
switching back to all scores. An unavailable or refused tag produces an explicit message instead of silently
returning a wider result; remove it or choose `Reset filter`.

## Assigning Tags

Use `Edit Tags` on a score card to add existing tags or remove assignments. Instrument tags are maintained
automatically from the score's instrumentation. The picker only offers tags the signed-in user may use; identical
names are distinguished by their owner scope.

Tags and score permissions are independent. Sharing a tag does not make its scores readable, and being able to read
a score does not reveal private tags. Creating tags is administrator-only; the card and filter pickers select existing
tags, not new ones.

The built-in `Demo` tag is a publication action: only the score owner or an administrator may add or remove it.
Adding it also grants `World` read access and puts the score in the demo catalog. Removing it removes that World
grant, including one that existed before publication; other group grants stay unchanged. While the tag is present,
the permission editor cannot remove World access independently.

## Managing Tags and Their Owners

Every tag belongs to exactly one owner: a group or a single account. The members and the administrator of the owning
group may use the tag, and a personal tag is usable by its account. Further groups can be given the tag read-only. The
built-in instrument tags and `Demo` belong to `Admins` and are shared with `World`, which is why every signed-in account
can use them.

The user menu entry `Tags` opens the `Tags` dialog. Administrators see it always; another account sees it when it may
change at least one tag, for example as a member or the administrator of the group that owns it. The dialog lists the
`Tag vocabulary` and, below it, the `System tags` the backend maintains, which are the instrument tags and `Demo`. Each
row shows the tag's colour, its owner, how many scores you can read carry it, and, for a tag you may change, the groups
it is shared with.

![The Tags dialog with the tag vocabulary above the system tags](../../images/en/tags/tag-manager.png)

*The `Tags` dialog: the tag vocabulary shows owner, score count and sharing; the system tags are maintained by the
backend.*

`Add tag` opens a form with these fields:

| Field         | Meaning                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| `Name`        | The tag's text; it has to be unique within the owner scope and may hold at most 64 characters                |
| `Colour`      | One of the fixed palette colours the score cards use for the tag's badge                                    |
| `Owner`       | `Private (you)` or a group. Only administrators can change it                                               |
| `Shared with` | Further groups that may use the tag read-only; the owning group inherits every right and is not listed here |

![The Edit tag form with name, colour, owner and shared groups](../../images/en/tags/tag-form.png)

*`Edit tag` in the form: the owner group and the groups the tag is shared with.*

Only administrators create tags, and a new tag starts in the account of the administrator who creates it unless the
form names a group. Only an administrator may move a tag to another owner. The owner of a tag's scope, the members and
administrator of its owning group, and for a personal tag the account itself may rename, recolour and delete it. A share
never grants that right.

Deleting a tag removes it and every assignment on scores. An instrument tag cannot be deleted, and the `Demo` tag keeps
the owner it has. The tag of a set list belongs to the account that created the list; deleting that tag deletes the
list as well. A tag's audience changes only through sharing, and sharing never makes the tagged scores readable.

When an installation is upgraded to 3.1.0, tags that carried no owner move to the `Admins` group; a name the group
already holds keeps its tag, and the duplicate's assignments move over.

## Set Lists and Running Order

`Active set list` starts with `All Scores` and lists the set lists you may read, with their readable score counts.
Selecting a list shows its shared running order and any pauses or announcements between scores.

![The Summer Concert set list with an announcement before the first score](../../images/en/library/set-list.png)

*`Summer Concert` selected: the running order starts with an announcement, and a score can carry a description such
as the call that starts the groove.*

Administrators can create a list with `Add set list`. Its dedicated tag determines membership: assigning that tag
adds a score; removing it takes the score out. No copy of the score is created.
Owners and administrators may edit, rename, delete and share the list. The key button beside the list name opens
`Group Access`, where groups can be dragged into `Read` to share the list; sharing is read-only, never public through
`World`, and grants no access to the member scores themselves.

![The set-list editor with the Group Access popover open](../../images/en/library/set-list-permissions.png)

*`Group Access` in the set-list editor: groups in `Read` may select the list.*

To prepare a running order:

1. Select the list and press `Edit`.
2. Tick score cards on the left to add or remove members.
3. Arrange the entries in the editor using its move controls or drag-and-drop.
4. Add descriptions or icons to scores, and insert elements for announcements, breaks or instrument changes.
   Elements can carry a duration entered in minutes.
5. Leave editing with the same switch. Choose `Save Changes`, `Ignore Changes` or `Stay in Edit Mode`.

![The set list editor with score cards on the left and the running order on the right](../../images/en/library/set-list-editor.png)

*Editing `Summer Concert`: ticked cards on the left are members; on the right the running order with move and remove
buttons, `Edit` for descriptions, and `Insert element` to drag in an announcement or a break.*

![The confirmation asking whether to save the set list before leaving edit mode](../../images/en/library/set-list-save-prompt.png)

*Leaving edit mode with unsaved changes asks what to do with them.*

Unsaved changes remain drafts until saved. If another session changed the list, the backend refuses a stale update
instead of overwriting the newer order. Unreadable scores are not disclosed to readers and retain their saved slots;
new members are appended deterministically.

## Creating a Score

`New Score` in the header opens the `New Song` dialog:

| Field            | Meaning                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------- |
| `Title`          | The score's name; the placeholder is `Untitled Arrangement`                              |
| `Time Signature` | `4/4`, `6/8`, `5/4`, or `7/8`                                                            |
| `Bars`           | The number of bars the new score starts with                                             |
| `Tempo (BPM)`    | The tempo stored in the score                                                            |
| `Instruments`    | One entry per instrument; `Select All` and `Unselect All` help; at least one is required |

The dialog remembers the time signature, tempo, bar count, and instrument selection per browser. `Create` starts the new score in edit mode.

![The New Song dialog with three instruments selected](../../images/en/library/new-score.png)

*`New Song` with `Tamborim`, `Repinique`, and `Caixa` selected; `Create` starts the score, `Cancel` leaves the current one untouched.*

A new score exists only in your browser at this point. The first `Save Score` creates its entry in the collection.
Creating from the collection can carry the active filter's tags into the new score where assignment is permitted.

`New Score` is disabled while edit mode is active, because leaving edit mode is what saves and unlocks the current score.

## Importing a Score

`Import Score` in the collection asks for a `Score URL`. It accepts a BananaDrum share link and can pre-fill the URL
from the clipboard. The new score uses the link's `t` title, or `Imported Score` without one. The collection refreshes
after import; the import does not change the server identity of the score already open in the editor.

![The Import Score dialog with a BananaDrum link](../../images/en/library/import-score.png)

*`Import Score` with a BananaDrum link in `Score URL`; `OK` imports it into the collection.*

BananaDrum can store a subdivision over all the notes of an earlier subdivision. The importer resolves the replaced
layer to the same rhythm rather than inventing a nested subdivision. Empty pulses after subdivisions keep their
correct rest durations. Previously imported scores are not repaired automatically; import the source URL again.

## Sharing a Score

`Copy Score URL` in a score's menu copies a link of the form `https://<host>/?score=<id>` and confirms it with `Score URL copied to clipboard.` The link opens the score directly; whether the recipient can open it depends on the permissions described below.

The icon-only `Share score` button in the header, left of `Print` (and in the compact overflow menu), copies the same link for the loaded score.

## Renaming and Removing Scores

Rename a score through its title in edit mode. `Remove Score` deletes it after confirmation and cannot be undone.
Take a [content archive or database backup](../administration/backup-restore-upgrades.md) if you need an editable
copy later; a PDF or MP3 preserves the output, not the editable arrangement.
Deleting a set list removes the list, not its scores.

## Permission Indicators

The indicator next to a name shows only exceptional states:

| Indicator        | Meaning                                                |
| ---------------- | ------------------------------------------------------ |
| `Read-only` mark | You may open and play the entry but not change it      |
| Globe            | The entry is in the `World` group and therefore public |
| none             | You may write the entry and it is not public           |

Owners and administrators get a `Group Access` tooltip on the indicator and can click it to open the permission editor. The indicator can be turned off with the `Show permission indicator` setting.

## The Group Access Editor

`Group Access` on a card opens the editor for that score:

- The header names the owner.
- `Read` and `Write` list the groups that hold that access; each chip can be removed again.
- `Groups` lists the remaining groups. Drag a group onto `Read` or `Write` to grant access.
- `Write` always includes read access, and the editor keeps the `World` group read-only.

![The Group Access editor with World in Read](../../images/en/library/group-access.png)

*`Read` holds `World`, `Write` is still empty, and the remaining groups wait on the right to be dragged in.*

[Users, Groups and Permissions](../administration/users-groups-permissions.md) explains the underlying model, group passwords, and the `Admins` and `World` groups.

## Changing Permissions in Bulk

Administrators can change several scores at once. The key button in the collection header, labelled `Change permissions for multiple scores`, puts a checkbox on every card and opens a bar with `Select all`, `Clear selection` and `Edit permissions`. The dialog offers the zones `Read`, `Write` and `Remove access` beside the `Groups` pool: drag groups into the zones as for one score. Only the access set there changes; other group access of the selected scores stays as it is. The result reports how many scores were updated, and a partial failure names how many could not be changed.

![The score library with two cards selected for a bulk permission change](../../images/en/library/bulk-permissions.png)

*Bulk permission mode: the bar offers `Select all`, `Clear selection` and `Edit permissions`.*

![The bulk permission dialog with Read, Write and Remove access](../../images/en/library/bulk-permission-dialog.png)

*The bulk dialog applies only the group access set in its `Read`, `Write` and `Remove access` zones.*

## Who May Do What

The backend decides, not the browser:

- **Read access** lets you open, play, print, and export a score, and it is enough to edit it in this browser.
- **Write access** is required to save or remove an existing score. Creation and import require a signed-in session.
- **Ownership** adds the `Group Access` editor.
- **Administrators** may manage and remove every entry and every permission.
- **Callers without a session** see every entry in the `World` group and nothing else. They have no library at all: the header of a demo offers the curated catalog instead, and only a direct `?score=<id>` link reaches a score that `World` grants.

Editing needs no write access: without a signed-in account you can open edit mode on any score you can read, and the changes stay in this browser. `Save Score` then reports `Sign in to save this score.` A signed-in account without write access is refused when it tries to enter edit mode, with `You do not have permission to edit this score.`

## Score Locks

Entering edit mode locks the score on the backend, so two editors do not overwrite each other silently:

- If someone else holds the lock, edit mode does not start and the application reports `Score is being edited by <user>
  (since <date and time>)`.
- Locks expire after 30 minutes and are released when the score is saved or when you leave edit mode.
- A lock is a courtesy, not a guarantee: the last save wins. The [Security Notes](../administration/security.md) list
  this and the other limitations.

If a score was removed on the backend while you have it open, saving recreates it as a new entry.

## Related Chapters

- [Your First Session](../getting-started/first-steps.md) shows the whole path from signing in to saving.
- [Users, Groups and Permissions](../administration/users-groups-permissions.md) explains groups and access rules.
- [Reading a Score](presentation.md) covers the views the library opens scores in.
