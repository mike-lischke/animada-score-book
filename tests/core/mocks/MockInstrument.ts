/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { PortableId } from "../../../src/supplement/PortableIds.js";
import {
    Damping, SbDmEntityType, type IInstrumentMeta, type ISbDmInstrument, type ISbDmInstrumentImage,
} from "../../../src/core/ScoreBookDataModel.js";
import type { IAudioData } from "../../../src/core/types/general.js";
import { getNewId } from "../../../src/core/utils.js";

/**
 * Mock instrument for use in tests. Does not load any audio data.
 */
export class MockInstrument implements ISbDmInstrument {
    public readonly type = SbDmEntityType.Instrument;
    public readonly id: PortableId;
    public readonly typeId: string;
    public readonly displayOrder: number;
    public readonly displayName: string;
    public readonly image: ISbDmInstrumentImage;
    public readonly color: string;

    public readonly range: [number, number] = [0, -1];
    public readonly state = {
        initialized: false,
        isLeaf: true,
        expanded: false,
        expandedOnce: false,
    };

    public readonly noteStyles: Record<string, IAudioData> = {};

    public constructor(instrumentMeta: IInstrumentMeta) {
        const { id, variants, displayOrder, displayName, color, typeId } = instrumentMeta;
        this.id = id;
        this.typeId = typeId;
        this.displayOrder = displayOrder;
        this.displayName = displayName;
        this.image = { type: SbDmEntityType.InstrumentImage, id: getNewId(), filePath: instrumentMeta.icon };
        this.color = color;

        variants.forEach(({ id, symbol, characteristics }) => {
            this.noteStyles[id] = {
                id, symbol, audioBuffer: null, instrument: this, characteristics,
                sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
            };
        });

        this.state.initialized = true;
    }
}
