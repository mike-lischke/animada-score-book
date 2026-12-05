/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { PortableIds, type PortableId } from "../src/supplement/PortableIds.js";

export const testPortableId = (value: number): PortableId => {
    const id = PortableIds.parsePortableId(String(value).padStart(16, "0"));
    if (id === undefined) {
        throw new Error("Test ID must fit in a portable ID.");
    }

    return id;
};
