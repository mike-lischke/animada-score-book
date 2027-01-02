# Users, Groups and Permissions

Accounts decide who may read and change a score. `Users & Groups` is reachable from the header's overflow menu.
Non-administrators see `My Groups`, without the `Users` section, and may change only groups they administer.

## The First Administrator

The first administrator is created right after the database has been initialized, in the `Finish Installation` dialog:

- `Admin User`: `Email`, `Password`, `Confirm`, and `Display Name`.
- `Initial Group`: a `Group Name` for the group that new users can be assigned to.

Submission sends a confirmation email. Open its link, then choose `Reload page` in the waiting panel.
The confirmed account becomes a member of `Admins`, which grants administrative rights.
`Resend link` requests a fresh link if necessary. SMTP is required even for the first administrator.
[Installing Animada Score Book](installation.md) describes this setup.

## Users

The dialog has separate `Users` and `Groups` sections with counts, not tabs. User rows show initials, display name,
email address and status badges. `admin` marks members of `Admins`; `pending` marks an unconfirmed address.
Use `Add user` to create an account or `Edit user` to change one.

The `Edit` dialog holds:

| Field              | Rules                                                           |
| ------------------ | --------------------------------------------------------------- |
| `Email`            | A valid, unique email address                                  |
| `Display Name`     | Shown in the interface; defaults to the email address            |
| `New Password`     | Editing only; at least 6 characters, or empty to keep the current password |
| `Group Membership` | Any number of groups, entered as chips with autocompletion      |

![The Add User dialog with email, display name and one group](../../images/en/administration/user-form.png)

*`Add User` without a password field: the invitation mail asks the new user to choose one.*

Creation supplies no password. The invitation email leads to the backend's `Choose your password` page, where
the recipient chooses a password of at least six characters and confirms the address. No separate website is needed.
Until then the account cannot sign in.

![The Choose your password page of the backend](../../images/en/administration/invitation.png)

*The page the invitation link opens: `Password`, `Repeat the password` and `Save password and continue`.*

Pending rows offer `Resend verification email` instead of a password reset. Confirmed accounts offer `Reset password`,
which opens `Reset Password` with `New Password` and `Set Password`.
Deleting an account removes it and its memberships; the last member of `Admins` cannot be deleted.

![The Users & Groups dialog with the Users and Groups sections](../../images/en/administration/users.png)

*`Users & Groups`: each user row shows initials, name and address, the `admin` or `Pending verification` badge, and
the actions edit, reset password or resend verification, and delete.*

## Groups

The `Groups` section shows group names, administrator status and a lock icon when a shared password is set.
`Add group`, `Edit Group` and `Delete Group` are offered where permitted. The group dialog separates settings and
members into two cards:

| Field      | Meaning                                                                               |
| ---------- | ------------------------------------------------------------------------------------- |
| `Name`     | The group name, set at creation and unique                                            |
| `Admin`    | Search for a user and select them; clearing the field leaves the group without an administrator |
| `Password` | An optional shared password that enables group login                                  |
| `Members`  | Search in `Add member` to add a user; each member row has a remove button             |

A group administrator may manage that group without being an administrator of the installation.

![The dialog for managing the Percussion Section group](../../images/en/administration/groups.png)

*`Manage Percussion Section`: no administrator assigned yet, an optional shared password, and three members.*

The pickers support typing and keyboard navigation. `Admins` and `World` never have an individual administrator.
The `My Groups` dialog also lists groups a non-admin belongs to; only the groups they administer can be changed.

## Group Login

When a group has a shared password, the `Sign In` dialog's `Group` tab accepts the group name and that password. This is meant for a shared device or a rehearsal room where nobody wants to type a personal password.

Behind the scenes three rules matter:

- A group login uses the shared `anonymous` account, so all group logins look like the same user to the backend.
- The session carries only that group, plus `World`; other group memberships of the account do not apply.
- Each account row holds one refresh token, so a new group login on the same server ends the previous group session.

![The Sign In dialog on the Group tab](../../images/en/administration/group-login.png)

*The `Group` tab asks for a group and its shared password. The dropdown reads `No groups available` while no group has a password.*

## The `Admins` and `World` Groups

Both groups always exist and behave differently from ordinary ones:

- `Admins` members bypass every permission check. The group's members can be edited, but the group cannot be deleted, cannot receive a password, and the last remaining admin cannot be removed.
- `World` is the public group. A score shared with it is publicly readable. The group cannot be edited or deleted,
  and its grants are read-only. New scores are private by default. The `Demo` tag explicitly publishes a score
  through a World read grant; see [The Score Library](../using/score-library.md#assigning-tags).

## Ownership and Score Access

Every score has an owner and explicit group grants:

1. Administrators have full access to everything.
2. The owner of an entry has read and write access to it.
3. A group grant supplies read or write access to that score. Write includes read.

The collection has no folder inheritance. Tags and set lists do not grant score access: a group receiving a set list
still needs permission to read its scores.

`Write` always includes `read`. A caller without a session holds only what `World` grants, and a registered account starts without group membership, so it sees nothing beyond what `World` opens.

## The Group Access Editor

`Group Access` on a score card shows the owner, `Read`, `Write` and remaining groups to drag in.
Only owners and administrators may manage grants. World remains read-only and cannot be removed while the
`Demo` tag is assigned. [The Score Library](../using/score-library.md) describes the controls.

## Tags and Set Lists

Every tag belongs to exactly one owner: a group or an account. The owner of a tag's scope, the members and
administrator of its owning group, and for a personal tag the account itself may rename, recolour and delete it.
Further groups can be given the tag read-only, which lets their members use it without granting a change. A tag is not
exposed just because someone can read a tagged score, and an assignment never grants access to the score.

Only administrators create tags; the `Tags` entry in the user menu opens the vocabulary with its owner scopes and
sharing. Instrument tags and `Demo` belong to `Admins`, are maintained automatically or built in, and are shared with
`World`, so every signed-in account can use them. Instrument tags cannot be deleted. [The Score
Library](../using/score-library.md#managing-tags-and-their-owners) describes the dialog.

Set lists belong to their creator and can be shared read-only with groups through the `Group Access` button in the set list editor. Only owners and administrators change their membership, order and access. They cannot be shared with World or used anonymously.

## Resetting the Database

The `Reset Database` action in the `Backend Setup` dialog drops every table and rebuilds the schema through the migrations. Afterwards the seed data and the shared `anonymous` account are created again, and the `Finish Installation` dialog appears, just as on a fresh installation.

That deletes every user, group, grant, and score. Export the scores you need and take a database backup first; [Backup, Restore and Upgrades](backup-restore-upgrades.md) explains how.

## Known Limits

- Neither list is paginated; large installations need a database query for an overview.
- There is no self-service password change and no session or device management, so a forgotten password always goes through `Reset Password` by an administrator.
- Public registration is open or closed for the installation and requires email confirmation. A publicly registered
  account starts without group membership or additional capabilities.
- The account list shows the latest sign-in or session refresh; the application does not retain login events or IP addresses.

## Related Chapters

- [The Score Library](../using/score-library.md) explains where the permission editor and the indicators appear.
- [Security Notes](security.md) covers passwords, tokens, and brute-force limiting.
- [Backup, Restore and Upgrades](backup-restore-upgrades.md) covers backups before a reset.
