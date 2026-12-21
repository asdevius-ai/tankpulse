import { defineConfig, devices } from '@playwright/test';

const CI = Boolean(process.env.CI);

// Browser tests of the site against the isolated HTTPS fixture in e2e/support. They need no
// secrets and no network: see project-docs/TESTING.md#phase-051--playwright-e2e.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.mjs',
  outputDir: 'e2e-results/artifacts',
  fullyParallel: true,
  workers: CI ? 2 : 3,
  // A failing test is investigated, never repeated until it passes.
  retries: 0,
  forbidOnly: CI,
  timeout: 60_000,
  expect: { timeout: 7_000 },
  reporter: [['list'], ['html', { outputFolder: 'e2e-results/report', open: 'never' }]],
  use: {
    ...devices['Desktop Chrome'],
    // Only for failures: traces hold cookies and request bodies of synthetic users.
    // Off in CI: auth traces hold cookies, CSRF tokens and request bodies. Set E2E_TRACE=1 to
    // record them (they are scanned before CI may upload anything, see e2e/scripts).
    trace: process.env.E2E_TRACE ? 'retain-on-failure' : CI ? 'off' : 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    ignoreHTTPSErrors: true, // self-signed certificate of the fixture
    serviceWorkers: 'block',
    launchOptions: {
      // Layer 3, inside Chromium and independent of Playwright routing: hostnames other than
      // localhost do not resolve, and everything that is not loopback (IP literals,
      // WebSocket, redirects) is sent to a closed local port, so it fails before any socket
      // leaves the machine. This is a browser-level guarantee, not an operating-system one.
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
      proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1' },
    },
  },
  // One project today. Later: a mobile project (devices['Pixel 7']) and further browsers.
  projects: [{ name: 'chromium' }],
});
