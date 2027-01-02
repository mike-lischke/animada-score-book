/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { AudioFile } from "./AudioFile.js";
import { requisitions } from "../supplement/Requisitions.js";
import {
    SbDmEntityType, type IInstrumentMeta, type InstrumentRole, type ISbDmInstrument, type ISbDmInstrumentImage,
} from "./ScoreBookDataModel.js";
import type { IAudioData } from "./types/general.js";
import type { PortableId } from "../supplement/PortableIds.js";
import { getNewId } from "./utils.js";

/**
 * All details about a specific instrument, including its note styles and associated audio buffers.
 * This is the main class representing an instrument in the data model.
 */
export class Instrument implements ISbDmInstrument {
    public readonly type = SbDmEntityType.Instrument;
    public readonly id: PortableId;
    public readonly typeId: string;
    public readonly displayOrder: number;
    public readonly displayName: string;
    public readonly image: ISbDmInstrumentImage;
    public readonly color: string;
    public readonly role?: InstrumentRole;

    public readonly range: [number, number] = [0, -1];
    public readonly state = {
        initialized: false,
        isLeaf: true,
        expanded: false,
        expandedOnce: false,
    };

    public readonly noteStyles: Record<string, IAudioData> = {};

    public constructor(instrumentMeta: IInstrumentMeta) {
        const { id, variants, displayOrder, displayName, color, typeId, role } = instrumentMeta;
        this.id = id;
        this.typeId = typeId;
        this.displayOrder = displayOrder;
        this.displayName = displayName;
        this.role = role;
        this.image = { type: SbDmEntityType.InstrumentImage, id: getNewId(), filePath: instrumentMeta.icon };
        this.color = color;

        const loadPromises: Array<Promise<AudioBuffer>> = [];
        variants.forEach(({ id, file, symbol, characteristics, noteLine, sampleProfile }) => {
            this.noteStyles[id] = {
                id, symbol, audioBuffer: null, instrument: this, characteristics, noteLine, sampleProfile,
            };
            loadPromises.push(
                AudioFile.loadSound(file).then((audioBuffer) => {
                    return this.noteStyles[id].audioBuffer = audioBuffer;
                })
            );
        });

        void Promise.all(loadPromises).then(() => {
            this.state.initialized = true;
            void requisitions.execute("instrumentLoaded", this.id);
        });
    }
}
