import fs from 'node:fs';
import path from 'node:path';
import { sandbox, tests } from './fixtures/packs-sandbox.mjs';
import { bootPage, routesFor, settle } from './fixtures/shell-page.mjs';

const { ok, done } = tests();
const sb = sandbox('spread', { clis: [], modelId: false, dirs: ['claude', 'codex'] });
Object.assign(process.env, sb.env);
const { AGREEMENT_MARK, spreadAgreement } = await import('../lib/spread.js');
const { inspect, planEdit, renderBlock } = await import('../lib/model-guide.js');
const { buildRegistry, scopeChain } = await import('../lib/registry.js');
const { createApp } = await import('../server.js');

const claude = path.join(sb.home, '.claude', 'CLAUDE.md');
const codex = path.join(sb.env.CODEX_HOME, 'AGENTS.md');
const gemini = path.join(sb.home, '.gemini', 'GEMINI.md');
const agy = path.join(sb.home, '.gemini', 'AGENTS.md');
fs.mkdirSync(path.dirname(agy));

const lead = "This is a copy of the user's Claude Code instructions, kept in sync by Agent Config Studio. Where it names a Claude-only tool or slash command, use your own equivalent.\n\n";
const guide = renderBlock('Guide text\n', 0, '\r\n');
const pack = (id) => `<!-- acs-pack:${id} begin -->\nPack text\n<!-- acs-pack:${id} end -->\n`;
const source = `# Doctriñe\r\n${guide}\r\nUse the Agent tool.\n${pack('review-gate')}\r\n${pack('another-pack')}No final newline`;
const transformed = spreadAgreement(source);
ok('the transform is deterministic and preserves bytes surrounding every managed block',
  transformed.body === spreadAgreement(source).body
  && transformed.body === lead + '# Doctriñe\r\nUse the Agent tool.\n\r\nNo final newline');
ok('a missing close or open names the broken source block',
  /acs:model-guide.*no close/.test(spreadAgreement(`${guide.split('\r\n')[0]}\n`).error)
  && /acs-pack:review-gate.*without a matching open/.test(spreadAgreement('<!-- acs-pack:review-gate end -->\n').error));
ok('a stray marker mention names its line after intact blocks are cut',
  /stray ACS marker syntax on line 4/.test(spreadAgreement(`${pack('review-gate')}See acs:agreement.`).error)
  && /stray ACS marker syntax on line 1/.test(spreadAgreement('See acs-pack:extra.').error));
for (const text of ['On Macs: use the terminal.', 'Emacs: open the file.', 'tacs: run the command.']) {
  ok(`bare acs: in ${text} is copied`, spreadAgreement(text).body === lead + text);
}
ok('a stray agreement marker line is refused',
  spreadAgreement('<!-- acs:agreement v1 sep=0 sha256:' + '0'.repeat(64) + ' -->').error === 'stray ACS marker syntax on line 1');
ok('a line containing the full model guide mark is refused',
  spreadAgreement('See acs:model-guide.').error === 'stray ACS marker syntax on line 1');
const bareCr = Buffer.from('Hand-written prefix\r');
const withAgreement = planEdit(bareCr, 'install', transformed.body, null, AGREEMENT_MARK).bytes;
ok('removing an agreement restores a file with a bare carriage return at EOF',
  planEdit(withAgreement, 'remove', transformed.body, null, AGREEMENT_MARK).bytes.equals(bareCr));

const codexBefore = Buffer.from(`\ufeff# Local Codex é\r\n\r\n${guide}\r\n`);
const geminiBefore = Buffer.from(`# In Antigravity\n\n${renderBlock('Guide text\n', 0)}\n\n${pack('review-gate')}`);
fs.writeFileSync(claude, source);
fs.writeFileSync(codex, codexBefore);
fs.writeFileSync(gemini, geminiBefore);

const { server } = createApp();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}`;
async function request(route, body, headers = {}) {
  const res = await fetch(url + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const propose = (target, action = 'install') => request('/api/agreement/propose', { target, action });
const accept = (p) => request('/api/agreement/accept', { id: p.id });
const status = async (key) => (await request('/api/agreement')).data.targets.find((t) => t.key === key).status;

try {
  const initial = (await request('/api/agreement')).data;
  ok('only Codex and Antigravity have agreement targets', initial.targets.map((t) => `${t.key}:${t.status}`).join() ===
    'claude:source,codex:absent,grok:via-claude,cursor:via-claude,agy:absent' && (await propose('grok')).status === 400);
  const foreign = { origin: 'https://elsewhere.example', 'sec-fetch-site': 'cross-site' };
  const crossing = await Promise.all([
    request('/api/agreement', undefined, foreign),
    request('/api/agreement/propose', { target: 'agy', action: 'install' }, foreign),
    request('/api/agreement/reject', {}, foreign), request('/api/agreement/accept', {}, foreign),
  ]);
  ok('each agreement route refuses cross-origin requests', crossing.every((r) => r.status === 403));

  const rejected = (await propose('codex')).data;
  ok('propose returns full before and after without writing', rejected.current === codexBefore.toString()
    && rejected.proposed.startsWith(rejected.current) && fs.readFileSync(codex).equals(codexBefore));
  ok('agreement proposal ids are valid only for agreement routes and reject spends the id',
    (await request('/api/model-guide/accept', { id: rejected.id })).status === 410
    && (await request('/api/agreement/reject', { id: rejected.id })).status === 200
    && (await accept(rejected)).status === 410 && fs.readFileSync(codex).equals(codexBefore));
  const installed = (await propose('codex')).data;
  ok('accept writes reviewed bytes and the generated block reads current', (await accept(installed)).status === 200
    && fs.readFileSync(codex, 'utf8') === installed.proposed && await status('codex') === 'current'
    && inspect(installed.proposed, transformed.body, AGREEMENT_MARK).block.body === transformed.body);

  const suffix = '\n# Unmanaged suffix\nTrailing spaces  ';
  fs.appendFileSync(codex, suffix);
  fs.appendFileSync(claude, '\nNew source line.');
  ok('source edits make the intact agreement stale', await status('codex') === 'stale');
  const edited = fs.readFileSync(codex, 'utf8').replace('Use the Agent tool.', 'Edited by hand.');
  fs.writeFileSync(codex, edited);
  const update = (await propose('codex', 'update')).data;
  ok('hand edits are detected and marked for overwrite in the diff', await status('codex') === 'edited'
    && update.overwritesEdits && update.current === edited && update.proposed.includes('New source line.'));
  const before = inspect(edited, null, AGREEMENT_MARK).block;
  const after = inspect(update.proposed, null, AGREEMENT_MARK).block;
  ok('Codex update leaves both byte ranges outside the agreement intact',
    Buffer.from(edited.slice(0, before.start)).equals(Buffer.from(update.proposed.slice(0, after.start)))
    && Buffer.from(edited.slice(before.end)).equals(Buffer.from(update.proposed.slice(after.end)))
    && (await accept(update)).status === 200 && await status('codex') === 'current');

  const agyProposal = (await propose('agy')).data;
  ok('Antigravity writes the second global file and leaves GEMINI.md and the source byte-identical',
    agyProposal.path === '~/.gemini/AGENTS.md' && agyProposal.newFile && !fs.existsSync(agy)
    && (await accept(agyProposal)).status === 200 && fs.readFileSync(agy, 'utf8') === agyProposal.proposed
    && fs.readFileSync(gemini).equals(geminiBefore) && fs.readFileSync(claude, 'utf8') === `${source}\nNew source line.`);
  const memory = buildRegistry().groups.find((g) => g.id === 'memory').entries;
  ok('both Antigravity files appear in the instruction registry and global scope',
    [agy, gemini].every((file) => memory.some((entry) => entry.primary === file && entry.harness === 'agy')
      && scopeChain(sb.home).some((entry) => entry.path === file && entry.scope === 'global')));
  ok('the file endpoint allows Antigravity AGENTS.md while sibling settings stay closed',
    (await request(`/api/file?path=${encodeURIComponent(agy)}`)).status === 200
    && (await request(`/api/file?path=${encodeURIComponent(path.join(path.dirname(agy), 'settings.json'))}`)).status === 403);

  const large = '## Large\n' + 'é'.repeat(8000) + '\n';
  const medium = '## Medium\n' + 'b'.repeat(8500) + '\n';
  const small = '## Small\n' + 'c'.repeat(100) + '\n';
  const tiny = '## Tiny\ntext\n';
  const oversized = '# Agreement\n\n' + small + medium + tiny + large;
  fs.writeFileSync(claude, oversized);
  const refused = await propose('agy', 'update');
  const codexLarge = await propose('codex', 'update');
  const expected = [large, medium, small].map((section) => ({
    heading: section.split('\n')[0].slice(3), bytes: Buffer.byteLength(section),
  }));
  const newBlock = renderBlock(spreadAgreement(oversized).body, 0, '\n', AGREEMENT_MARK);
  const resultingBytes = Buffer.byteLength(newBlock + '\n');
  ok('a 413 names the actual resulting byte size, 24000-byte cap and three largest top-level sections',
    refused.status === 413 && refused.data.error.includes(String(resultingBytes)) && refused.data.error.includes('24000')
    && JSON.stringify(refused.data.sections) === JSON.stringify(expected)
    && expected.every((s) => refused.data.error.includes(`${s.heading} (${s.bytes} bytes)`))
    && fs.readFileSync(agy, 'utf8') === agyProposal.proposed && codexLarge.status === 200, JSON.stringify(refused.data));
  fs.unlinkSync(agy);
  fs.symlinkSync(codex, agy);
  ok('the second Antigravity file limit also applies through a link added before Accept',
    (await accept(codexLarge.data)).status === 413 && fs.readFileSync(codex, 'utf8') === update.proposed);
  fs.unlinkSync(agy);
  fs.symlinkSync(gemini, agy);
  ok('a link from Antigravity AGENTS.md to its guide file refuses the write', (await propose('agy')).status === 409
    && fs.readFileSync(gemini).equals(geminiBefore));

  fs.writeFileSync(claude, 'See acs:agreement.');
  const invalid = await propose('codex', 'update');
  ok('a source refusal is reported in status and prevents rendering a proposal', await status('codex') === 'source-invalid'
    && invalid.status === 409 && /stray ACS marker syntax/.test(invalid.data.error));
  const remove = (await propose('codex', 'remove')).data;
  fs.appendFileSync(codex, '\nChanged outside ACS');
  ok('Accept refuses a target changed since the diff was proposed', (await accept(remove)).status === 409);
  fs.writeFileSync(codex, '<!-- /acs:agreement -->\n');
  ok('a damaged destination refuses a proposal and reports malformed markers', await status('codex') === 'malformed'
    && (await propose('codex', 'remove')).status === 409);

  const pathGrok = '~/.grok/AGENTS.md';
  const p = await bootPage({ hash: '#models', routes: routesFor({
    'GET /api/model-guide': () => ({ targets: [
      { key: 'codex', path: '~/.codex/AGENTS.md', status: 'current' },
      { key: 'grok', path: pathGrok, status: 'current' },
    ] }),
    'GET /api/agreement': () => ({ targets: [
      { key: 'codex', status: 'edited', path: '~/.codex/AGENTS.md' }, { key: 'grok', status: 'via-claude' },
    ] }),
    'POST /api/agreement/propose': () => update,
    'POST /api/agreement/accept': () => ({ saved: true }),
  }) });
  await settle(20);
  const sections = () => p.$('content').querySelectorAll('.guide-agreement');
  ok('the Models view shows a per-row agreement and tells Grok it reads Claude’s file',
    sections().length === 2 && p.text(sections()[1]).includes("reads Claude's file — nothing to carry"));
  sections()[0]?.querySelector('.agreement-update')?.click();
  await settle(10);
  const diff = sections()[0]?.querySelector('.guide-proposal');
  ok('the agreement diff warns about hand edits before Accept', diff && !!diff.querySelector('.guide-overwrites')
    && !!diff.querySelector('.diff') && !p.requests.some((r) => r.path === '/api/agreement/accept'));
  diff?.querySelector('.guide-accept')?.click();
  await settle(10);
  ok('the agreement Accept button submits the reviewed proposal id',
    p.requests.some((r) => r.path === '/api/agreement/accept' && r.body.id === update.id));
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
done();
