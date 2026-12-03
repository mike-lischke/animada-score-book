/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { env } from "node:process";

// The archive classes reach the Auth module for the built-in group names, and Auth refuses to load without a secret.
// These tests plan and apply archives only; they never issue a token, so a fixed placeholder is enough. This module
// has to be imported before anything that reaches Auth.
env.JWT_SECRET ??= "e2e-archive-test-secret";
