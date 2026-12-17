import { handleRequest } from './api.js';
import { poll } from './poll.js';

export default {
  async fetch(req, env, ctx) {
    return handleRequest(req, env, ctx, { poll });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(poll(env, Math.floor(event.scheduledTime / 1000)));
  },
};
