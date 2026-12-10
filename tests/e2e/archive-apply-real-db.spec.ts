/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/* eslint-disable no-restricted-syntax */

import "./archive-test-environment.js";

import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";
import { createConnection } from "mysql2/promise";

import { builtInGroupIds, builtInInstrumentIds } from "../../src/core/BuiltInIds.js";
import { ApiErrorCode } from "../../src/core/types/api.js";
import { Archive, ArchiveSection, type IArchiveDocument } from "../../src/server/archive/Archive.js";
import { ArchiveApply } from "../../src/server/archive/ArchiveApply.js";
import { ArchiveFormatError } from "../../src/server/archive/ArchiveFormatError.js";
import { ArchiveExport } from "../../src/server/archive/ArchiveExport.js";
import { ArchiveOperation, ArchivePlan } from "../../src/server/archive/ArchivePlan.js";
import { DatabaseEngine, type IDatabaseConfig } from "../../src/server/database.js";
import { MySqlAdapter } from "../../src/server/mysql-adapter.js";
import { PortableIds, type PortableId } from "../../src/supplement/PortableIds.js";

const testDbName = "animada_e2e_archive_apply_test";
const bateriaGroupId = "0000000000000201";
const setListTagId = "0000000000000302";
const dbUser = process.env.DB_USER ?? "root";
const dbPassword = process.env.DB_PASSWORD ?? "localRoot#123";
const dbHost = process.env.DB_HOST ?? "127.0.0.1";
const dbPort = process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306;

const config: IDatabaseConfig = {
    engine: DatabaseEngine.MySQL,
    host: dbHost,
    port: dbPort,
    database: testDbName,
    user: dbUser,
    password: dbPassword,
};

const fixtureDocument = (): IArchiveDocument => {
    return Archive.parse(readFileSync("tests/fixtures/archives/installation-v1.json", "utf-8"));
};

const countOf = async (adapter: MySqlAdapter, sql: string, params?: unknown[]): Promise<number> => {
    const rows = await adapter.query<{ count: number; }>(sql, params);

    return rows[0]?.count ?? -1;
};

/**
 * Applies the archive to a real schema: the baseline of a fresh installation plus one administrator who imports the
 * content. The fixture is the same document the published archive uses.
 */
test.describe.serial("Archive apply against a real database", () => {
    const adapter = new MySqlAdapter();

    let adminId: PortableId;
    let appliedDigest = "";

    test.beforeAll(async () => {
        const setup = await createConnection({
            host: dbHost, port: dbPort, user: dbUser, password: dbPassword, multipleStatements: true,
        });

        await setup.query(`DROP DATABASE IF EXISTS \`${testDbName}\``);
        await setup.query(`CREATE DATABASE \`${testDbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        await setup.query(`USE \`${testDbName}\``);
        await setup.query(readFileSync("migrations/00000000T000000_baseline.sql", "utf-8"));
        await setup.end();

        await adapter.initialize(config);

        adminId = PortableIds.createPortableId();
        await adapter.execute(
            "INSERT INTO users (id, email, password_hash, display_name) VALUES (?, ?, ?, ?)",
            [adminId, "archive-admin@example.com", "unused", "Archive Admin"],
        );
    });

    test.afterAll(async () => {
        await adapter.shutdown();

        const setup = await createConnection({
            host: dbHost, port: dbPort, user: dbUser, password: dbPassword,
        });

        await setup.query(`DROP DATABASE IF EXISTS \`${testDbName}\``);
        await setup.end();
    });

    test("previews a fresh export and an older export containing built-in groups", async () => {
        const document = Archive.parse(Archive.serialize(await ArchiveExport.create(adapter)));
        const reservedIds = new Set([builtInGroupIds.admins, builtInGroupIds.world]);

        expect(document.sections.groups.some((group) => {
            return reservedIds.has(group.id);
        })).toBe(false);

        const legacy = Archive.build({
            createdAt: document.createdAt,
            generator: document.generator,
            sections: {
                ...document.sections,
                groups: [
                    ...document.sections.groups,
                    { id: builtInGroupIds.admins, name: "Admins", colorIndex: 0 },
                    { id: builtInGroupIds.world, name: "World", colorIndex: 11 },
                ],
            },
            externalDependencies: document.manifest.externalDependencies,
            problems: document.manifest.problems,
        });

        for (const archive of [document, legacy]) {
            const plan = await ArchivePlan.preview(adapter, adminId, archive);

            expect(plan.blockers).toEqual([]);
            expect(plan.objects.every((object) => {
                return object.operation === ArchiveOperation.Reuse;
            })).toBe(true);
        }
    });

    test("refuses a preview whose destination changed", async () => {
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(adapter, adminId, document);

        await adapter.execute("INSERT INTO scores (id, name, content) VALUES (?, ?, ?)",
            [PortableIds.createPortableId(), "Foreign", "{}"]);

        const error = await ArchiveApply.apply(adapter, adminId, document, plan.planDigest).catch(
            (e: unknown) => {
                return e;
            },
        );

        expect(error).toBeInstanceOf(ArchiveFormatError);
        expect((error as ArchiveFormatError).code).toBe(ApiErrorCode.ArchiveStalePlan);
        expect(await countOf(adapter, "SELECT COUNT(*) AS count FROM `groups` WHERE name = ?", ["Bateria"])).toBe(0);
    });

    test("applies the fixture and keeps the portable identities", async () => {
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(adapter, adminId, document);

        expect(plan.blockers).toEqual([]);
        expect(plan.warnings.map((warning) => {
            return warning.code;
        })).toContain("instrument-tag-bound");

        const report = await ArchiveApply.apply(adapter, adminId, document, plan.planDigest);
        appliedDigest = plan.planDigest;

        expect(report.sections.find((section) => {
            return section.section === ArchiveSection.Groups;
        })?.created).toBe(1);

        const scores = await adapter.query<{ id: PortableId; name: string; }>("SELECT id, name FROM scores");
        const samba = scores.find((score) => {
            return score.name === "Samba de Enredo";
        });
        expect(samba?.id).toBe("0000000000000401");

        const owners = await adapter.query<{ ownerId: PortableId; }>(
            "SELECT owner_id AS ownerId FROM permissions",
        );
        expect(owners.length).toBe(3);
        expect(owners.every((owner) => {
            return owner.ownerId === adminId;
        })).toBe(true);

        const privateTag = await adapter.query<{ ownerUserId: PortableId | null; nameUserScope: string; }>(
            "SELECT owner_user_id AS ownerUserId, name_user_scope AS nameUserScope FROM tags WHERE name = ?",
            ["Repertoire"],
        );
        expect(privateTag[0]?.ownerUserId).toBe(adminId);
        expect(privateTag[0]?.nameUserScope).toBe(adminId);

        expect(await countOf(adapter, "SELECT COUNT(*) AS count FROM tags WHERE instrument_id = ?",
            [builtInInstrumentIds.caixa])).toBe(1);

        const order = await adapter.query<{ position: number; }>(
            "SELECT position FROM set_list_entries ORDER BY position",
        );
        expect(order.map((entry) => {
            return entry.position;
        })).toEqual([10, 20, 30]);

        expect(await countOf(adapter, "SELECT COUNT(*) AS count FROM entity_groups WHERE entity_type = ?",
            ["setlist"])).toBe(1);
        expect(await countOf(adapter,
            "SELECT COUNT(*) AS count FROM entity_groups WHERE entity_type = ? AND entity_id = ?",
            ["score", "0000000000000401"])).toBe(2);

        const group = await adapter.query<{ adminId: PortableId | null; passwordHash: string | null; }>(
            "SELECT admin_id AS adminId, password_hash AS passwordHash FROM `groups` WHERE name = ?", ["Bateria"],
        );
        expect(group[0]?.adminId).toBeNull();
        expect(group[0]?.passwordHash).toBeNull();
    });

    test("refuses to apply the confirmed plan a second time", async () => {
        const document = fixtureDocument();
        const groupCount = await countOf(adapter, "SELECT COUNT(*) AS count FROM `groups`");

        const error = await ArchiveApply.apply(adapter, adminId, document, appliedDigest).catch((e: unknown) => {
            return e;
        });

        expect((error as ArchiveFormatError).code).toBe(ApiErrorCode.ArchiveStalePlan);
        expect(await countOf(adapter, "SELECT COUNT(*) AS count FROM `groups`")).toBe(groupCount);
    });

    test("exports the restored content again and matches what was transferred", async () => {
        const document = fixtureDocument();
        const exported = Archive.parse(Archive.serialize(await ArchiveExport.create(adapter)));

        const names = (scores: Array<{ name: string; }>): string[] => {
            return scores.map((score) => {
                return score.name;
            }).sort();
        };

        expect(exported.formatVersion).toBe(document.formatVersion);

        // The destination also holds content the archive does not describe; compare the transferred scores only.
        const transferredIds = new Set(document.sections.scores.map((score) => {
            return score.id;
        }));
        const restoredScores = exported.sections.scores.filter((score) => {
            return transferredIds.has(score.id);
        });
        expect(names(restoredScores)).toEqual(names(document.sections.scores));

        const transferred = document.sections.scores.find((score) => {
            return score.id === "0000000000000401";
        });
        const restored = exported.sections.scores.find((score) => {
            return score.id === "0000000000000401";
        });
        expect(restored?.content).toBe(transferred?.content);

        const listEntries = exported.sections.setListEntries.filter((entry) => {
            return entry.setListId === "0000000000000501";
        });
        expect(listEntries.map((entry) => {
            return entry.position;
        })).toEqual([10, 20, 30]);

        const restoredTag = exported.sections.tags.find((tag) => {
            return tag.id === setListTagId;
        });
        expect(restoredTag?.userOwned).toBe(true);

        const groupGrant = exported.sections.grants.find((grant) => {
            return grant.entityId === "0000000000000401" && grant.groupId === bateriaGroupId;
        });
        expect(groupGrant?.writable).toBe(true);
    });

    test("rolls a failed transaction back", async () => {
        const groupId = PortableIds.createPortableId();

        await adapter.withTransaction(async (transaction) => {
            await transaction.execute("INSERT INTO `groups` (id, name) VALUES (?, ?)", [groupId, "Rollback Probe"]);

            throw new Error("abort");
        }).catch(() => {
            return undefined;
        });

        expect(await countOf(adapter, "SELECT COUNT(*) AS count FROM `groups` WHERE name = ?",
            ["Rollback Probe"])).toBe(0);
    });
});
