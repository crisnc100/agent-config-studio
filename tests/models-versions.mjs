/**
 * A family's version saved as its own pinned families.json entry, for one role: the "version of" rule, what the
 * Models view offers, saving through the real server (and every refusal leaving the file's bytes alone), switching a
 * role to it and back, what a reset, override, accept or sync on the family leaves alone, removal while in use, and
 * pauses, usage limits and vendor checks holding it like its family. Temp HOMEs only; the server and model-id run
 * as child processes.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotRealHomes, assertRealHomesUnchanged } from './real-home.mjs';
import { tempDir, track } from './fixtures/cleanup.mjs';
import { claudeModel, codexModel, defaultCatalogs, seedHome, writeCodexCatalog } from './fixtures/models-home.mjs';

const realBefore = snapshotRealHomes();
process.env.HOME = fs.realpathSync(tempDir('acs-versions-proc-'));
const { familiesPath, loadRegistry, versionOf } = await import('../lib/models.js');
const { pickRole, pausedBy, resolveRole } = await import('../lib/roles.js');
const { pauseEffect } = await import('../lib/pause.js');
const { readCatalogs } = await import('../lib/models-catalog.js');
const { saveVersion, syncFamilies } = await import('../lib/models-panel.js');

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'model-id');
const DEFAULTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'models.default.json'), 'utf8'));
const OPUS = DEFAULTS.models.opus;
const NEXT = 'claude-opus-5-6';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};
const J = JSON.stringify;
const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof body === 'string' ? body : J(body)); };
const studio = (h, name) => path.join(h, '.agent-config-studio', name);
const bytes = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const families = (h) => JSON.parse(fs.readFileSync(familiesPath(h), 'utf8')).families;
const run = (h, ...args) => {
  const r = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: { HOME: h, PATH: '/usr/bin:/bin', MODEL_ID_USAGE_REFRESH_TIMEOUT_MS: '1' } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const role = (h, name) => { const r = run(h, '--role', name, '--json'); try { return JSON.parse(r.out); } catch { return { raw: r }; } };

/** Every role that names opus, each with its own effort, so a switch on one must leave the others exactly as they were. */
const ROLES = {
  reviewer: { use: [{ family: 'opus', effort: 'xhigh' }, 'astra'], effort: 'high' },
  builder: { use: [{ family: 'opus', effort: 'medium' }, 'astra'] },
  judge: { use: ['sol', { family: 'opus', effort: 'xhigh' }] },
  advisor: { use: ['fable'], alt: { family: 'opus', effort: 'high' } },
};
const OTHERS = ['builder', 'judge', 'advisor'];
const opusIn = (r) => [...(r.members || []), ...(r.altMember ? [r.altMember] : [])].filter((m) => m.family === 'opus').map((m) => `${m.id}/${m.effort}`);

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
}
async function startStudio(h) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: { HOME: h, PORT: String(port), PATH: [path.join(h, '.local', 'bin'), path.dirname(process.execPath), '/usr/bin', '/bin'].join(':'), TMPDIR: os.tmpdir() },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  track(child);
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const base = `http://localhost:${port}`;
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    if (child.exitCode !== null) break;
    try { up = (await fetch(`${base}/api/health`)).ok; } catch {}
    if (!up) await new Promise((r) => setTimeout(r, 100));
  }
  const strict = { origin: base, 'sec-fetch-site': 'same-origin' };
  const post = async (route, body, headers = strict) => {
    const r = await fetch(`${base}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: J(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  /** A write with the server's confirm round-trip: the first answer must write nothing when it asks. */
  const confirmed = async (route, body, file) => {
    const before = bytes(file);
    let r = await post(route, body);
    if (r.body?.needsConfirm) {
      if (bytes(file) !== before) return { ...r, wroteBeforeConfirm: true };
      r = await post(route, { ...body, confirm: true });
    }
    return r;
  };
  const get = async (route) => (await fetch(`${base}${route}`, { headers: strict })).json();
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const gone = new Promise((r) => child.once('exit', r));
      child.kill('SIGINT');
      await gone;
    }
  };
  return { up, out: () => out, base, post, confirmed, get, stop };
}
const rowOf = (view, family) => view.rows.find((r) => r.family === family);
/** Swap one family for another in a role's lineup through the roles route, keeping order and efforts. */
async function swapIn(srv, name, from, to) {
  const v = await srv.get('/api/models/roles');
  const r = v.roles.find((x) => x.name === name);
  const use = r.members.map((m) => {
    const family = m.family === from ? to : m.family;
    return m.own ? { family, effort: m.own } : family;
  });
  return srv.post('/api/models/roles/set', { name, fields: { use, effort: r.effort, alt: r.altMember ? (r.altMember.own ? { family: r.altMember.family, effort: r.altMember.own } : r.altMember.family) : '', note: r.note }, base: v.base });
}

console.log('\nmodels/versions: one rule for "a version of"');
{
  const reg = loadRegistry({ home: fs.realpathSync(tempDir('acs-versions-')) });
  ok('the shipped -prev families are versions of their family', versionOf('fable-prev', reg.registry) === 'fable' && versionOf('sol-prev', reg.registry) === 'sol'
    && versionOf('grok-prev', reg.registry) === 'grok', J(['fable-prev', 'sol-prev', 'grok-prev'].map((f) => versionOf(f, reg.registry))));
  ok('a family that tracks is no version, and neither is an unknown name', versionOf('opus', reg.registry) === null && versionOf('nope', reg.registry) === null);
  const reg2 = { models: { ...reg.registry.models, opuspinned: NEXT, opusfollow: NEXT }, families: { ...reg.registry.families, opuspinned: { track: false }, opus: { track: false } } };
  ok('a pinned entry whose id names opus is a version of opus', versionOf('opuspinned', reg2) === 'opus');
  ok('a pinned opus is still opus (its id names itself)', versionOf('opus', reg2) === null);
  ok('an entry that tracks is no version, whatever its id names', versionOf('opusfollow', reg2) === null);
}

console.log('\nmodels/versions: the view offers known versions, nothing typed');
{
  const h = seedHome({ prefix: 'acs-versions-view-' });
  const srv = await startStudio(h);
  try {
    ok('studio starts', srv.up, srv.out());
    const v = await srv.get('/api/models');
    const opus = rowOf(v, 'opus');
    ok('opus is no version and lists its versions newest first, by name and id', opus.versionOf === null
      && J(opus.versions.map((x) => x.id)) === J([NEXT, OPUS, 'claude-opus-5']) && opus.versions[0].displayName === 'Opus 5.6', J(opus.versions));
    ok('...none saved yet', opus.versions.every((x) => x.savedAs === null));
    ok('...and a free <family>pinned name is suggested', opus.suggestedName === 'opuspinned', opus.suggestedName);
    const sol = rowOf(v, 'sol');
    ok('a hidden list model is not offered; the shipped sol-prev holds its id', !sol.versions.some((x) => x.id === 'gpt-7-sol')
      && sol.versions.find((x) => x.id === DEFAULTS.models['sol-prev'])?.savedAs === 'sol-prev', J(sol.versions));
    const prev = rowOf(v, 'fable-prev');
    ok('a version row says which family it belongs to and offers nothing to save', prev.versionOf === 'fable' && prev.versions === undefined, J(prev));
    const haiku = rowOf(v, 'haiku');
    ok('the shipped default and current id are offered even when the list lacks them', haiku.versions.some((x) => x.id === DEFAULTS.models.haiku && x.displayName === null), J(haiku.versions));
  } finally { await srv.stop(); }
}

console.log('\nmodels/versions: save 5.6 while opus stays on 5.5, and use it in one role');
{
  const h = seedHome({ prefix: 'acs-versions-a1-' });
  write(studio(h, 'roles.json'), { version: 2, roles: ROLES });
  const before = Object.fromEntries(OTHERS.map((n) => [n, opusIn(role(h, n))]));
  ok('(every opus role starts on the shipped opus)', Object.values(before).every((x) => x.length === 1 && x[0].startsWith(`${OPUS}/`)), J(before));
  const srv = await startStudio(h);
  try {
    const famFile = familiesPath(h);
    const r = await srv.confirmed('/api/models/version', { family: 'opus', id: NEXT, name: 'opuspinned' }, famFile);
    ok('save answers saved, writing nothing before a confirm it asked for', r.status === 200 && r.body?.saved === true && !r.wroteBeforeConfirm, J(r));
    const text = bytes(famFile);
    const doc = JSON.parse(text);
    ok('families.json holds one pinned entry and nothing else', J(Object.keys(doc)) === J(['version', 'families']) && J(Object.keys(doc.families)) === J(['opuspinned'])
      && doc.families.opuspinned.id === NEXT && doc.families.opuspinned.track === false && typeof doc.families.opuspinned.addedAt === 'string', text);
    ok('models.json is not written', !fs.existsSync(studio(h, 'models.json')));
    ok('model-id opus still prints the family id; opuspinned prints 5.6', run(h, 'opus').out === `${OPUS}\n` && run(h, 'opuspinned').out === `${NEXT}\n`);
    const v = await srv.get('/api/models');
    ok('opus lists 5.6 as saved as opuspinned; the row says it is a version of opus', rowOf(v, 'opus').versions.find((x) => x.id === NEXT)?.savedAs === 'opuspinned'
      && rowOf(v, 'opuspinned').versionOf === 'opus' && rowOf(v, 'opuspinned').track === false);
    ok('opus keeps its update alert to 5.6', rowOf(v, 'opus').alerts.some((a) => a.kind === 'update' && a.candidate === NEXT), J(rowOf(v, 'opus').alerts));
    const sw = await swapIn(srv, 'reviewer', 'opus', 'opuspinned');
    ok('switching only the reviewer\'s opus saves', sw.status === 200 && sw.body?.saved !== false, J(sw));
    const rv = role(h, 'reviewer');
    ok('model-id --role reviewer → opuspinned, 5.6, xhigh, first as before', rv.family === 'opuspinned' && rv.id === NEXT && rv.effort === 'xhigh'
      && J(rv.use) === J(['opuspinned', 'astra']), J(rv));
    const after = Object.fromEntries(OTHERS.map((n) => [n, opusIn(role(h, n))]));
    ok('every other role that uses opus still resolves 5.5 at its own effort', J(after) === J(before), J({ before, after }));

    console.log('\nmodels/versions: the family moves; the saved version and its role do not');
    const pinnedBytes = bytes(famFile);
    const acc = await srv.post('/api/models/accept', { family: 'opus', key: `update:${NEXT}` });
    ok('accepting opus\'s update saves', acc.status === 200 && acc.body?.saved === true, J(acc));
    ok('...families.json is byte for byte unchanged and the reviewer still runs opuspinned', bytes(famFile) === pinnedBytes && role(h, 'reviewer').id === NEXT
      && opusIn(role(h, 'builder'))[0] === `${NEXT}/medium`);
    const over = await srv.confirmed('/api/models/set', { family: 'opus', id: 'claude-opus-5' }, studio(h, 'models.json'));
    ok('an override on opus saves and leaves families.json alone', over.status === 200 && over.body?.saved === true && bytes(famFile) === pinnedBytes
      && role(h, 'reviewer').id === NEXT && run(h, 'opus').out === 'claude-opus-5\n', J(over));
    const reset = await srv.post('/api/models/reset', { family: 'opus' });
    ok('a reset of opus leaves families.json alone', reset.status === 200 && bytes(famFile) === pinnedBytes && run(h, 'opus').out === `${OPUS}\n`
      && role(h, 'reviewer').id === NEXT, J(reset));
    const sync = await syncFamilies({ catalogs: readCatalogs({ home: h }), claudeVersion: '2.1.300', home: h });
    ok('a sync adds and moves nothing of it', bytes(famFile) === pinnedBytes && !sync.moved.some((m) => m.family === 'opuspinned'), J(sync));
    const back = await swapIn(srv, 'reviewer', 'opuspinned', 'opus');
    const rb = role(h, 'reviewer');
    ok('switching back gives the reviewer opus at its own effort, same position', back.status === 200 && rb.family === 'opus' && rb.id === OPUS && rb.effort === 'xhigh', J(rb));
  } finally { await srv.stop(); }
}

console.log('\nmodels/versions: the reverse, family on 5.6 and 5.5 saved');
{
  const h = seedHome({ prefix: 'acs-versions-rev-' });
  write(studio(h, 'roles.json'), { version: 2, roles: ROLES });
  const srv = await startStudio(h);
  try {
    const up = await srv.confirmed('/api/models/set', { family: 'opus', id: NEXT }, studio(h, 'models.json'));
    ok('(opus moved to 5.6)', up.body?.saved === true && run(h, 'opus').out === `${NEXT}\n`, J(up));
    const v = await srv.get('/api/models');
    ok('5.5 is still offered, as the shipped default', rowOf(v, 'opus').versions.some((x) => x.id === OPUS), J(rowOf(v, 'opus').versions));
    const r = await srv.confirmed('/api/models/version', { family: 'opus', id: OPUS, name: 'opuskeep' }, familiesPath(h));
    ok('5.5 saves as opuskeep', r.body?.saved === true && families(h).opuskeep?.id === OPUS, J(r));
    await swapIn(srv, 'builder', 'opus', 'opuskeep');
    const b = role(h, 'builder');
    ok('builder → opuskeep on 5.5 at medium; reviewer stays opus on 5.6 at xhigh', b.family === 'opuskeep' && b.id === OPUS && b.effort === 'medium'
      && role(h, 'reviewer').id === NEXT && role(h, 'reviewer').effort === 'xhigh', J({ b, r: role(h, 'reviewer') }));
    const self = await srv.confirmed('/api/models/version', { family: 'opus', id: NEXT, name: 'opusnow' }, familiesPath(h));
    ok('saving the family\'s current id is allowed', self.body?.saved === true && families(h).opusnow?.id === NEXT, J(self));
  } finally { await srv.stop(); }
}

console.log('\nmodels/versions: refusals write nothing');
{
  const h = seedHome({ prefix: 'acs-versions-refuse-' });
  write(studio(h, 'roles.json'), { version: 2, roles: ROLES });
  const srv = await startStudio(h);
  try {
    const famFile = familiesPath(h);
    const first = await srv.confirmed('/api/models/version', { family: 'opus', id: NEXT, name: 'opuspinned' }, famFile);
    ok('(opuspinned saved)', first.body?.saved === true, J(first));
    const cases = [
      ['the same version again', { family: 'opus', id: NEXT, name: 'opusagain' }, 409, /already saved as opuspinned/],
      ['a name already taken', { family: 'opus', id: OPUS, name: 'opuspinned' }, 400, /already a model name/],
      ['a shipped family\'s name', { family: 'opus', id: OPUS, name: 'sonnet' }, 400, /a shipped family has this name/],
      ['a reserved name', { family: 'opus', id: OPUS, name: 'claude' }, 400, /reserved/],
      ['a name with digits', { family: 'opus', id: OPUS, name: 'opus55' }, 400, /2–24 lowercase letters/],
      ['no name', { family: 'opus', id: OPUS }, 400, /a name is required/],
      ['an id no list or default offers', { family: 'opus', id: 'claude-opus-9', name: 'opusnine' }, 400, /not a known version of opus/],
      ['another family\'s id, naming that family', { family: 'opus', id: DEFAULTS.models.sonnet, name: 'opussonnet' }, 400, /is a version of sonnet, not opus\. Save it from sonnet's row/],
      ['a name that would make the entry belong to no family', { family: 'sol', id: 'gpt-5.6-sol', name: 'gpt' }, 400, /would belong to no family, not of sol, so sol's pause would not hold it/],
      ['a family that is itself a version', { family: 'fable-prev', id: DEFAULTS.models.fable, name: 'fableold' }, 400, /itself a saved version of fable/],
      ['a saved version as the family', { family: 'opuspinned', id: NEXT, name: 'opusdeep' }, 400, /itself a saved version of opus/],
      ['an unknown family', { family: 'nope', id: NEXT, name: 'nopepinned' }, 400, /unknown model family/],
    ];
    for (const [what, body, status, re] of cases) {
      const before = bytes(famFile);
      const r = await srv.post('/api/models/version', { ...body, confirm: true });
      ok(`refused: ${what} (${status}), plain reason, file unchanged`, r.status === status && re.test(r.body?.error || '') && bytes(famFile) === before, J(r));
    }
    const otherPort = `http://localhost:${Number(new URL(srv.base).port) + 1}`;
    for (const [what, headers] of [
      ['cross-origin', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }],
      ['another localhost port', { origin: otherPort, 'sec-fetch-site': 'same-site' }],
      ['same-site with no Origin', { 'sec-fetch-site': 'same-site' }],
    ]) {
      const before = bytes(famFile);
      const r = await srv.post('/api/models/version', { family: 'opus', id: OPUS, name: 'opusold', confirm: true }, headers);
      ok(`refused: ${what} → 403, file unchanged`, r.status === 403 && bytes(famFile) === before, J(r));
    }

    console.log('\nmodels/versions: removing a saved version');
    await swapIn(srv, 'reviewer', 'opus', 'opuspinned');
    const before = bytes(famFile);
    const held = await srv.post('/api/models/remove', { family: 'opuspinned' });
    ok('in use: refused, naming the role, file unchanged', held.status === 409 && /the reviewer role/.test(held.body?.error || '') && bytes(famFile) === before, J(held));
    await swapIn(srv, 'reviewer', 'opuspinned', 'opus');
    const gone = await srv.post('/api/models/remove', { family: 'opuspinned' });
    ok('unused: removed, and only that entry', gone.status === 200 && gone.body?.removed === 'opuspinned' && !Object.hasOwn(families(h), 'opuspinned'), J(gone));
    ok('...and the opus row offers 5.6 again', rowOf(await srv.get('/api/models'), 'opus').versions.find((x) => x.id === NEXT)?.savedAs === null);
  } finally { await srv.stop(); }
}
{
  // In-process, so no start sync claims the word first.
  const h = seedHome({ prefix: 'acs-versions-offered-' });
  const cats = defaultCatalogs();
  writeCodexCatalog(path.join(h, '.codex'), [...cats.codex, codexModel('gpt-6-nova', 'GPT-6-Nova')], cats.codexFetchedAt);
  write(familiesPath(h), { version: 1, families: { weird: { id: 'llama-1' } } });
  const catalogs = readCatalogs({ home: h });
  const refusal = async (name) => { try { await saveVersion({ family: 'opus', id: NEXT, name, confirm: true, catalogs, claudeVersion: '2.1.300', home: h }); return null; } catch (e) { return e; } };
  const before = bytes(familiesPath(h));
  const offered = await refusal('nova');
  ok('refused: a name a list offers as a family', offered?.status === 400 && /Codex's model list offers nova as a family/.test(offered.message) && bytes(familiesPath(h)) === before, offered?.message);
  const hidden = await refusal('weird');
  ok('refused: a name a hidden families.json entry has', hidden?.status === 400 && /hidden entry called weird/.test(hidden.message) && bytes(familiesPath(h)) === before, hidden?.message);
}
{
  const h = seedHome({ prefix: 'acs-versions-warn-', catalogs: { ...defaultCatalogs(), claude: [...defaultCatalogs().claude, claudeModel('claude-opus-5-7', 'Opus 5.7', 'Opus', '9.0.0')] } });
  const catalogs = readCatalogs({ home: h });
  const r = await saveVersion({ family: 'opus', id: 'claude-opus-5-7', name: 'opusnext', catalogs, claudeVersion: '2.1.300', home: h });
  ok('a version that needs a newer Claude Code asks first and writes nothing', r.needsConfirm === true && r.warnings.some((w) => /needs Claude Code ≥ 9\.0\.0/.test(w))
    && !fs.existsSync(familiesPath(h)), J(r));
  const c = await saveVersion({ family: 'opus', id: 'claude-opus-5-7', name: 'opusnext', confirm: true, catalogs, claudeVersion: '2.1.300', home: h });
  ok('...and saves once confirmed', c.saved === true && families(h).opusnext.id === 'claude-opus-5-7', J(c));
}

console.log('\nmodels/versions: pauses, usage and vendor hold a saved version like its family');
{
  const h = seedHome({ prefix: 'acs-versions-limits-' });
  write(studio(h, 'roles.json'), { version: 2, roles: { reviewer: { use: [{ family: 'opuspinned', effort: 'xhigh' }, 'astra'] }, builder: { use: ['opus'] }, judge: { use: ['fable-prev', 'sol'] } } });
  write(familiesPath(h), { version: 1, families: { opuspinned: { id: NEXT, track: false } } });
  const paused = (names) => write(studio(h, 'paused.json'), { version: 1, paused: names.map((name) => ({ name })) });
  paused(['opus']);
  let rv = role(h, 'reviewer');
  ok('a pause on opus holds opuspinned back', rv.family === 'astra' && rv.skipped?.some((s) => s.family === 'opuspinned' && s.by === 'opus'), J(rv));
  ok('...and opus itself', /every model for builder is paused/.test(run(h, '--role', 'builder').err));
  paused(['fable']);
  ok('a pause on fable holds the shipped fable-prev too', role(h, 'judge').family === 'sol');
  write(studio(h, 'roles.json'), { version: 2, roles: { reviewer: { use: [{ family: 'opuspinned', effort: 'xhigh' }, 'astra'] }, builder: { use: ['opus'] }, judge: { use: ['sol-prev', 'astra'] } } });
  paused(['sol']);
  ok('a pause on sol holds the shipped sol-prev', role(h, 'judge').family === 'astra');
  write(studio(h, 'roles.json'), { version: 2, roles: { reviewer: { use: [{ family: 'opuspinned', effort: 'xhigh' }, 'astra'] }, builder: { use: ['opus'] }, judge: { use: ['fable-prev', 'sol'] } } });
  paused(['opuspinned']);
  rv = role(h, 'reviewer');
  ok('a pause on opuspinned holds only it', rv.family === 'astra' && role(h, 'builder').family === 'opus', J(rv));
  paused(['claude']);
  ok('a Claude subscription pause holds it', role(h, 'reviewer').family === 'astra');
  ok('pausedBy holds a member by its parent family, and by nothing its id merely contains', pausedBy('opuspinned', NEXT, [{ name: 'opus', kind: 'family' }], 'opus') === 'opus'
    && pausedBy('opuspinned', NEXT, [{ name: 'opus', kind: 'family' }]) === null && pausedBy('opuspinned', NEXT, [{ name: 'sonnet', kind: 'family' }], 'opus') === null);
  fs.rmSync(studio(h, 'paused.json'));

  const NOW = Date.now();
  const DAY = 24 * 3600 * 1000;
  const seat = (windows) => ({ vendor: 'claude', windows, ok: true, observedAt: NOW - 20_000, home: null, credentialSource: 'keychain' });
  const snap = (windows) => write(studio(h, 'usage-snapshot.json'), { takenAt: NOW - 1000, seats: [seat(windows)] });
  const usage = (r, f) => r.usage.find((u) => u.family === f);
  snap([{ kind: 'weekly_scoped', model: 'Opus', usedPercent: 100, resetsAt: NOW + 3 * DAY }, { kind: 'session', usedPercent: 10, resetsAt: NOW + DAY }]);
  let p = pickRole('reviewer', { home: h, now: NOW, env: {} });
  ok('an exhausted Opus weekly window limits opuspinned', usage(p, 'opuspinned')?.status === 'limited' && p.family === 'astra', J(p.usage));
  snap([{ kind: 'weekly_scoped', model: 'Sonnet', usedPercent: 100, resetsAt: NOW + 3 * DAY }, { kind: 'session', usedPercent: 10, resetsAt: NOW + DAY }]);
  p = pickRole('reviewer', { home: h, now: NOW, env: {} });
  ok('a Sonnet window does not hold opuspinned', usage(p, 'opuspinned')?.status === 'available' && p.family === 'opuspinned', J(p.usage));
  write(studio(h, 'roles.json'), { version: 2, roles: { reviewer: { use: ['opuspinned', 'astra'], pick: { reservePercent: 10 } }, builder: { use: ['opus'] } } });
  snap([{ kind: 'weekly_all', usedPercent: 95, resetsAt: NOW + 5 * DAY }]);
  p = pickRole('reviewer', { home: h, now: NOW, env: {} });
  ok('the reserve holds it back like any Claude model', usage(p, 'opuspinned')?.status === 'limited' && /reserve/.test(usage(p, 'opuspinned').reason), J(p.usage));
  fs.rmSync(studio(h, 'usage-snapshot.json'));
  p = pickRole('reviewer', { home: h, now: NOW, env: {}, author: 'opus' });
  ok('a pick with an opus author sees opuspinned as the same vendor', p.family === 'astra', J(p));
  write(studio(h, 'roles.json'), { version: 2, roles: { reviewer: { use: ['opuspinned'] }, builder: { use: ['opus'] } } });
  write(studio(h, 'paused.json'), { version: 1, paused: [{ name: 'grok' }] });
  ok('pause effect: builder opus and reviewer opuspinned are one vendor', pauseEffect({ home: h }).sameVendor === 'claude', J(pauseEffect({ home: h })));
  ok('resolveRole agrees with model-id', resolveRole('reviewer', { home: h }).id === NEXT);
}

console.log('\nmodels/versions: only ids that stay versions of the family (f3), a pause holds only versions (f6)');
{
  const h = seedHome({ prefix: 'acs-versions-f3-' });
  // terra repointed at sol's id, and at an id that names no family.
  write(studio(h, 'models.json'), { version: 1, models: { terra: DEFAULTS.models.sol } });
  const catalogs = readCatalogs({ home: h });
  const reg = loadRegistry({ home: h });
  const { knownVersions } = await import('../lib/models-catalog.js');
  const terra = knownVersions({ family: 'terra', registry: reg.registry, defaults: reg.defaults, catalogs });
  ok('terra on sol\'s id does not offer that id; its own shipped id stays', !terra.some((v) => v.id === DEFAULTS.models.sol) && terra.some((v) => v.id === DEFAULTS.models.terra), J(terra));
  const refuse = async (body) => { try { await saveVersion({ confirm: true, catalogs, claudeVersion: '2.1.300', home: h, ...body }); return null; } catch (e) { return e; } };
  const e1 = await refuse({ family: 'terra', id: DEFAULTS.models.sol, name: 'terrakeep' });
  ok('saving it is refused, naming sol', e1?.status === 400 && /is a version of sol, not terra/.test(e1.message) && !fs.existsSync(familiesPath(h)), e1?.message);
  write(studio(h, 'models.json'), { version: 1, models: { terra: 'gpt-5.5' } });
  const e2 = await refuse({ family: 'terra', id: 'gpt-5.5', name: 'terrakeep' });
  ok('an id that names no family is refused, saying so', e2?.status === 400 && /names no model family/.test(e2.message) && !fs.existsSync(familiesPath(h)), e2?.message);
  ok('...and is not offered', !knownVersions({ family: 'terra', registry: loadRegistry({ home: h }).registry, defaults: reg.defaults, catalogs }).some((v) => v.id === 'gpt-5.5'));
}
{
  const h = seedHome({ prefix: 'acs-versions-f6-' });
  // A pinned entry named gpt on an id that names gpt itself: a version of nothing, so no pause on it reaches sol.
  write(familiesPath(h), { version: 1, families: { gpt: { id: 'gpt-6-astra', track: false } } });
  write(studio(h, 'roles.json'), { version: 2, roles: { judge: { use: ['sol', 'astra'] }, reviewer: { use: ['terra', 'astra'] } } });
  write(studio(h, 'paused.json'), { version: 1, paused: [{ name: 'gpt' }] });
  ok('a pause on an entry named gpt holds neither sol nor terra', role(h, 'judge').family === 'sol' && role(h, 'reviewer').family === 'terra', J([role(h, 'judge'), role(h, 'reviewer')]));
  ok('...and the pause summary agrees', pauseEffect({ home: h }).roles.every((r) => !r.skipped.length), J(pauseEffect({ home: h }).roles));
}

console.log('\nmodels/versions: a saved version keeps a known version of its family (f4)');
{
  const h = seedHome({ prefix: 'acs-versions-f4-', catalogs: { ...defaultCatalogs(), codex: [...defaultCatalogs().codex, codexModel('gpt-6-nova', 'GPT-6-Nova')] } });
  const srv = await startStudio(h);
  try {
    const famFile = familiesPath(h);
    await srv.confirmed('/api/models/version', { family: 'opus', id: NEXT, name: 'opuspinned' }, famFile);
    await srv.confirmed('/api/models/version', { family: 'opus', id: OPUS, name: 'opuskeep' }, famFile);
    await srv.confirmed('/api/models/version', { family: 'terra', id: DEFAULTS.models.terra, name: 'terrakeep' }, famFile);
    ok('(three saved versions, and nova synced at start)', families(h).opuspinned && families(h).opuskeep && families(h).terrakeep && families(h).nova?.id === 'gpt-6-nova', J(families(h)));
    const v = await srv.get('/api/models');
    ok('the view flags saved versions', rowOf(v, 'opuspinned').savedVersion === true && rowOf(v, 'terrakeep').savedVersion === true && rowOf(v, 'nova').savedVersion === false);
    const set = async (family, id) => { const before = bytes(famFile); const r = await srv.post('/api/models/set', { family, id, confirm: true }); return { ...r, same: bytes(famFile) === before }; };
    let r = await set('opuspinned', 'claude-opus-9');
    ok('a typed id outside the known versions is refused, file unchanged', r.status === 400 && /saved version of opus, so it moves only to a known version of opus/.test(r.body?.error) && r.same, J(r));
    r = await set('opuspinned', OPUS);
    ok('an id another saved version holds is refused', r.status === 409 && /already saved as opuskeep/.test(r.body?.error) && r.same, J(r));
    r = await set('opuspinned', DEFAULTS.models.sonnet);
    ok('another family\'s id is refused, naming it', r.status === 400 && /is a version of sonnet, not opus/.test(r.body?.error) && r.same, J(r));
    r = await set('opuspinned', 'claude-opus-5');
    ok('an unsaved known version is allowed', r.status === 200 && r.body?.saved === true && families(h).opuspinned.id === 'claude-opus-5' && families(h).opuspinned.track === false, J(r));
    const acc = await srv.post('/api/models/accept', { family: 'terrakeep', key: `retiring:${DEFAULTS.models.sol}` });
    ok('Accept on a saved version goes through the same check: terra\'s retirement to sol\'s id is refused', acc.status === 400 && /is a version of sol, not terra/.test(acc.body?.error)
      && families(h).terrakeep.id === DEFAULTS.models.terra, J(acc));
    const before = bytes(famFile);
    const un = await srv.post('/api/models/pin', { family: 'opuspinned', pinned: false });
    ok('unpinning a saved version is refused, file unchanged', un.status === 409 && /pause would no longer hold it/.test(un.body?.error) && bytes(famFile) === before, J(un));

    // The trap: nova, offered by its list, repointed at sol's id. A version of sol by the rule, but not a saved version.
    r = await set('nova', DEFAULTS.models.sol);
    ok('a synced family can still be repointed by a typed id (pinned)', r.status === 200 && families(h).nova.id === DEFAULTS.models.sol && families(h).nova.track === false, J(r));
    const nv = rowOf(await srv.get('/api/models'), 'nova');
    ok('...it is a version of sol by the rule, but not a saved version', nv.versionOf === 'sol' && nv.savedVersion === false, J(nv));
    const unpin = await srv.post('/api/models/pin', { family: 'nova', pinned: false });
    ok('...it can be unpinned', unpin.status === 200 && families(h).nova.track === undefined, J(unpin));
    r = await set('nova', 'gpt-6-nova');
    ok('...and pointed back at its own id', r.status === 200 && families(h).nova.id === 'gpt-6-nova', J(r));
  } finally { await srv.stop(); }
}

assertRealHomesUnchanged(realBefore, ok);
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
