/**
 * The comparison through the real runner: with no Claude CLI the preview refuses and nothing starts; with the fake
 * CLI (tests/fixtures/describe-cli.mjs) at ~/.local/bin/claude one scenario runs through runContained, and the
 * recorded argv shows the isolated flags (no tools, no MCP, no settings, no session kept) on every writer and judge
 * call. The app looks for the CLI only at that temp path, so a Claude installed on this machine never counts. No
 * real model runs. HOME and PATH are set before server.js loads.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir } from './fixtures/cleanup.mjs';
import { describeCli } from './fixtures/describe-cli.mjs';
import { judgeAnswer, makeCases, makeRepo } from './fixtures/harness-scenarios.mjs';

const realBefore = snapshotRealHomes();
const home = fs.realpathSync(tempDir('acs-harness-wire-'));
process.env.HOME = home;
process.env.ACS_SUITE = 'offline';
process.env.PATH = `${path.dirname(process.execPath)}:/usr/bin:/bin`;

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${String(detail).slice(0, 1500)}` : ''}`); }
};
const J = JSON.stringify;
const work = fs.realpathSync(tempDir('acs-harness-wire-work-'));
const repo = makeRepo(path.join(work, 'project'));
const cases = makeCases(path.join(work, 'cases'), repo);
const write = (rel, text) => { const f = path.join(home, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
write('.claude/CLAUDE.md', 'CURRENT RULES\n');
write('.agent-config-studio/roles.json', J({ version: 2, roles: { judge: { use: ['opus'] } } }));

const { createApp } = await import('../server.js');
const { locateBinary } = await import('../lib/harness.js');
const { server } = createApp({ harnessLocate: () => locateBinary('claude', [path.join(home, '.local', 'bin', 'claude')]) });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://localhost:${server.address().port}`;
const req = async (method, route, body) => {
  const r = await fetch(`${base}${route}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : J(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
await req('POST', '/api/harness/scenario-folders', { action: 'add', path: cases });
const id = (await req('GET', '/api/harness/scenarios')).body.scenarios.find((s) => s.caseId === 'case-1').id;
const plan = { scenarioIds: [id], sourceId: 'claude-global', candidateText: 'EDITED RULES\n', family: 'sonnet', effort: 'low' };

console.log('\nharness compare wiring: no CLI');
{
  const src = (await req('GET', '/api/harness/sources')).body;
  ok('no model is offered, and the reason is given', J(src.models.families) === '[]' && /not installed/.test(src.models.why), J(src.models));
  const p = await req('POST', '/api/harness/comparisons/preview', plan);
  ok('the preview refuses', p.status === 400 && /not installed/.test(p.body.error), J(p.body));
  const s = await req('POST', '/api/harness/comparisons/start', { token: 'b'.repeat(32) });
  ok('…and nothing starts', s.status === 410 && !fs.existsSync(path.join(home, '.agent-config-studio', 'harness', 'comparisons')), J(s.body));
}

console.log('\nharness compare wiring: through runContained');
{
  const cli = describeCli(path.join(home, '.local', 'bin', 'claude'));
  const dir = path.dirname(cli);
  // One reply for every call: as the brief it holds "widget"; as the judge's answer it parses.
  fs.writeFileSync(path.join(dir, 'mode.json'), J({ kind: 'ok', reply: judgeAnswer({ better: 'same', quote: 'widget' }) }));
  const p = await req('POST', '/api/harness/comparisons/preview', plan);
  ok('with the CLI the preview answers', p.status === 200 && p.body.calls.length === 3, J(p.body).slice(0, 300));
  const s = await req('POST', '/api/harness/comparisons/start', { token: p.body.token });
  let rec = null;
  for (let i = 0; i < 400; i++) {
    rec = (await req('GET', `/api/harness/comparison?id=${s.body.id}`)).body;
    if (rec.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 50));
  }
  ok('the scenario runs to the end', rec.status === 'done' && rec.scenarios[0].status === 'done' && rec.scenarios[0].verdict.verdict, J(rec.scenarios?.[0]).slice(0, 600));
  const argvs = fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const has = (a, seq) => a.some((_, i) => seq.every((x, j) => a[i + j] === x));
  ok('three calls, each tool-less: --tools "" and --strict-mcp-config', argvs.length === 3 && argvs.every((a) => has(a, ['--tools', '']) && a.includes('--strict-mcp-config')), J(argvs));
  ok('…and isolated: no user, project or local settings, hooks or CLAUDE.md (--setting-sources=), no session kept, never --bare',
    argvs.every((a) => a.includes('--setting-sources=') && a.includes('--no-session-persistence') && !a.includes('--bare')), J(argvs));
  ok('…writers on the chosen model and effort, the judge on its own', argvs.filter((a) => has(a, ['--model', 'claude-sonnet-5']) && has(a, ['--effort', 'low'])).length === 2
    && argvs.filter((a) => has(a, ['--model', 'claude-opus-5-5'])).length === 1, J(argvs));
  ok('no folder a call ran in is left behind', !fs.readdirSync(os.tmpdir()).some((n) => n.startsWith('acs-harness-call-')));
}

server.close();
assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
