// Site configuration. Both values are public by design.
export const CONFIG = {
  // Cloudflare Worker URL (no trailing slash).
  // For local testing: localStorage.setItem('api_base', 'http://127.0.0.1:8787')
  API_BASE: localStorage.getItem('api_base') || 'https://wn8-tracker.koshyk-connector.workers.dev',
  // Wargaming application_id for browser requests (separate from the backend one).
  WG_APP_ID: '6ade12a6f50d9884af317a0ec3379806',
  WG_API: 'https://api.worldoftanks.eu/wot',
  REPO_URL: 'https://github.com/asdevius-ai/wot-wn8-tracker',
};
