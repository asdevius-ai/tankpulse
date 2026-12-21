import { test as base, expect } from '@playwright/test';
import { HOST, startServer } from './support/server.mjs';

// The Chromium contexts may talk to the test origin only. Everything else is aborted and
// recorded, so a test can prove nothing left the box.
export const test = base.extend({
  server: [async ({}, use) => {
    const server = await startServer();
    await use(server);
    await server.close();
  }, { scope: 'worker' }],

  baseURL: async ({ server }, use) => use(server.origin),

  // Fresh database, fresh provider doubles, empty mailbox for every test.
  app: async ({ server }, use) => {
    const fresh = server.reset();
    await use({ ...fresh, origin: server.origin, env: server.env, server });
  },

  context: async ({ context, app }, use) => {
    const external = [];
    context.external = external;
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === app.origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
      external.push(url.origin);
      return route.abort('blockedbyclient');
    });
    await use(context);
  },
});

export { expect, HOST };
