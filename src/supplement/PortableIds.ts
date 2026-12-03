/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

declare const portableIdBrand: unique symbol;

/** A portable object ID: twelve bytes encoded as unpadded, case-sensitive Base64url. */
export type PortableId = string & { readonly [portableIdBrand]: true; };

/**
 * The naming rule of the schema: a column named `id` or ending in `_id` holds a portable ID. A key that is not
 * portable, such as an auto-increment counter, carries the suffix `_seq` instead.
 */
const idColumn = "(?<![\\w`.])(?:\\w+\\.)?`?(?:\\w+_)?id`?(?![\\w`])";

/**
 * @param name A column name, without table prefix or quotes.
 *
 * @returns Whether the column holds a portable ID.
 */
const isIdColumn = (name: string): boolean => {
    return name === "id" || name.endsWith("_id");
};

/** Validation, generation and database conversion for portable object IDs. */
export class PortableIds {
    /**
     * @param value The value to check.
     *
     * @returns Whether it is a canonical portable ID.
     */
    public static isPortableId(value: unknown): value is PortableId {
        return typeof value === "string" && /^[A-Za-z0-9_-]{16}$/.test(value);
    }

    /**
     * @param value The value to validate.
     *
     * @returns The portable ID, or undefined when it is not canonical.
     */
    public static parsePortableId(value: unknown): PortableId | undefined {
        return PortableIds.isPortableId(value) ? value : undefined;
    }

    /**
     * @returns A fresh, cryptographically generated portable object ID.
     */
    public static createPortableId(): PortableId {
        const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
        const encoded = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_");
        const id = PortableIds.parsePortableId(encoded);
        if (id === undefined) {
            throw new Error("Could not generate a valid portable ID.");
        }

        return id;
    }

    /**
     * Runs a creation with a freshly generated ID, retrying only a duplicate generated primary key.
     *
     * @param create The operation that creates the object with the supplied ID.
     *
     * @returns The generated ID and the operation result.
     */
    public static async withGeneratedIdRetry<T>(
        create: (id: PortableId) => Promise<T>,
    ): Promise<{ id: PortableId; result: T; }> {
        for (let attempt = 0; attempt < 3; attempt++) {
            const id = PortableIds.createPortableId();
            try {
                return { id, result: await create(id) };
            } catch (error) {
                if (!PortableIds.isGeneratedPrimaryKeyCollision(error) || attempt === 2) {
                    throw error;
                }
            }
        }

        throw new Error("Could not create an object with a unique portable ID.");
    }

    /**
     * @param id The ID as represented outside the database.
     *
     * @returns The twelve bytes stored by MySQL and MariaDB.
     */
    public static toDatabaseId(id: PortableId): Buffer {
        return Buffer.from(id, "base64url");
    }

    /**
     * @param value The value returned for a BINARY(12) column.
     *
     * @returns Its canonical portable ID.
     */
    public static fromDatabaseId(value: unknown): PortableId {
        if (!Buffer.isBuffer(value) || value.length !== 12) {
            throw new Error("Database returned an invalid portable ID.");
        }

        const id = PortableIds.parsePortableId(value.toString("base64url"));
        if (id === undefined) {
            throw new Error("Database returned an invalid portable ID.");
        }

        return id;
    }

    /**
     * Converts parameters whose SQL column is a portable ID to the binary database representation. The SQL context
     * identifies ID values, rather than guessing from the contents of arbitrary strings.
     *
     * @param sql The parameterized SQL statement.
     * @param params The values passed to the statement.
     *
     * @returns Parameters with portable IDs encoded as twelve bytes.
     */
    public static encodeDatabaseIds(sql: string, params: unknown[] = []): unknown[] {
        const indexes = new Set<number>();
        const positions = parameterPositions(sql);

        const addPlaceholders = (start: number, end: number): void => {
            positions.forEach((position, index) => {
                if (position >= start && position < end) {
                    indexes.add(index);
                }
            });
        };

        const comparison = new RegExp(`${idColumn}\\s*(?:=|<>|!=)\\s*\\?`, "gi");
        for (const match of sql.matchAll(comparison)) {
            const parameterPosition = match.index + match[0].lastIndexOf("?");
            const index = positions.indexOf(parameterPosition);
            if (index >= 0) {
                indexes.add(index);
            }
        }

        const inExpression = new RegExp(`${idColumn}\\s+(?:NOT\\s+)?IN\\s*\\(([^)]*)\\)`, "gi");
        for (const match of sql.matchAll(inExpression)) {
            const start = match.index + match[0].indexOf("(") + 1;
            addPlaceholders(start, start + match[1].length);
        }

        const updateExpression = new RegExp(`\\bSET\\s+([^;]+)`, "gi");
        for (const match of sql.matchAll(updateExpression)) {
            const start = match.index + match[0].indexOf(match[1]);
            for (const assignment of splitSqlList(match[1])) {
                const columnMatch = new RegExp(`^\\s*${idColumn}\\s*=`, "i").exec(assignment.text);
                if (columnMatch) {
                    addPlaceholders(start + assignment.start, start + assignment.end);
                }
            }
        }

        const insertExpression = new RegExp(
            "\\bINSERT\\s+(?:IGNORE\\s+)?INTO\\s+[`\\w]+\\s*\\(([^)]+)\\)\\s*(VALUES|SELECT)\\s*",
            "gi",
        );
        for (const match of sql.matchAll(insertExpression)) {
            const columns = splitSqlList(match[1]).map((column) => {
                return column.text.trim().replaceAll("`", "").toLowerCase();
            });
            const start = match.index + match[0].length;
            const values = match[2].toUpperCase() === "VALUES"
                ? readParenthesized(sql, start)
                : readSelectColumns(sql, start);
            if (values === undefined) {
                continue;
            }

            const expressions = splitSqlList(values.text);
            for (let columnIndex = 0; columnIndex < columns.length; columnIndex++) {
                if (!isIdColumn(columns[columnIndex])) {
                    continue;
                }

                const expression = expressions.at(columnIndex);
                if (expression !== undefined) {
                    addPlaceholders(values.start + expression.start, values.start + expression.end);
                }
            }
        }

        return params.map((value, index) => {
            if (!indexes.has(index) || value === null || value === undefined) {
                return value;
            }

            const id = PortableIds.parsePortableId(value);
            if (id === undefined) {
                throw new Error("Invalid portable ID supplied to a database query.");
            }

            return PortableIds.toDatabaseId(id);
        });
    }

    private static isGeneratedPrimaryKeyCollision(error: unknown): boolean {
        if (typeof error !== "object" || error === null) {
            return false;
        }

        const candidate = error as { code?: unknown; sqlMessage?: unknown; message?: unknown; };
        const message = typeof candidate.sqlMessage === "string"
            ? candidate.sqlMessage
            : typeof candidate.message === "string"
                ? candidate.message
                : "";

        return candidate.code === "ER_DUP_ENTRY" && /for key ['"`]?PRIMARY['"`]?/i.test(message);
    }
}

interface ITextRange {
    text: string;
    start: number;
    end: number;
}

const parameterPositions = (sql: string): number[] => {
    const positions: number[] = [];
    let quote: string | undefined;
    let escaped = false;

    for (let index = 0; index < sql.length; index++) {
        const character = sql[index];
        if (quote !== undefined) {
            if (escaped) {
                escaped = false;
            } else if (character === "\\") {
                escaped = true;
            } else if (character === quote) {
                quote = undefined;
            }

            continue;
        }

        if (character === "'" || character === '"' || character === "`") {
            quote = character;
        } else if (character === "?") {
            positions.push(index);
        }
    }

    return positions;
};

const splitSqlList = (text: string): ITextRange[] => {
    const items: ITextRange[] = [];
    let depth = 0;
    let quote: string | undefined;
    let escaped = false;
    let start = 0;

    for (let index = 0; index < text.length; index++) {
        const character = text[index];
        if (quote !== undefined) {
            if (escaped) {
                escaped = false;
            } else if (character === "\\") {
                escaped = true;
            } else if (character === quote) {
                quote = undefined;
            }

            continue;
        }

        if (character === "'" || character === '"' || character === "`") {
            quote = character;
        } else if (character === "(") {
            depth++;
        } else if (character === ")") {
            depth--;
        } else if (character === "," && depth === 0) {
            items.push({ text: text.slice(start, index), start, end: index });
            start = index + 1;
        }
    }

    items.push({ text: text.slice(start), start, end: text.length });

    return items;
};

const readParenthesized = (sql: string, start: number): ITextRange | undefined => {
    const open = sql.indexOf("(", start);
    if (open < 0) {
        return undefined;
    }

    let depth = 1;
    let quote: string | undefined;
    let escaped = false;
    for (let index = open + 1; index < sql.length; index++) {
        const character = sql[index];
        if (quote !== undefined) {
            if (escaped) {
                escaped = false;
            } else if (character === "\\") {
                escaped = true;
            } else if (character === quote) {
                quote = undefined;
            }

            continue;
        }

        if (character === "'" || character === '"' || character === "`") {
            quote = character;
        } else if (character === "(") {
            depth++;
        } else if (character === ")" && --depth === 0) {
            return { text: sql.slice(open + 1, index), start: open + 1, end: index };
        }
    }

    return undefined;
};

const readSelectColumns = (sql: string, start: number): ITextRange | undefined => {
    const from = /\bFROM\b/i.exec(sql.slice(start));
    if (!from) {
        return undefined;
    }

    return { text: sql.slice(start, start + from.index), start, end: start + from.index };
};
