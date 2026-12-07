import { env } from "node:process";

import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
    testDir: "./tests/e2e",
    timeout: 30_000,
    expect: {
        timeout: 10_000,
    },
    fullyParallel: true,
    retries: env.CI ? 1 : 0,
    reporter: [["list"], ["html", { open: "never" }]],
    use: {
        baseURL: "http://127.0.0.1:4173",
        trace: "on-first-retry",
        screenshot: "only-on-failure",
        video: "retain-on-failure",
        // The stored settings mute the app: WebKit plays audio through the machine's output, and no test listens.
        storageState: "tests/e2e/storage-state.json",
    },
    webServer: {
        command: env.CI ? "npm run serve:e2e" : "npm run build && npm run serve:e2e",
        url: "http://127.0.0.1:4173",
        reuseExistingServer: false,
        timeout: 120_000,
    },
    projects: [
        {
            name: "chromium",
            use: { ...devices["Desktop Chrome"] },
        },
        {
            // The app has to run in Safari, most of all on iOS, where the released engine arrives last. Running the
            // suite against WebKit catches syntax and engine behaviour the Chromium run cannot see. The viewport
            // stays the desktop one: the suite asserts the desktop layout, and a phone viewport switches the app to
            // its compact layout, which these tests do not describe.
            name: "webkit",
            use: { ...devices["Desktop Safari"] },
        },
    ],
    snapshotPathTemplate: "tests/__snapshots__/{testFilePath}/{arg}{ext}",
});
