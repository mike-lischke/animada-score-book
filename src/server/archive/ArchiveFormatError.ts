/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type ApiErrorCode } from "../../core/types/api.js";

/**
 * A problem with an archive document that a caller can report to the user instead of failing obscurely. The code
 * names the reason, the message is a diagnostic that stays in the log.
 */
export class ArchiveFormatError extends Error {
    public constructor(public readonly code: ApiErrorCode, message: string) {
        super(message);
        this.name = "ArchiveFormatError";
    }
}
