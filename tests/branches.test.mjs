// Stats are collected on the default branch only. Two other branches may have to keep up with
// it: the one GitHub Pages publishes (or the site stops showing new games) and main (or switching
// the default to it would lose games). The workflow step that does this is run here for real,
// against a throwaway "GitHub": a bare repository that, like GitHub, refuses a job's push when it
// changes a workflow file.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { ROOT } from './helpers.mjs';

const STEP = 'Bring the other branches along';
const workflow = readFileSync(path.join(ROOT, '.github/workflows/update.yml'), 'utf8');

/** The shell script of one workflow step, as the runner would receive it. */
function scriptOf(name) {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  assert.ok(start >= 0, `the workflow has a step called "${name}"`);
  const next = lines.findIndex((line, i) => i > start && /^\s*- (name|uses|run):/.test(line));
  const runAt = lines.findIndex((line, i) => i > start && /^\s*run: \|\s*$/.test(line));
  assert.ok(runAt > start && (next < 0 || runAt < next), `"${name}" has a multi-line run script`);
  const indent = lines[runAt].indexOf('run:') + 2;
  const body = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() !== '' && line.search(/\S/) < indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n');
}

const usable = (command, ...args) => spawnSync(command, args, { stdio: 'ignore' }).status === 0;
const skip = process.platform === 'win32' || !usable('bash', '-c', 'exit 0') || !usable('git', '--version') ? 'needs bash and git' : false;

const sandbox = mkdtempSync(path.join(os.tmpdir(), 'north-board-branches-'));
after(() => rmSync(sandbox, { recursive: true, force: true }));

// Only this file's own settings: no signing, hooks or identity from the machine running the tests.
const gitEnv = {
  PATH: process.env.PATH,
  HOME: sandbox,
  GIT_CONFIG_GLOBAL: path.join(sandbox, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'A fan',
  GIT_AUTHOR_EMAIL: 'fan@example.invalid',
  GIT_COMMITTER_NAME: 'A fan',
  GIT_COMMITTER_EMAIL: 'fan@example.invalid',
};
const ZERO = '0'.repeat(40);

if (!skip) {
  writeFileSync(gitEnv.GIT_CONFIG_GLOBAL, '[init]\n\tdefaultBranch = trunk\n[advice]\n\tdetachedHead = false\n[protocol "file"]\n\tallow = always\n');
  mkdirSync(path.join(sandbox, 'bin'));
  // The only question the step asks GitHub: which branch is the default one?
  writeFileSync(
    path.join(sandbox, 'bin', 'gh'),
    '#!/bin/bash\nif [ "$1" = api ] && [[ "$2" == repos/* ]] && [ "$3" = --jq ] && [ "$4" = .default_branch ]; then\n  [ -n "$FAKE_DEFAULT_BRANCH" ] || exit 1\n  echo "$FAKE_DEFAULT_BRANCH"\n  exit 0\nfi\necho "unexpected gh call: $*" >&2\nexit 97\n',
  );
  chmodSync(path.join(sandbox, 'bin', 'gh'), 0o755);
  writeFileSync(path.join(sandbox, 'step.sh'), scriptOf(STEP));
}

let worlds = 0;

/** A repository on "GitHub" with one commit on its first branch, plus the clone of a person who may push anything. */
function world(firstBranch = 'dev') {
  const dir = path.join(sandbox, `world-${++worlds}`);
  const origin = path.join(dir, 'origin.git');
  const person = path.join(dir, 'person');
  const url = pathToFileURL(origin).href;
  mkdirSync(dir);

  const git = (cwd, args, env = {}) => execFileSync('git', args, { cwd, env: { ...gitEnv, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const asPerson = (...args) => git(person, args, { PUSHED_BY_A_PERSON: '1' });

  git(dir, ['init', '-q', '--bare', origin]);
  writeFileSync(
    path.join(origin, 'hooks', 'update'),
    `#!/bin/bash
# GitHub's rule for a job's own token: it may not create or change workflow files.
old=$2 new=$3
[ "$PUSHED_BY_A_PERSON" = 1 ] && exit 0
if [ -n "$REFUSE_EVERYTHING" ]; then echo "this branch is protected" >&2; exit 1; fi
if [ "$old" != ${ZERO} ] && [ "$new" != ${ZERO} ] && [ -n "$(git diff --name-only "$old" "$new" -- .github/workflows)" ]; then
  echo "refusing to allow a GitHub App to create or update workflow without workflows permission" >&2
  exit 1
fi
exit 0
`,
  );
  chmodSync(path.join(origin, 'hooks', 'update'), 0o755);

  git(dir, ['init', '-q', person]);
  asPerson('checkout', '-q', '-b', firstBranch);
  asPerson('remote', 'add', 'origin', url);
  for (const [file, content] of Object.entries({ '.github/workflows/update.yml': 'workflow v1\n', 'docs/index.html': '<html>1</html>\n', 'docs/data/state.json': '{"n":1}\n', 'README.md': 'readme\n' })) {
    mkdirSync(path.dirname(path.join(person, file)), { recursive: true });
    writeFileSync(path.join(person, file), content);
  }
  asPerson('add', '-A');
  asPerson('commit', '-q', '-m', 'first');
  asPerson('push', '-q', 'origin', firstBranch);

  return {
    /** The commit a branch points at on "GitHub" ('' when there is no such branch). */
    tip: (branch) => spawnSync('git', ['rev-parse', '--verify', '-q', `refs/heads/${branch}`], { cwd: origin, env: gitEnv, encoding: 'utf8' }).stdout.trim(),
    parentOf: (commit) => git(origin, ['rev-parse', `${commit}^`]),
    fileAt: (commit, file) => git(origin, ['show', `${commit}:${file}`]),
    has: (commit, file) => spawnSync('git', ['cat-file', '-e', `${commit}:${file}`], { cwd: origin, env: gitEnv }).status === 0,
    /** Top-level entries of a commit, without the .github folder. */
    contentOf: (commit) => git(origin, ['ls-tree', commit]).split('\n').filter((line) => !line.endsWith('\t.github')).join('\n'),
    /** A person starts a new branch where another one is. */
    branch(name, from) {
      asPerson('fetch', '-q', 'origin');
      asPerson('push', '-q', 'origin', `origin/${from}:refs/heads/${name}`);
    },
    /** A person commits one file to a branch and pushes it. */
    commit(branch, file, content) {
      asPerson('fetch', '-q', 'origin');
      asPerson('checkout', '-q', '-f', '-B', branch, `origin/${branch}`);
      mkdirSync(path.dirname(path.join(person, file)), { recursive: true });
      writeFileSync(path.join(person, file), content);
      asPerson('add', '-A');
      asPerson('commit', '-q', '-m', `change ${file}`);
      asPerson('push', '-q', 'origin', branch);
    },
    /** A person pushes a branch that shares nothing with the others and holds a single page. */
    orphan(name) {
      asPerson('checkout', '-q', '--orphan', name);
      asPerson('rm', '-rq', '--cached', '.');
      asPerson('clean', '-qfdx');
      writeFileSync(path.join(person, 'index.html'), 'old page\n');
      asPerson('add', 'index.html');
      asPerson('commit', '-q', '-m', 'a page');
      asPerson('push', '-q', 'origin', name);
      asPerson('checkout', '-q', '-f', firstBranch);
    },
    /**
     * One run of the job on `on`: the shallow checkout the runner makes, optionally the data
     * commit of that run, then the step itself.
     */
    run({ on, defaultBranch = on, published = '', dataCommit = false, shallow = true, env = {} }) {
      const job = path.join(dir, `job-${++worlds}`);
      git(dir, ['clone', '-q', ...(shallow ? ['--depth', '1'] : []), '--branch', on, url, job]);
      if (dataCommit) {
        writeFileSync(path.join(job, 'docs/data/state.json'), `{"n":${worlds}}\n`);
        git(job, ['add', '-A']);
        git(job, ['commit', '-q', '-m', 'data: refresh']);
        git(job, ['push', '-q', 'origin', on]);
      }
      const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', path.join(sandbox, 'step.sh')], {
        cwd: job,
        encoding: 'utf8',
        env: {
          ...gitEnv,
          PATH: `${path.join(sandbox, 'bin')}${path.delimiter}${process.env.PATH}`,
          FAKE_DEFAULT_BRANCH: defaultBranch,
          SITE_BRANCH: published,
          GITHUB_REF_NAME: on,
          GITHUB_REPOSITORY: 'someone/board',
          GITHUB_SERVER_URL: 'https://github.com',
          GH_TOKEN: 'not-a-real-token',
          ...env,
        },
      });
      return {
        status: result.status,
        log: `${result.stdout}${result.stderr}`,
        stillShallow: git(job, ['rev-parse', '--is-shallow-repository']) === 'true',
      };
    },
  };
}

test('only a branch that GitHub Pages builds from counts as the published branch', () => {
  // With Source "GitHub Actions" the Pages settings still name the branch chosen earlier.
  const at = workflow.indexOf(`- name: ${STEP}`);
  assert.ok(at > 0);
  assert.match(workflow.slice(at, at + 400), /SITE_BRANCH: \$\{\{ steps\.site\.outputs\.build_type == 'legacy' && steps\.site\.outputs\.branch \|\| '' \}\}/);
  assert.ok(at > workflow.indexOf('- name: Commit data'), 'the other branches follow after the data is committed');
});

test('stats are only ever collected on the default branch', () => {
  const condition = /\n {2}update:\n[\s\S]*?\n {4}if: >-\n((?: {6}.*\n)+)/.exec(workflow)?.[1].replace(/\s+/g, ' ').trim();
  assert.equal(condition, "github.event_name == 'schedule' || (github.event_name != 'pull_request' && github.ref_name == github.event.repository.default_branch)");
});

test('with a single branch there is nothing to do', { skip }, () => {
  const hub = world();
  const run = hub.run({ on: 'dev', published: 'dev' });
  assert.equal(run.status, 0, run.log);
  assert.equal(run.log, '');
  assert.equal(hub.tip('main'), '', 'main is never created by the job');
});

test('main follows the default branch after every data commit', { skip }, () => {
  const hub = world();
  hub.branch('main', 'dev');

  const level = hub.run({ on: 'dev', published: 'dev' });
  assert.equal(level.status, 0, level.log);
  assert.match(level.log, /main is up to date\./);

  const run = hub.run({ on: 'dev', published: 'dev', dataCommit: true });
  assert.equal(run.status, 0, run.log);
  assert.match(run.log, /main moved forward to [0-9a-f]{7}\./);
  assert.equal(hub.tip('main'), hub.tip('dev'));
  assert.ok(run.stillShallow, 'the everyday case needs no history');
});

test('a main that is several commits behind is moved forward too', { skip }, () => {
  const hub = world();
  hub.branch('main', 'dev');
  for (const name of ['a', 'b', 'c']) hub.commit('dev', `docs/${name}.txt`, name);

  const run = hub.run({ on: 'dev', published: 'dev', dataCommit: true });
  assert.equal(run.status, 0, run.log);
  assert.equal(hub.tip('main'), hub.tip('dev'));

  hub.commit('dev', 'docs/d.txt', 'd');
  hub.commit('dev', 'docs/e.txt', 'e');
  const full = hub.run({ on: 'dev', published: 'dev', shallow: false });
  assert.equal(full.status, 0, full.log);
  assert.equal(hub.tip('main'), hub.tip('dev'), 'also from a full checkout');
});

test('a main that cannot be moved forward is left alone, and the run says so', { skip }, () => {
  // 1. the job may not push a change to the workflow file
  const hub = world();
  hub.branch('main', 'dev');
  hub.commit('dev', '.github/workflows/update.yml', 'workflow v2\n');
  const before = hub.tip('main');
  const run = hub.run({ on: 'dev', published: 'dev' });
  assert.equal(run.status, 0, run.log);
  assert.match(run.log, /::warning title=main is not keeping up::/);
  assert.match(run.log, /settings \(General, then Default branch\)/);
  assert.equal(hub.tip('main'), before);

  // 2. main has commits of its own: never overwritten
  const forked = world();
  forked.branch('main', 'dev');
  forked.commit('main', 'docs/own.txt', 'own');
  forked.commit('dev', 'docs/x.txt', 'x');
  const mine = forked.tip('main');
  const second = forked.run({ on: 'dev', published: 'dev', dataCommit: true });
  assert.equal(second.status, 0, second.log);
  assert.match(second.log, /::warning title=main is not keeping up::/);
  assert.equal(forked.tip('main'), mine);
});

test('the branch GitHub Pages publishes follows the default branch', { skip }, () => {
  const hub = world();
  hub.branch('main', 'dev');
  const run = hub.run({ on: 'main', published: 'dev', dataCommit: true });
  assert.equal(run.status, 0, run.log);
  assert.match(run.log, /dev moved forward to [0-9a-f]{7}\./);
  assert.equal(hub.tip('dev'), hub.tip('main'));

  // Pages publishing main while another branch is the default: main is dealt with once
  const other = world();
  other.branch('main', 'dev');
  const second = other.run({ on: 'dev', published: 'main', dataCommit: true });
  assert.equal(second.status, 0, second.log);
  assert.equal(second.log.match(/main moved forward/g)?.length, 1);
  assert.equal(other.tip('main'), other.tip('dev'));
});

test('a published branch that cannot be moved forward gets a copy of everything outside .github', { skip }, () => {
  const hub = world();
  hub.branch('main', 'dev');
  hub.commit('main', '.github/workflows/update.yml', 'workflow v2\n');
  hub.commit('main', 'docs/index.html', '<html>2</html>\n');
  const before = hub.tip('dev');

  const run = hub.run({ on: 'main', published: 'dev' });
  assert.equal(run.status, 0, run.log);
  assert.match(run.log, /dev received a copy of main at [0-9a-f]{7}\./);
  const copy = hub.tip('dev');
  assert.equal(hub.parentOf(copy), before, 'one commit on top of what was there; nothing is overwritten');
  assert.equal(hub.contentOf(copy), hub.contentOf(hub.tip('main')));
  assert.equal(hub.fileAt(copy, 'docs/index.html'), '<html>2</html>');
  assert.equal(hub.fileAt(copy, '.github/workflows/update.yml'), 'workflow v1', 'its own workflow file stays as it was');

  const idle = hub.run({ on: 'main', published: 'dev' });
  assert.equal(idle.status, 0, idle.log);
  assert.match(idle.log, /dev already has everything\./);
  assert.equal(hub.tip('dev'), copy, 'no commit when nothing changed');

  const next = hub.run({ on: 'main', published: 'dev', dataCommit: true });
  assert.equal(next.status, 0, next.log);
  assert.equal(hub.parentOf(hub.tip('dev')), copy);
  assert.equal(hub.contentOf(hub.tip('dev')), hub.contentOf(hub.tip('main')));
  assert.equal(hub.fileAt(hub.tip('dev'), 'docs/data/state.json'), hub.fileAt(hub.tip('main'), 'docs/data/state.json'));
});

test('a published branch with a history of its own still gets the site', { skip }, () => {
  const hub = world();
  hub.orphan('pages');
  const before = hub.tip('pages');
  const run = hub.run({ on: 'dev', published: 'pages' });
  assert.equal(run.status, 0, run.log);
  assert.match(run.log, /pages received a copy of dev/);
  const copy = hub.tip('pages');
  assert.equal(hub.parentOf(copy), before);
  assert.equal(hub.fileAt(copy, 'docs/index.html'), '<html>1</html>');
  assert.ok(!hub.has(copy, '.github'), 'no workflow files are created there');
  assert.ok(!hub.has(copy, 'index.html') || hub.fileAt(copy, 'index.html') !== 'old page', 'the old page is replaced');
});

test('a published branch that is missing or cannot be written is reported', { skip }, () => {
  const hub = world();
  hub.branch('main', 'dev');
  const missing = hub.run({ on: 'main', published: 'gone' });
  assert.equal(missing.status, 0, missing.log);
  assert.match(missing.log, /::warning title=The published branch is missing::.*settings\/pages/);

  hub.commit('main', 'docs/z.txt', 'z');
  const refused = hub.run({ on: 'main', published: 'dev', env: { REFUSE_EVERYTHING: '1' } });
  assert.equal(refused.status, 1, 'the run fails, so that the stale site does not go unnoticed');
  assert.match(refused.log, /::error title=The site could not be updated::.*settings\/pages/);
});

test('nothing is moved by a run that is not on the default branch', { skip }, () => {
  const hub = world();
  hub.branch('main', 'dev');
  hub.commit('dev', 'docs/y.txt', 'y');
  const before = hub.tip('main');

  const elsewhere = hub.run({ on: 'dev', defaultBranch: 'main', published: 'main' });
  assert.equal(elsewhere.status, 0, elsewhere.log);
  assert.match(elsewhere.log, /not on the default branch \(main\)/);

  const unknown = hub.run({ on: 'dev', defaultBranch: '', published: 'main' });
  assert.equal(unknown.status, 0, unknown.log);
  assert.match(unknown.log, /not on the default branch \(unknown\)/);
  assert.equal(hub.tip('main'), before);
});
