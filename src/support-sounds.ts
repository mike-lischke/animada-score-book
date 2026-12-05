/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import {
    Damping, ExcitationMode, type IInstrumentMeta, type ISampleProfile, type IVocalCharacteristics,
} from "./core/ScoreBookDataModel.js";
import { builtInInstrumentIds } from "./core/BuiltInIds.js";

const vocalCharacteristics: IVocalCharacteristics = { excitationMode: ExcitationMode.Vocal };

const openUnaccented: ISampleProfile = { builtInDamping: Damping.Open, builtInAccent: false, ghost: false };
const openAccented: ISampleProfile = { builtInDamping: Damping.Open, builtInAccent: true, ghost: false };

/** Portuguese number sounds. They are no bateria instrument and have no instrument tag, but share the ID space. */
const numberSoundsPT: IInstrumentMeta = {
    id: builtInInstrumentIds.portugueseNumbers,
    typeId: "number",
    displayOrder: 0,
    displayName: "Numbers (Portuguese)",
    icon: "number.png",
    color: "#000000",
    variants: [
        {
            id: "1",
            file: "Numbers/Um.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openUnaccented,
        },
        {
            id: "2",
            file: "Numbers/Dois.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openUnaccented,
        },
        {
            id: "3",
            file: "Numbers/Tres.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openAccented,
        },
        {
            id: "4",
            file: "Numbers/Quatro.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openUnaccented,
        },
        {
            id: "5",
            file: "Numbers/Cinco.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openUnaccented,
        },
        {
            id: "6",
            file: "Numbers/Seis.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openUnaccented,
        },
        {
            id: "7",
            file: "Numbers/Sete.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openUnaccented,
        },
        {
            id: "8",
            file: "Numbers/Oito.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openUnaccented,
        },
        {
            id: "9",
            file: "Numbers/Nove.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openUnaccented,
        },
        {
            id: "10",
            file: "Numbers/Dez.mp3",
            characteristics: vocalCharacteristics,
            sampleProfile: openUnaccented,
        }
    ],
};

export const numberSounds = numberSoundsPT;
