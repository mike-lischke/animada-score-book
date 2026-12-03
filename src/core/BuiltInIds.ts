/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

// cspell: disable

import type { PortableId } from "../supplement/PortableIds.js";

/** Fixed IDs for the shipped instruments and support sounds. */
export const builtInInstrumentIds = {
    agogo2Bell: "AAAAAAAAAAAAAAEA" as PortableId,
    agogo4Bell: "AAAAAAAAAAAAAAEK" as PortableId,
    chocalho: "AAAAAAAAAAAAAAEB" as PortableId,
    tamborim: "AAAAAAAAAAAAAAEC" as PortableId,
    repinique: "AAAAAAAAAAAAAAED" as PortableId,
    repiniqueWhippySticks: "AAAAAAAAAAAAAAEE" as PortableId,
    caixa: "AAAAAAAAAAAAAAEF" as PortableId,
    timbau: "AAAAAAAAAAAAAAEG" as PortableId,
    surdoThird: "AAAAAAAAAAAAAAEH" as PortableId,
    surdoSecond: "AAAAAAAAAAAAAAEI" as PortableId,
    surdoFirst: "AAAAAAAAAAAAAAEJ" as PortableId,
    portugueseNumbers: "AAAAAAAAAAAAAAEg" as PortableId,
} as const;

/** Fixed group IDs created by the baseline migration. */
export const builtInGroupIds = {
    admins: "AAAAAAAAAAAAAAIB" as PortableId,
    world: "AAAAAAAAAAAAAAIC" as PortableId,
} as const;

/** Fixed tag IDs referenced by application code. */
export const builtInTagIds = {
    demo: "AAAAAAAAAAAAAAAM" as PortableId,
} as const;
