/**
 * GET /api/harness through the real server in a temp HOME: 200 with every section, counts from that
 * home's logs, a cross-origin read refused, no other method answered, and nothing written to the temp home
 * or the real one. HOME is redirected before server.js loads.
 */
import fs from 'node:fs';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';

const realBefore = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-harness-route-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';
delete process.env.CODEX_HOME;
delete process.env.GROK_HOME;

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
console.log('\nharness/route');

const recent = new Date(Date.now() - 86400000).toISOString();
const logDir = path.join(home, '.agent-config-studio', 'review-log');
fs.mkdirSync(logDir, { recursive: true });
fs.writeFileSync(path.join(logDir, 'review-log.jsonl'), `${JSON.stringify({ type: 'review', kind: 'review', ts: recent, branch: 'route-branch' })}\n`);
fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), '# rules\n');

const tree = (dir) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); out.push(`${p}:${e.isFile() ? fs.readFileSync(p, 'utf8') : 'd'}`); if (e.isDirectory()) walk(p); } };
  walk(dir);
  return out.sort().join('\n');
};

const { createApp } = await import('../server.js');
const { server } = createApp();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://localhost:${server.address().port}`;
// The server writes its own state on start (roots, setup); the route must add nothing after that.
const before = tree(home);

const res = await fetch(`${base}/api/harness`);
const body = await res.json();
ok('GET /api/harness answers 200 with JSON', res.status === 200 && /json/.test(res.headers.get('content-type') || ''), res.status);
ok('…with roles, workflow, instructions, sources, evidence, scenarios and results',
  ['roles', 'workflow', 'instructions', 'sources', 'evidence', 'scenarios', 'results'].every((k) => body[k] && typeof body[k] === 'object'), Object.keys(body).join(','));
ok('…read from this home: the review it logged and its instruction file', body.evidence.reviews.reviews === 1 && body.evidence.branches[0]?.branch === 'route-branch'
  && body.instructions.files.find((f) => f.harness === 'claude').exists === true && body.instructions.files.find((f) => f.harness === 'claude').path === path.join(home, '.claude', 'CLAUDE.md'),
  JSON.stringify(body.evidence.reviews));
ok('…missing logs say so', body.evidence.logs.find((l) => l.key === 'build-log').present === false && body.evidence.builds.count === 0);
ok('…and the scenario slots are empty for now', JSON.stringify(body.scenarios.comparable) === '[]' && JSON.stringify(body.results.comparisons) === '[]');

const cross = await fetch(`${base}/api/harness`, { headers: { origin: 'http://evil.example' } });
ok('a cross-origin read is refused', cross.status === 403, cross.status);
const post = await fetch(`${base}/api/harness`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
ok('no other method is answered', post.status === 404 || post.status === 405 || post.status === 403, post.status);
ok('the route wrote nothing in the temp home', tree(home) === before);

server.close();
assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
