import { test as base, expect } from '@playwright/test';
import { HOST, startServer } from './support/server.mjs';
import { cookieFor, freshProvider, installGuards, seedUser } from './support/helpers.mjs';

export const test = base.extend({
  server: [async ({}, use) => {
    const server = await startServer();
    await use(server);
    await server.close();
  }, { scope: 'worker' }],

  baseURL: async ({ server }, use) => use(server.origin),

  // Fresh database, game world, provider doubles and empty mailbox for every test.
  app: async ({ server }, use) => {
    const fresh = server.reset();
    const app = { ...fresh, origin: server.origin, env: server.env, server, provider: freshProvider() };
    await use(app);
    // Nothing may have been refused by the Worker-side guard unless the test provoked it.
    if (!app.allowBlocked) expect(server.blocked, 'the Worker tried to reach an origin').toEqual([]);
  },

  context: async ({ context, app }, use) => {
    await installGuards(context, app);
    await use(context);
    if (!context.allowExternal) expect(context.external, 'the browser tried to leave the test origin').toEqual([]);
  },

  // Opens an extra, independent browser context (own cookies), optionally signed in as a
  // seeded user. Failure screenshots are attached for these too.
  open: async ({ browser, app, contextOptions }, use, testInfo) => {
    const opened = [];
    await use(async (user) => {
      const context = await browser.newContext({ ...contextOptions, baseURL: app.origin, ignoreHTTPSErrors: true,
        serviceWorkers: 'block' });
      await installGuards(context, app);
      if (user) await context.addCookies([cookieFor(app, user)]);
      const page = await context.newPage();
      opened.push({ context, page });
      return { context, page };
    });
    for (const { context, page } of opened) {
      if (testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach('screenshot-' + opened.indexOf(opened.find((o) => o.page === page)),
          { body: await page.screenshot({ mask: [page.locator('.token-once, [data-friends-own-code], #friends-code, [data-invite-link]')] })
            .catch(() => Buffer.alloc(0)), contentType: 'image/png' });
      }
      if (!context.allowExternal) expect(context.external, 'the browser tried to leave the test origin').toEqual([]);
      await context.close();
    }
  },

  seed: async ({ app }, use) => use((options) => seedUser(app, options)),
});

export { expect, HOST };
