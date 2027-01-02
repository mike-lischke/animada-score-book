/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { getSharedAudioContext } from "./audio-context.js";
import { LoadAudioError, type LoadAudioStage } from "./LoadAudioError.js";

/** Loads and decodes audio files from the public sound library. */
export class AudioFile {
    /** Base folder for audio files under the public assets, independent of the document's own location. */
    private static readonly soundBasePath = `${import.meta.env.BASE_URL}sounds`;

    /**
     * Loads and decodes an audio file from the public `sounds/` folder.
     *
     * @param filename The file name under the `sounds` directory.
     *
     * @returns A promise resolving to the decoded `AudioBuffer`.
     */
    public static async loadSound(filename: string): Promise<AudioBuffer> {
        const filepath = `${AudioFile.soundBasePath}/${filename}`;

        const createLoadAudioError = (message: string, stage: LoadAudioStage, cause?: unknown) => {
            return new LoadAudioError(message, {
                stage,
                filename,
                filepath,
                responseUrl: response.url,
                status: response.status,
                statusText: response.statusText,
                contentType: response.headers.get("content-type"),
                contentLength: response.headers.get("content-length"),
                cause,
            });
        };

        let response: Response;

        try {
            response = await fetch(filepath);
        } catch (cause) {
            throw createLoadAudioError("Network error while fetching audio file.", "fetch", cause);
        }

        if (!response.ok) {
            throw createLoadAudioError("HTTP error while fetching audio file.", "http");
        }

        const arrayBuffer = await response.arrayBuffer().catch((cause: unknown) => {
            throw createLoadAudioError("Failed to read response as ArrayBuffer.", "read-array-buffer", cause);
        });

        try {
            return await getSharedAudioContext().decodeAudioData(arrayBuffer);
        } catch (cause) {
            throw createLoadAudioError("Failed to decode audio data.", "decode-audio", cause);
        }
    }
}
