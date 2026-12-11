/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { ComponentChild } from "preact";

import appLicense from "../../../../License.txt?raw";
import { Messages } from "../../../i18n/Messages.js";
import { UIComponent } from "../framework/UIComponent.js";

const libraries = [
    ["Apache-2.0", "Material Design Icons (@mdi/js)"],
    ["BSD-3-Clause", "wavesurfer.js"],
    ["MIT", "Preact, classnames, Tailwind CSS, daisyUI, jsonwebtoken, mime-types, mysql2"],
    ["MIT-0", "Nodemailer"],
    ["MPL-2.0", "Mediabunny, @mediabunny/mp3-encoder"],
];

export class LicensesAndCredits extends UIComponent {
    public render(): ComponentChild {
        const fontNotices = `${import.meta.env.BASE_URL}fonts/smufl/README.md`;
        const libraryItems = libraries.map(([license, names]) => {
            return <li key={license}><strong>{license}:</strong> {names}</li>;
        });

        return (
            <>
                <h2 className="releaseNotesHeading">Animada Score Book</h2>
                <pre className="license-text">{appLicense}</pre>
                <h2 className="releaseNotesHeading">{Messages.text("credits.instrumentIcons")}</h2>
                <p className="releaseNotesParagraph">
                    <a href="https://bananadrum.net" target="_blank" rel="noopener noreferrer">BananaDrum</a>
                    {" — James Stevenson (MIT)"}
                </p>
                <h2 className="releaseNotesHeading">{Messages.text("credits.musicFonts")}</h2>
                <p className="releaseNotesParagraph">
                    <a href={fontNotices} target="_blank" rel="noopener noreferrer">SMuFL &amp; Petaluma Script</a>
                    {" — SIL Open Font License 1.1"}
                </p>
                <h2 className="releaseNotesHeading">{Messages.text("credits.libraries")}</h2>
                <ul className="license-libraries">{libraryItems}</ul>
            </>
        );
    }
}
