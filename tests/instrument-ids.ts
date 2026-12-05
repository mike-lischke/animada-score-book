/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { builtInInstrumentIds } from "../src/core/BuiltInIds.js";
import type { PortableId } from "../src/supplement/PortableIds.js";
import type { InstrumentKeys } from "../src/core/serialisation/snapshot-packing.js";

const bateriaIdsByKey = new Map<string, PortableId>([
    ["0", builtInInstrumentIds.agogo2Bell],
    ["1", builtInInstrumentIds.chocalho],
    ["2", builtInInstrumentIds.tamborim],
    ["3", builtInInstrumentIds.repinique],
    ["4", builtInInstrumentIds.repiniqueWhippySticks],
    ["5", builtInInstrumentIds.caixa],
    ["6", builtInInstrumentIds.timbau],
    ["7", builtInInstrumentIds.surdoThird],
    ["8", builtInInstrumentIds.surdoSecond],
    ["9", builtInInstrumentIds.surdoFirst],
    ["a", builtInInstrumentIds.agogo4Bell],
]);

/**
 * The instrument ID a test uses for an instrument type. Bateria keys map to the shipped instrument IDs. Any other
 * name, as the unit tests invent them, is folded into twelve bytes, so instruments of one name share one ID.
 *
 * @param typeId The BananaDrum key or the name of a test instrument.
 *
 * @returns The portable ID of that instrument.
 */
export const instrumentIdOf = (typeId: string): PortableId => {
    const bateriaId = bateriaIdsByKey.get(typeId);
    if (bateriaId !== undefined) {
        return bateriaId;
    }

    const bytes = new Uint8Array(12);
    const encoded = new TextEncoder().encode(typeId);
    encoded.forEach((byte, position) => {
        bytes[position % 12] ^= byte;
    });
    bytes[0] ^= 0x80;

    return Buffer.from(bytes).toString("base64url") as PortableId;
};

/** The ID and BananaDrum key of every bateria instrument, which unpacking an older snapshot needs. */
export const bateriaInstrumentKeys: InstrumentKeys[] = Array.from(bateriaIdsByKey, ([typeId, id]) => {
    return { id, typeId };
});
