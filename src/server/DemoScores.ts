/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { builtInTagIds } from "../core/BuiltInIds.js";
import type { PortableId } from "../supplement/PortableIds.js";
import { EntityType, type Auth, type ITokenPayload } from "./Auth.js";

/**
 * The demo catalog: the scores that carry the built-in `Demo` tag. The tag itself grants nothing; it publishes a score
 * through the score's own permissions. Assigning it gives the World group read access, removing it takes that access
 * away again, and while the tag stays, World read access cannot be withdrawn. Permissions therefore remain the only
 * authority on who may read a score.
 */
export class DemoScores {
    /**
     * @param tagId The tag in question.
     *
     * @returns Whether the tag is the one that publishes scores in the demo catalog.
     */
    public static isDemoTag(tagId: PortableId): boolean {
        return tagId === builtInTagIds.demo;
    }

    /**
     * @param auth The authority that holds the database and the permission rules.
     * @param scoreId The score in question.
     *
     * @returns Whether the score carries the `Demo` tag.
     */
    public static async isDemoScore(auth: Auth, scoreId: PortableId): Promise<boolean> {
        const rows = await auth.adapter.query<{ cnt: number; }>(
            "SELECT COUNT(*) AS cnt FROM score_tags WHERE score_id = ? AND tag_id = ?", [scoreId, builtInTagIds.demo],
        );

        return (rows[0]?.cnt ?? 0) > 0;
    }

    /**
     * Publishing changes who may read a score, so it needs the same right as changing the score's permissions.
     *
     * @param auth The authority that holds the database and the permission rules.
     * @param user The caller.
     * @param scoreId The score to publish or withdraw.
     *
     * @returns Whether the caller may change the score's World read access.
     */
    public static async mayPublish(auth: Auth, user: ITokenPayload, scoreId: PortableId): Promise<boolean> {
        if (await auth.isUserInAdminGroup(user.userId)) {
            return true;
        }

        return await auth.getExplicitOwner(EntityType.Score, scoreId) === user.userId;
    }

    /**
     * Puts the `Demo` tag on a score and grants the World group read access, in one transaction.
     *
     * @param auth The authority that holds the database and the permission rules.
     * @param scoreId The score to publish.
     */
    public static async publish(auth: Auth, scoreId: PortableId): Promise<void> {
        const worldGroupId = await DemoScores.worldGroupId(auth);

        await auth.adapter.executeTransaction([
            {
                sql: "INSERT IGNORE INTO score_tags (score_id, tag_id) VALUES (?, ?)",
                params: [scoreId, builtInTagIds.demo],
            },
            {
                sql: "INSERT INTO entity_groups (entity_type, entity_id, group_id, writable) VALUES (?, ?, ?, 0) "
                    + "ON DUPLICATE KEY UPDATE writable = 0",
                params: [EntityType.Score, scoreId, worldGroupId],
            },
        ]);
    }

    /**
     * Takes the `Demo` tag off a score and withdraws the World group's read access, in one transaction.
     *
     * @param auth The authority that holds the database and the permission rules.
     * @param scoreId The score to withdraw.
     */
    public static async withdraw(auth: Auth, scoreId: PortableId): Promise<void> {
        const worldGroupId = await DemoScores.worldGroupId(auth);

        await auth.adapter.executeTransaction([
            {
                sql: "DELETE FROM score_tags WHERE score_id = ? AND tag_id = ?",
                params: [scoreId, builtInTagIds.demo],
            },
            {
                sql: "DELETE FROM entity_groups WHERE entity_type = ? AND entity_id = ? AND group_id = ?",
                params: [EntityType.Score, scoreId, worldGroupId],
            },
        ]);
    }

    /**
     * @param auth The authority that holds the database and the permission rules.
     *
     * @returns The ID of the World group, which the baseline schema always supplies.
     */
    private static async worldGroupId(auth: Auth): Promise<PortableId> {
        const worldGroupId = await auth.getWorldGroupId();

        if (worldGroupId === undefined) {
            throw new Error("The database holds no World group; the baseline schema is incomplete.");
        }

        return worldGroupId;
    }
}
