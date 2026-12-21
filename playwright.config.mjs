import { defineConfig, devices } from '@playwright/test';

const CI = Boolean(process.env.CI);

// Browser tests of the site against the isolated HTTPS fixture in e2e/support. They need no
// secrets and no network: see project-docs/TESTING.md#phase-051--playwright-e2e.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.mjs',
  outputDir: 'e2e-results/artifacts',
  fullyParallel: true,
  workers: CI ? 2 : undefined,
  // A failing test is investigated, never repeated until it passes.
  retries: 0,
  forbidOnly: CI,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: [['list'], ['html', { outputFolder: 'e2e-results/report', open: 'never' }]],
  use: {
    ...devices['Desktop Chrome'],
    // Only for failures: traces hold cookies and request bodies of synthetic users.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    ignoreHTTPSErrors: true, // self-signed certificate of the fixture
    serviceWorkers: 'block',
    launchOptions: {
      // Layer 3: the browser itself resolves localhost and nothing else.
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
    },
  },
  // One project today. Later: a mobile project (devices['Pixel 7']) and further browsers.
  projects: [{ name: 'chromium' }],
});
