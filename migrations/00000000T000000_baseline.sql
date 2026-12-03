-- Baseline schema for Animada Score Book
-- Contains the full initial database schema and the migration_history tracking table.
-- The baseline describes the schema of the running version: a schema change is made here instead of in a migration
-- of its own, and an existing database is rebuilt from it rather than converted.
--
-- Every table is utf8mb4, so a VARCHAR(n) holds n characters rather than n bytes and names like "Agogô" or an
-- instrument symbol survive any server default. utf8mb4_unicode_ci is the collation MySQL and MariaDB share
-- (ADR-0022), and its case-insensitive comparison is what makes "Caixa" and "caixa" the same tag name.
--
-- A column named `id` or ending in `_id` holds a portable ID as BINARY(12) (ADR-0023); the backend converts its
-- values by that name alone. A key that is not portable, such as an auto-increment counter, ends in `_seq` instead.
-- The objects every installation starts with carry fixed IDs, so code and seed data can name them.

CREATE TABLE IF NOT EXISTS scores (
    id       BINARY(12) NOT NULL,
    name     VARCHAR(255) NOT NULL,
    content  MEDIUMTEXT    NOT NULL,
    notes    TEXT          NULL,
    PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS instruments (
    id            BINARY(12) NOT NULL,
    name          VARCHAR(255) NOT NULL,
    description   TEXT,
    imageurl      VARCHAR(512),
    articulations JSON NOT NULL,
    PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS instrument_images (
    id            BINARY(12) NOT NULL,
    instrument_id BINARY(12) NOT NULL,
    filepath      VARCHAR(255) NOT NULL,
    alttext       VARCHAR(255) NULL,
    mimetype      VARCHAR(100) NOT NULL,
    width         INT NULL,
    height        INT NULL,
    filesize      INT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_instrument_images_instrument
        FOREIGN KEY (instrument_id) REFERENCES instruments(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
    id                 BINARY(12) NOT NULL,
    email              VARCHAR(255) NOT NULL,
    password_hash      VARCHAR(512) NOT NULL,
    email_verified     TINYINT(1)   NOT NULL DEFAULT 0,
    email_verified_at  TIMESTAMP    NULL,
    refresh_token_hash VARCHAR(256) NULL,
    auth_type          VARCHAR(16)  NULL,
    group_id           BINARY(12) NULL,
    display_name       VARCHAR(255) NOT NULL,
    last_login    TIMESTAMP    NULL,
    created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_verifications (
    verification_seq INT UNSIGNED NOT NULL AUTO_INCREMENT,
    email            VARCHAR(255) NOT NULL,
    token_hash       VARCHAR(64)  NOT NULL,
    purpose          VARCHAR(16)  NOT NULL,
    password_hash    VARCHAR(512) NULL,
    display_name     VARCHAR(255) NULL,
    group_name       VARCHAR(255) NULL,
    site_origin      VARCHAR(255) NULL,
    created_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (verification_seq),
    UNIQUE KEY uk_email_verifications_token (token_hash),
    UNIQUE KEY uk_email_verifications_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_audit (
    audit_seq  INT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id    BINARY(12) NOT NULL,
    event      ENUM('login', 'group_login', 'refresh', 'logout') NOT NULL,
    group_id   BINARY(12) NULL,
    ip_address VARCHAR(45) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (audit_seq),
    INDEX idx_audit_user_time (user_id, created_at),
    CONSTRAINT fk_audit_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The group colour is a palette index too.
CREATE TABLE IF NOT EXISTS `groups` (
    id            BINARY(12)      NOT NULL,
    name          VARCHAR(255)     NOT NULL,
    description   TEXT             NULL,
    color_index   TINYINT UNSIGNED NOT NULL DEFAULT 0,
    password_hash VARCHAR(512)     NULL,
    admin_id      BINARY(12)      NULL,
    last_login    TIMESTAMP        NULL,
    created_at    TIMESTAMP        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_groups_name (name),
    CONSTRAINT fk_groups_admin
        FOREIGN KEY (admin_id) REFERENCES users(id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_groups (
    user_id  BINARY(12) NOT NULL,
    group_id BINARY(12) NOT NULL,
    PRIMARY KEY (user_id, group_id),
    CONSTRAINT fk_user_groups_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_user_groups_group
        FOREIGN KEY (group_id) REFERENCES `groups`(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS permissions (
    entity_type VARCHAR(32)  NOT NULL,
    entity_id   BINARY(12)  NULL,
    owner_id    BINARY(12)  NULL,
    UNIQUE KEY uk_permissions_entity (entity_type, entity_id),
    CONSTRAINT fk_permissions_owner
        FOREIGN KEY (owner_id) REFERENCES users(id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS entity_groups (
    entity_type VARCHAR(32)  NOT NULL,
    entity_id   BINARY(12) NOT NULL,
    group_id    BINARY(12) NOT NULL,
    writable    TINYINT(1)   NOT NULL DEFAULT 0,
    PRIMARY KEY (entity_type, entity_id, group_id),
    CONSTRAINT fk_entity_groups_group
        FOREIGN KEY (group_id) REFERENCES `groups`(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A tag is owned either by a user or by a group; the two columns exclude each other, and a tag without either is a
-- global one. The owners are foreign keys, so a deleted user or group takes the tags it owns with it.
-- The name is unique per owner, and the two scope columns are what makes that work: MySQL and MariaDB treat NULLs
-- in a unique key as distinct, so a name would not collide for a tag without an owner. They mirror the canonical
-- portable IDs as text (empty for no owner), because MySQL refuses a foreign key on a column that a stored generated
-- column depends on.
-- A member of the owning group inherits every right the group has on the tag, so a group-owned tag is the vocabulary
-- of that group. Sharing a tag with further groups lives in entity_groups under the entity type 'tag' and grants
-- reading only.
-- The column holds 100 characters while the backend accepts 64: the headroom keeps a name storable when the limit
-- itself grows or when a name arrives from a source that was not checked.
-- color_index points into the fixed palette of src/core/TagPalette.ts.
-- A set-list tag is referenced from set_lists.tag_id and carries the user who created the list as its owner: a list
-- and its tag are private until they are shared, and the list's own grants decide who reaches them.
-- An instrument tag names the instrument it stands for in instrument_id, one tag per instrument. The backend assigns
-- it from the tracks of a score. The instruments are still defined in src/bateria-instruments.ts, so the column has no
-- foreign key yet.
CREATE TABLE IF NOT EXISTS tags (
    id               BINARY(12)      NOT NULL,
    name             VARCHAR(100)     NOT NULL,
    color_index      TINYINT UNSIGNED NOT NULL DEFAULT 0,
    instrument_id    BINARY(12)      NULL,
    owner_user_id    BINARY(12)      NULL,
    owner_group_id   BINARY(12)      NULL,
    name_user_scope  CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
    name_group_scope CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
    created_at       TIMESTAMP        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_tags_name_owner (name, name_user_scope, name_group_scope),
    UNIQUE KEY uk_tags_instrument (instrument_id),
    INDEX idx_tags_owner_user (owner_user_id),
    INDEX idx_tags_owner_group (owner_group_id),
    CONSTRAINT fk_tags_owner_user
        FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_tags_owner_group
        FOREIGN KEY (owner_group_id) REFERENCES `groups`(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS score_tags (
    score_id BINARY(12) NOT NULL,
    tag_id   BINARY(12) NOT NULL,
    PRIMARY KEY (score_id, tag_id),
    INDEX idx_score_tags_tag (tag_id),
    CONSTRAINT fk_score_tags_score
        FOREIGN KEY (score_id) REFERENCES scores(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_score_tags_tag
        FOREIGN KEY (tag_id) REFERENCES tags(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A set list is defined by exactly one tag of the same name: a score belongs to the list when that tag is assigned
-- to it. The tag carries the name and the owner scope - a global tag for the administrators, a group tag for the
-- group whose administrator created the list - so renaming one renames the other and deleting the tag deletes the
-- list. Sharing with further groups lives in entity_groups under the entity type 'setlist' and is always read-only.
CREATE TABLE IF NOT EXISTS set_lists (
    id         BINARY(12) NOT NULL,
    tag_id     BINARY(12) NOT NULL,
    revision   INT UNSIGNED NOT NULL DEFAULT 1,
    created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_set_lists_tag (tag_id),
    CONSTRAINT fk_set_lists_tag
        FOREIGN KEY (tag_id) REFERENCES tags(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The running order of one list: its scores and the elements between them, in the order they are played.
-- A score row exists only while the score carries the list's tag (membership); the backend deletes it when the tag
-- comes off and appends a new row when it goes back on. An element row is created by the running-order editor and
-- carries the text of a pause or an announcement and how long it takes.
-- The note and the icon belong to the entry, not to the score: the same score may be described differently in two
-- lists. `icon` holds a key of the icon catalogue, so the UI is the only place that knows its appearance.
-- Both foreign keys clean up after a deleted list or score; an element has no score to point at.
CREATE TABLE IF NOT EXISTS set_list_entries (
    id               BINARY(12) NOT NULL,
    set_list_id      BINARY(12) NOT NULL,
    kind             VARCHAR(16) NOT NULL,
    score_id         BINARY(12) NULL,
    position         INT UNSIGNED NOT NULL,
    note             VARCHAR(500) NULL,
    icon             VARCHAR(40) NULL,
    duration_seconds INT UNSIGNED NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_set_list_entries_score (set_list_id, score_id),
    INDEX idx_set_list_entries_order (set_list_id, position),
    CONSTRAINT fk_set_list_entries_list
        FOREIGN KEY (set_list_id) REFERENCES set_lists(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_set_list_entries_score
        FOREIGN KEY (score_id) REFERENCES scores(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The two built-in groups. The setup makes the first account a member of Admins; World stands for everybody, so a
-- grant to it makes an object public.
INSERT INTO `groups` (id, name, description, color_index) VALUES
    (X'000000000000000000000201', 'Admins', 'System administrators with full access', 0),
    (X'000000000000000000000202', 'World', 'Public access — everyone can read', 11);

-- One tag per instrument, owned by the Admins group and shared with World, so everybody sees it. Code finds an
-- instrument tag by its instrument_id, never by name, because an administrator may rename it. The instrument IDs are
-- the ones of src/bateria-instruments.ts.
-- An instrument tag wears the colour of its InstrumentRole: GroundRhythm (2 = dark-teal), Carpet (0 = flag-red),
-- Voice (1 = vivid-tangerine), HandRhythm (9 = fern). Effect (4 = golden-orange) and Accompaniment (5 = burnt-caramel)
-- have no instrument yet.
INSERT INTO tags (id, name, color_index, instrument_id, owner_group_id, name_group_scope) VALUES
    (X'000000000000000000000001', 'Agogô 2-Bell', 1, X'000000000000000000000100', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'000000000000000000000002', 'Agogô 4-Bell', 1, X'00000000000000000000010a', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'000000000000000000000003', 'Chocalho', 1, X'000000000000000000000101', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'000000000000000000000004', 'Tamborim', 1, X'000000000000000000000102', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'000000000000000000000005', 'Repinique', 0, X'000000000000000000000103', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'000000000000000000000006', 'Repinique (Whippy Sticks)', 0, X'000000000000000000000104',
        X'000000000000000000000201', 'AAAAAAAAAAAAAAIB'),
    (X'000000000000000000000007', 'Caixa', 0, X'000000000000000000000105', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'000000000000000000000008', 'Timbau', 9, X'000000000000000000000106', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'000000000000000000000009', 'Surdo 3ª', 2, X'000000000000000000000107', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'00000000000000000000000a', 'Surdo 2ª', 2, X'000000000000000000000108', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'00000000000000000000000b', 'Surdo 1ª', 2, X'000000000000000000000109', X'000000000000000000000201',
        'AAAAAAAAAAAAAAIB'),
    (X'00000000000000000000000c', 'Demo', 0, NULL, X'000000000000000000000201', 'AAAAAAAAAAAAAAIB');

INSERT INTO entity_groups (entity_type, entity_id, group_id, writable)
    SELECT 'tag', id, X'000000000000000000000202', 0 FROM tags
    WHERE instrument_id IS NOT NULL OR id = X'00000000000000000000000c';

CREATE TABLE IF NOT EXISTS features (
    `key`   VARCHAR(255) NOT NULL PRIMARY KEY,
    value TEXT         NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS migration_history (
    filename    VARCHAR(255) NOT NULL PRIMARY KEY,
    applied_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    checksum    VARCHAR(64)  NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Squashed from 20260806T160000_add_score_locks.sql.
-- Locks a score to a single user while it is being edited.
CREATE TABLE IF NOT EXISTS score_locks (
    score_id   BINARY(12) NOT NULL,
    user_id    BINARY(12) NOT NULL,
    email      VARCHAR(255) NOT NULL,
    lock_token VARCHAR(64)  NOT NULL,
    locked_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (score_id),
    CONSTRAINT fk_score_locks_score
        FOREIGN KEY (score_id) REFERENCES scores(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_score_locks_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Squashed from 20261101T113400_downgrade_world_write_grants.sql.
-- The World group is read-only by definition. A fresh schema has no such grants; the statement corrects
-- whatever an installation stored before the backend enforced the rule.
UPDATE entity_groups eg
    JOIN `groups` g ON eg.group_id = g.id
SET eg.writable = 0
WHERE g.name = 'World' AND eg.writable = 1;
