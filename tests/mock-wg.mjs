// Minimal mock of the Wargaming API for local end-to-end runs of the Worker.
// State can be changed via POST /_play {account_id, tank_id, win, damage, frags, spotted, def, survived, xp, lagTanks}
//   lagTanks: true → account counter grows now, tanks/stats only after POST /_flush
import http from 'node:http';

const PORT = Number(process.argv[2] || 8790);
const accounts = {
  1001: { nickname: 'TestOne', battles: 100, last: 1_700_000_000, tanks: { 1: z(60), 33: z(40) }, pending: [] },
  1002: { nickname: 'TestTwo', battles: 50, last: 1_700_000_000, tanks: { 1: z(50) }, pending: [] },
};
function z(b) {
  return { battles: b, wins: Math.floor(b / 2), losses: b - Math.floor(b / 2), damage_dealt: b * 1000, spotted: b, frags: b, dropped_capture_points: b, survived_battles: Math.floor(b / 3), xp: b * 500 };
}

function applyBattle(a, x) {
  const t = (a.tanks[x.tank_id] ||= z(0));
  t.battles++;
  if (x.win) t.wins++;
  else t.losses++;
  t.damage_dealt += x.damage || 0;
  t.frags += x.frags || 0;
  t.spotted += x.spotted || 0;
  t.dropped_capture_points += x.def || 0;
  t.survived_battles += x.survived ? 1 : 0;
  t.xp += x.xp || 0;
}

const ok = (res, data, meta = {}) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: 'ok', meta, data }));
};

http
  .createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const x = body ? JSON.parse(body) : {};
      if (u.pathname === '/_play') {
        const a = accounts[x.account_id];
        a.battles++;
        a.last = Math.floor(Date.now() / 1000) - 5;
        if (x.lagTanks) a.pending.push(x);
        else applyBattle(a, x);
        return ok(res, { battles: a.battles });
      }
      if (u.pathname === '/_flush') {
        for (const a of Object.values(accounts)) {
          for (const x of a.pending) applyBattle(a, x);
          a.pending = [];
        }
        return ok(res, {});
      }
    }
    if (u.pathname === '/wot/account/list/') {
      const s = u.searchParams.get('search');
      const hit = Object.entries(accounts).find(([, a]) => a.nickname.toLowerCase() === s.toLowerCase());
      return ok(res, hit ? [{ account_id: Number(hit[0]), nickname: hit[1].nickname }] : []);
    }
    if (u.pathname === '/wot/account/info/') {
      const out = {};
      for (const id of u.searchParams.get('account_id').split(',')) {
        const a = accounts[id];
        out[id] = a ? { nickname: a.nickname, last_battle_time: a.last, updated_at: a.last, statistics: { random: { battles: a.battles } } } : null;
      }
      return ok(res, out);
    }
    if (u.pathname === '/wot/tanks/stats/') {
      const id = u.searchParams.get('account_id');
      const a = accounts[id];
      return ok(res, { [id]: Object.entries(a.tanks).map(([tid, r]) => ({ tank_id: Number(tid), random: { ...r } })) });
    }
    res.writeHead(404);
    res.end('{}');
  })
  .listen(PORT, () => console.log(`mock WG on ${PORT}`));
