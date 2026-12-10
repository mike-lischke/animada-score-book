/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/**
 * The reasons the backend states for a refused request. A code is wording-free: the client renders it through its
 * message catalog in the language the user picked (see ADR-0025). The values are part of the wire format, so they
 * never change once released, and a removed value is not reused.
 */
export enum ApiErrorCode {
    /** The email address or the password does not match an account. */
    InvalidCredentials = "invalidCredentials",
}
