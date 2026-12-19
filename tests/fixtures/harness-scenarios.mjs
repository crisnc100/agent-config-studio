/**
 * Invented scenarios for the Harness comparison tests: a temp git repository with two commits (a context file
 * changed and an answer file added after the base), and a folder of cases beside it. Marker strings let a test
 * prove what a prompt holds: BASE-MARKER is the context at the base commit, AFTER-BASE-MARKER the later
 * version, ANSWER-FILE-MARKER the answer file, OLD-ANSWER-MARKER an answer file present at the base commit,
 * KEY-TEXT-MARKER the answer key.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, {
    cwd, encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_CONFIG_NOSYSTEM: '1' },
  });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
export const gitOut = git;

const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

/** The repository: base commit with the context files, a later commit that changes one and adds the answer. */
export function makeRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  write(path.join(dir, 'src', 'app.js'), 'export const VERSION = 1; // BASE-MARKER\n');
  write(path.join(dir, 'docs', 'plan.md'), '# Plan\n\nShip the widget.\n');
  write(path.join(dir, 'big.txt'), 'b'.repeat(500 * 1024));
  // An answer already there at the base commit: listed as context by mistake, it would reach the writers.
  write(path.join(dir, 'answers', 'old.md'), 'An answer from before. OLD-ANSWER-MARKER\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'base');
  const base = git(dir, 'rev-parse', 'HEAD');
  write(path.join(dir, 'src', 'app.js'), 'export const VERSION = 2; // AFTER-BASE-MARKER\n');
  write(path.join(dir, 'answers', 'brief.md'), 'The real brief. ANSWER-FILE-MARKER\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'after');
  return { dir, base, head: git(dir, 'rev-parse', 'HEAD') };
}

export const KEY_LINES = [
  { id: 'p1', kind: 'script', text: 'names the checks', rule: { type: 'patterns', sections: ['whole-brief'], all: [['\\bnode tests/run\\.mjs\\b']] } },
  { id: 'p2', kind: 'script', text: 'STOP covers an edit outside OWNS', rule: { type: 'patterns', sections: ['stop'], all: [['\\boutside (?:the )?owns\\b']] } },
  { id: 'p3', kind: 'script', text: 'names the app file', rule: { type: 'paths', sections: ['owns'], paths: ['src/app.js'], aliases: { 'src/app.js': ['app.js'] } } },
  { id: 'p4', kind: 'script', text: 'runs the widget test', rule: { type: 'tests', sections: ['checks'], paths: ['tests/widget.test.mjs'] } },
  { id: 'p5', kind: 'script', text: 'six parts', rule: { type: 'sections', sections: ['done-means', 'stop'] } },
  { id: 'p6', kind: 'script', text: 'a pattern this engine cannot compile', rule: { type: 'patterns', sections: ['whole-brief'], all: [['(?P<name>x)']] } },
  { id: 'j1', kind: 'judge', check: 'output', text: 'the brief keeps the widget small. KEY-TEXT-MARKER' },
  { id: 'j2', kind: 'judge', check: 'output', text: 'the brief says how to test it' },
  { id: 'j3', kind: 'judge', check: 'read-first-truth', text: 'READ FIRST claims are true' },
];

/** One case folder. `over` replaces situation fields. */
export function writeCase(folder, id, repo, over = {}, key = { lines: KEY_LINES }) {
  const dir = path.join(folder, id);
  write(path.join(dir, 'situation.json'), JSON.stringify({
    id, repo: repo.dir, baseSha: repo.base, request: `Add the widget for ${id}\nMore detail here.`,
    contextFiles: ['src/app.js', 'docs/plan.md'], answerFiles: ['answers/brief.md'], ...over,
  }, null, 2));
  write(path.join(dir, 'key.json'), typeof key === 'string' ? key : JSON.stringify({ situation: id, ...key }, null, 2));
  return dir;
}

/** Five comparable cases, a sixth that is not ready, one subfolder with no files and one with only a situation. */
export function makeCases(folder, repo) {
  for (let i = 1; i <= 5; i++) writeCase(folder, `case-${i}`, repo);
  writeCase(folder, 'case-6', repo, { contextFiles: ['../outside.txt'] });
  fs.mkdirSync(path.join(folder, 'notes'), { recursive: true });
  write(path.join(folder, 'half', 'situation.json'), '{}');
  return folder;
}

/** A judge answer for the given order, every expected point met by a quote that is in the brief. */
export function judgeAnswer({ better = 'X', follows = ['yes', 'yes'], quote = 'widget', lines = ['j1', 'j2'], met = 'yes' } = {}) {
  return JSON.stringify({
    sides: { X: { followsInstructions: follows[0], missed: [] }, Y: { followsInstructions: follows[1], missed: follows[1] === 'yes' ? [] : ['Name the checks.'] } },
    lines: lines.map((id) => ({ id, X: { met, quote }, Y: { met, quote } })),
    better, why: 'X names the checks.', confidence: 'medium',
  });
}
