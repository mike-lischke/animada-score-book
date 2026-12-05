/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import arrowDownIcon from "./assets/images/icons/arrow_down.svg";
import arrowDownWithLineIcon from "./assets/images/icons/arrow_down_with_line.svg";
import arrowHalfDownIcon from "./assets/images/icons/arrow_half_down.svg";
import arrowHalfUpIcon from "./assets/images/icons/arrow_half_up.svg";
import arrowUpIcon from "./assets/images/icons/arrow_up.svg";
import arrowUpWithLineIcon from "./assets/images/icons/arrow_up_with_line.svg";
import oBigIcon from "./assets/images/icons/o_big.svg";
import oBigClosedIcon from "./assets/images/icons/o_big_closed.svg";
import rimIcon from "./assets/images/icons/rim.svg";
import sunRaysIcon from "./assets/images/icons/sun_rays.svg";
import sunriseRaiseIcon from "./assets/images/icons/sun_rise_rays.svg";
import tripleSlashIcon from "./assets/images/icons/triple_slash.svg";
import xBigIcon from "./assets/images/icons/x_big.svg";
import xSmallIcon from "./assets/images/icons/x_small.svg";

import agogo2Icon from "./assets/images/instrument-icons/agogo-2.svg";
import agogo4Icon from "./assets/images/instrument-icons/agogo-4.svg";
import caixaIcon from "./assets/images/instrument-icons/caixa.svg";
import chocalhoIcon from "./assets/images/instrument-icons/chocalho.svg";
import highSurdoIcon from "./assets/images/instrument-icons/high surdo.svg";
import lowSurdoIcon from "./assets/images/instrument-icons/low surdo.svg";
import midSurdoIcon from "./assets/images/instrument-icons/mid surdo.svg";
import repiStickIcon from "./assets/images/instrument-icons/repi with stick.svg";
import repiWithWhippiesIcon from "./assets/images/instrument-icons/repi with whippies.svg";
import tamborimIcon from "./assets/images/instrument-icons/tamborim.svg";
import timbauIcon from "./assets/images/instrument-icons/timbau.svg";

import {
    Damping, ExcitationMode, HandTechnique, InstrumentRole, NoteDisplayType, StickTechnique, type IInstrumentMeta
} from "./core/ScoreBookDataModel.js";
import { builtInInstrumentIds } from "./core/BuiltInIds.js";

export const pastelColors: string[] = [
    "hsl(  0, 100%, 75%)",
    "hsl( 18, 100%, 75%)",
    "hsl( 36, 100%, 75%)",
    "hsl( 54, 100%, 75%)",
    "hsl( 72, 100%, 75%)",
    "hsl( 90, 100%, 75%)",
    "hsl(108, 100%, 75%)",
    "hsl(126, 100%, 75%)",
    "hsl(144, 100%, 75%)",
    "hsl(162, 100%, 75%)",
    "hsl(180, 100%, 75%)",
    "hsl(198, 100%, 75%)",
    "hsl(216, 100%, 75%)",
    "hsl(234, 100%, 75%)",
    "hsl(252, 100%, 75%)",
    "hsl(270, 100%, 75%)",
    "hsl(288, 100%, 75%)",
    "hsl(306, 100%, 75%)",
    "hsl(324, 100%, 75%)",
    "hsl(342, 100%, 75%)",
] as const;

const summerColors = [
    "hsl(193 82% 41%)",
    "hsl(12 95% 64%)",
    "hsl(250 40% 60%)",
    "hsl(174 77% 43%)",
    "hsl(333 90% 56%)",
    "hsl(50 96% 67%)",
    "hsl(207 48% 40%)",
    "hsl(24 90% 48%)",
    "hsl(179 88% 44%)",
    "hsl(350 82% 54%)",
    "hsl(229 34% 47%)",
    "hsl(45 96% 68%)",
    "hsl(5 90% 56%)",
    "hsl(152 52% 49%)",
    "hsl(320 44% 34%)",
    "hsl(35 96% 51%)",
    "hsl(182 84% 43%)",
    "hsl(27 96% 72%)",
    "hsl(354 70% 52%)",
    "hsl(205 52% 48%)",
] as const;

const colorOffset = 0;
const colors = summerColors;

/**
 * The instruments of a bateria. Each `id` is fixed: the baseline schema creates the instrument tags with these IDs, and
 * snapshots refer to the instruments by them. `typeId` is the instrument key of BananaDrum.
 */
export const bateriaInstruments: IInstrumentMeta[] = [{
    id: builtInInstrumentIds.agogo2Bell,
    typeId: "0",
    icon: agogo2Icon,
    displayOrder: 0,
    displayName: "Agogô 2-Bell",
    role: InstrumentRole.Voice,
    variants: [
        {
            id: "1",
            file: "Agogo_Low.mp3",
            symbol: {
                src: arrowDownIcon,
                shortDescription: "Low",
                description: "Low bell"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            noteLine: 2,
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "2",
            file: "Agogo_High.mp3",
            symbol: {
                src: arrowUpIcon,
                shortDescription: "High",
                description: "High bell"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            noteLine: 1,
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        }
    ],
    color: colors[(colorOffset + 0) % colors.length],
}, {
    id: builtInInstrumentIds.agogo4Bell,
    typeId: "a",
    icon: agogo4Icon,
    displayOrder: 1,
    displayName: "Agogô 4-Bell",
    role: InstrumentRole.Voice,
    variants: [
        {
            id: "1",
            file: "4_Bell_Agogo_Low_Low.mp3",
            symbol: {
                src: arrowDownWithLineIcon,
                shortDescription: "Lowest",
                description: "Lowest bell"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            noteLine: 4,
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "2",
            file: "4_Bell_Agogo_Low.mp3",
            symbol: {
                src: arrowHalfDownIcon,
                shortDescription: "Lower",
                description: "Lower bell"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            noteLine: 3,
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "3",
            file: "4_Bell_Agogo_High.mp3",
            symbol: {
                src: arrowHalfUpIcon,
                shortDescription: "Higher",
                description: "Higher bell"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            noteLine: 2,
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "4",
            file: "4_Bell_Agogo_High_High.mp3",
            symbol: {
                src: arrowUpWithLineIcon,
                shortDescription: "Highest",
                description: "Highest bell"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            noteLine: 1,
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        }
    ],
    color: colors[(colorOffset + 1) % colors.length],
}, {
    id: builtInInstrumentIds.chocalho,
    typeId: "1",
    icon: chocalhoIcon,
    displayOrder: 2,
    displayName: "Chocalho",
    role: InstrumentRole.Voice,
    variants: [
        {
            id: "1",
            file: "Chocalho_Accent.mp3",
            symbol: {
                src: xBigIcon,
                shortDescription: "Chocalho",
                description: "Chocalho"
            },
            characteristics: {
                excitationMode: ExcitationMode.Shaken,
                mainDisplayType: NoteDisplayType.Triangle,
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "2",
            file: "Chocalho_Ghost.mp3",
            symbol: {
                src: xSmallIcon,
                shortDescription: "Ghost",
                description: "Chocalho Ghost Note"
            },
            characteristics: {
                excitationMode: ExcitationMode.Shaken,
                mainDisplayType: NoteDisplayType.Triangle,
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: true },
        }
    ],
    color: colors[(colorOffset + 2) % colors.length]
}, {
    id: builtInInstrumentIds.tamborim,
    typeId: "2",
    icon: tamborimIcon,
    displayOrder: 3,
    displayName: "Tamborim",
    role: InstrumentRole.Voice,
    variants: [
        {
            id: "1",
            file: "Tamborim_Accent.mp3",
            symbol: {
                src: xBigIcon,
                shortDescription: "Accent",
                description: "Tamborim Accent"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Cross
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: true, ghost: false },
        },
        {
            id: "2",
            file: "Tamborim_Ghost.mp3",
            symbol: {
                src: xSmallIcon,
                shortDescription: "Ghost",
                description: "Tamborim Ghost Note"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Cross,
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: true },
        }
    ],
    color: colors[(colorOffset + 3) % colors.length]
}, {
    id: builtInInstrumentIds.repinique,
    typeId: "3",
    icon: repiStickIcon,
    displayOrder: 4,
    displayName: "Repinique",
    role: InstrumentRole.Carpet,
    variants: [
        {
            id: "1",
            file: "Repinique_Center.mp3",
            symbol: {
                src: xBigIcon,
                shortDescription: "Center"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: true, ghost: false },
        },
        {
            id: "2",
            file: "Repinique_Edge.mp3",
            symbol: {
                src: xSmallIcon,
                shortDescription: "Outer Area"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "3",
            file: "Repinique_Rimshot.mp3",
            symbol: {
                src: sunriseRaiseIcon,
                shortDescription: "Rimshot"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.RimShot,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "4",
            file: "Repinique_Rim.mp3",
            symbol: {
                src: rimIcon,
                shortDescription: "Rim"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Rim,
                mainDisplayType: NoteDisplayType.Cross
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "5",
            file: "Repinique_Buzz.mp3",
            symbol: {
                src: tripleSlashIcon,
                shortDescription: "Buzz"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.PressRoll,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "6",
            file: "Repinique_Hand.mp3",
            symbol: {
                src: oBigIcon,
                shortDescription: "Open"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                handTechnique: HandTechnique.Open,
                mainDisplayType: NoteDisplayType.Square
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "7",
            file: "Repinique_Slap.mp3",
            symbol: {
                src: sunRaysIcon,
                shortDescription: "Slap"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                handTechnique: HandTechnique.Slap,
                mainDisplayType: NoteDisplayType.Square
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: true, ghost: false },
        }
    ],
    color: colors[(colorOffset + 4) % colors.length]
}, {
    id: builtInInstrumentIds.repiniqueWhippySticks,
    typeId: "4",
    icon: repiWithWhippiesIcon,
    displayOrder: 5,
    displayName: "Repinique (Whippy Sticks)",
    role: InstrumentRole.Carpet,
    variants: [
        {
            id: "1",
            file: "Repinique_Whippy_Accent.mp3",
            symbol: {
                src: xBigIcon,
                shortDescription: "Normal"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: true, ghost: false },
        },
        {
            id: "2",
            file: "Repinique_Whippy_Ghost.mp3",
            symbol: {
                src: xSmallIcon,
                shortDescription: "Ghost"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: true },
        }
    ],
    color: colors[(colorOffset + 5) % colors.length]
}, {
    id: builtInInstrumentIds.caixa,
    typeId: "5",
    icon: caixaIcon,
    displayOrder: 6,
    displayName: "Caixa",
    role: InstrumentRole.Carpet,
    variants: [
        {
            id: "1",
            file: "Caixa_Accent.mp3",
            symbol: {
                src: xBigIcon,
                shortDescription: "Normal"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: true, ghost: false },
        },
        {
            id: "2",
            file: "Caixa_Ghost.mp3",
            symbol: {
                src: xSmallIcon,
                shortDescription: "Ghost"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: true },
        },
        {
            id: "3",
            file: "Caixa_Buzz.mp3",
            symbol: {
                src: tripleSlashIcon,
                shortDescription: "Press Roll"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.PressRoll,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "4",
            file: "Caixa_Rimshot.mp3",
            symbol: {
                src: sunriseRaiseIcon,
                shortDescription: "Rimshot"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.RimShot,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
    ],
    color: colors[(colorOffset + 6) % colors.length]
}, {
    id: builtInInstrumentIds.timbau,
    typeId: "6",
    icon: timbauIcon,
    displayOrder: 7,
    displayName: "Timbau",
    role: InstrumentRole.HandRhythm,
    variants: [
        {
            id: "1",
            file: "Timbau_Open.mp3",
            symbol: {
                src: oBigIcon,
                shortDescription: "Open"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                handTechnique: HandTechnique.Open,
                mainDisplayType: NoteDisplayType.Square
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "2",
            file: "Timbau_Slap.mp3",
            symbol: {
                src: sunRaysIcon,
                shortDescription: "Slap"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                handTechnique: HandTechnique.Slap,
                mainDisplayType: NoteDisplayType.Square
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: true, ghost: false },
        },
        {
            id: "3",
            file: "Timbau_Bass.mp3",
            symbol: {
                src: oBigClosedIcon,
                shortDescription: "Bass"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                handTechnique: HandTechnique.Heel,
                mainDisplayType: NoteDisplayType.Square
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        }
    ],
    color: colors[(colorOffset + 7) % colors.length]
}, {
    id: builtInInstrumentIds.surdoThird,
    typeId: "7",
    icon: highSurdoIcon,
    displayOrder: 8,
    displayName: "Surdo 3ª",
    role: InstrumentRole.GroundRhythm,
    variants: [
        {
            id: "1",
            file: "High_Surdo_Accent.mp3",
            symbol: {
                src: oBigIcon,
                shortDescription: "Center"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "2",
            file: "High_Surdo_Muted.mp3",
            symbol: {
                src: oBigClosedIcon,
                shortDescription: "Muted"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Muted, builtInAccent: false, ghost: false },
        }
    ],
    color: colors[(colorOffset + 8) % colors.length]
}, {
    id: builtInInstrumentIds.surdoSecond,
    typeId: "8",
    icon: midSurdoIcon,
    displayOrder: 9,
    displayName: "Surdo 2ª",
    role: InstrumentRole.GroundRhythm,
    variants: [
        {
            id: "1",
            file: "Mid_Surdo_Accent.mp3",
            symbol: {
                src: oBigIcon,
                shortDescription: "Center"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "2",
            file: "Mid_Surdo_Muted.mp3",
            symbol: {
                src: oBigClosedIcon,
                shortDescription: "Muted"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Muted, builtInAccent: false, ghost: false },
        }
    ],
    color: colors[(colorOffset + 9) % colors.length]
}, {
    id: builtInInstrumentIds.surdoFirst,
    typeId: "9",
    icon: lowSurdoIcon,
    displayOrder: 10,
    displayName: "Surdo 1ª",
    role: InstrumentRole.GroundRhythm,
    variants: [
        {
            id: "1",
            file: "Low_Surdo_Accent.mp3",
            symbol: {
                src: oBigIcon,
                shortDescription: "Center"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false },
        },
        {
            id: "2",
            file: "Low_Surdo_Muted.mp3",
            symbol: {
                src: oBigClosedIcon,
                shortDescription: "Muted"
            },
            characteristics: {
                excitationMode: ExcitationMode.Struck,
                stickTechnique: StickTechnique.Normal,
                mainDisplayType: NoteDisplayType.Oval
            },
            sampleProfile: { builtInDamping: Damping.Muted, builtInAccent: false, ghost: false },
        }
    ],
    color: colors[(colorOffset + 10) % colors.length]
}];
