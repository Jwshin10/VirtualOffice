import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readBrief, readConfig, UNFINISHED } from '../lib/config.mjs'
import { detect } from '../lib/detect.mjs'
import { homeOf, madeElsewhere } from '../lib/home.mjs'
import { mapOf } from '../lib/map.mjs'
import { jobPrompt, lensesFor, LENSES } from '../lib/prompts.mjs'

const source = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const good = { name: 'Test HQ', project: 'Test', about: 'a test', areas: ['a'] }

/** A folder with these files in it: { name: text }. */
function folder(t, files) {
  const at = mkdtempSync(path.join(tmpdir(), 'project-'))
  t.after(() => rmSync(at, { recursive: true, force: true, maxRetries: 5 }))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(at, name)), { recursive: true })
    writeFileSync(path.join(at, name), typeof text === 'string' ? text : JSON.stringify(text))
  }
  return at
}

test('settings get sensible gaps filled, and a command can differ on Windows', () => {
  const config = readConfig(JSON.stringify({ ...good, sensitive: ['db/'], checks: [{ name: 'Tests', run: { windows: 'gradlew.bat test', other: './gradlew test' } }] }), 'win32')
  assert.deepEqual(config.areas, ['a', 'other'])
  assert.deepEqual(config.checks, [{ name: 'Tests', in: '.', run: 'gradlew.bat test', for: [''] }])
  assert.ok(['db/', '.office/', '.github/'].every((f) => config.sensitive.includes(f)))
  assert.deepEqual([config.install, config.map, config.publishes], [[], [], []])
})

test('everything wrong with the settings is said at once', () => {
  const wrong = { ...good, about: undefined, check: [], install: [{ in: '../up', run: '' }] }
  assert.throws(() => readConfig(JSON.stringify(wrong)), (e) => ['about is missing', 'check is not a setting', 'install[0].in must', 'install[0].run must'].every((s) => e.message.includes(s)))
  assert.throws(() => readConfig(JSON.stringify({ ...good, tryIt: 'TODO: say how' })), /TODO/)
  assert.throws(() => readConfig('{'), /not valid JSON/)
  assert.throws(() => readBrief(`${UNFINISHED}\nx`), /draft/)
})

test('the example in SETUP.md is a working one', () => {
  const [, example] = readFileSync(path.join(source, 'SETUP.md'), 'utf8').match(/```json\r?\n([\s\S]+?)```/)
  assert.equal(readConfig(example).project, 'Recipe Box')
})

test('two projects never share a folder, whatever language their names are in', () => {
  assert.notEqual(homeOf({ owner: 'me', name: 'a' }), homeOf({ owner: 'me', name: 'b' }))
  assert.notEqual(homeOf({ owner: 'a-b', name: 'c' }), homeOf({ owner: 'a', name: 'b-c' }))
})

test('an office with improvements of its own is only replaced from the copy they were made in', () => {
  const [plain, own] = ['plain', 'own'].map((n) => path.join(tmpdir(), n))
  assert.equal(madeElsewhere({ source: own, custom: true }, plain), true)
  assert.equal(madeElsewhere({ source: own, custom: true }, own), false)
  assert.equal(madeElsewhere({ source: own, custom: false }, plain), false, 'the plain office may move')
  assert.equal(madeElsewhere({ root: 'x' }, plain), false, 'installed before this was written down')
  assert.equal(madeElsewhere(undefined, plain), false)
})

test('projects of different kinds are recognised', async (t) => {
  const js = await detect(folder(t, { 'package.json': { workspaces: ['web'], scripts: { lint: 'x', test: 'echo "Error: no test specified" && exit 1' } }, 'pnpm-lock.yaml': '', 'web/package.json': { scripts: { test: 'vitest' } } }))
  assert.deepEqual(js.install.map((i) => [i.in, i.run]), [['.', 'pnpm install --frozen-lockfile']], 'a workspace is installed once')
  assert.deepEqual(js.checks.map((c) => [c.in, c.run]), [['.', 'pnpm run lint'], ['web', 'pnpm run test']])
  const mixed = await detect(folder(t, { 'site/package.json': { scripts: { build: 'x' } }, 'site/package-lock.json': '{}', 'api/requirements.txt': 'pytest\nflask', 'api/tests/test_a.py': '' }))
  assert.deepEqual(mixed.kinds, ['JavaScript or TypeScript', 'Python'])
  assert.deepEqual(mixed.install.map((i) => i.in), ['site', 'api'])
  assert.deepEqual(mixed.checks.map((c) => [c.name, c.for]), [['Build (site)', ['site/']], ['Tests (api)', ['api/']]])
  for (const [file, run] of [['go.mod', 'go test ./...'], ['Cargo.toml', 'cargo test'], ['pubspec.yaml', 'flutter test'], ['App.sln', 'dotnet test --nologo'], ['pom.xml', 'mvn -q test']]) assert.equal((await detect(folder(t, { [file]: '' }))).checks.at(-1).run, run)
  assert.deepEqual(await detect(folder(t, { 'project.godot': '' })), { kinds: [], install: [], checks: [], sensitive: [] })
})

test('the map names what files offer in each language, and gets coarser when a project is big', async () => {
  const files = { 'src/walk.ts': 'export function run() {}\nexport const walk = 1', 'api/shop.py': 'class Shop:\n    def inner(self): pass\ndef open_shop(): pass', 'main.go': 'package main\nfunc Serve() {}\nfunc hidden() {}', 'api/test_shop.py': 'def test_a(): pass', 'logo.png': '' }
  const read = async (f) => files[f]
  assert.equal(await mapOf(Object.keys(files), read), 'src/: walk.ts (run)\napi/: shop.py (Shop, open_shop)\n./: main.go (Serve)')
  assert.doesNotMatch(await mapOf(Object.keys(files), read, 60), /\(/)
  const many = Array.from({ length: 900 }, (_, i) => `src/part${i % 30}/file${i}.ts`)
  assert.match(await mapOf(many, read, 2000), /big[^]*src\/part0\/: 30 files/)
  assert.ok((await mapOf(many, read, 300)).length <= 300)
})

test('agents hear about this project and no other', () => {
  const job = { title: 'T', brief: 'b', notes: [], dept: 'coding', lane: 'fix' }
  const say = (config) => jobPrompt({ who: { name: 'R', role: 'Builder', trait: 'x' }, job, colleagues: [], lessons: [], fresh: true, config })
  assert.match(say({ quickTest: 'go test ./that/package', tryIt: 'in the browser', checks: [{ name: 'Vet' }] }), /only what you touched: go test[^]*by itself: Vet\.[^]*try it \(in the browser\)/)
  assert.match(say({ checks: [] }), /no automatic checks/)
  assert.deepEqual(lensesFor({ topics: { build: ['x'], polish: [] } }, 'build'), ['x'])
  assert.deepEqual(lensesFor({ topics: { build: ['x'], polish: [] } }, 'polish'), LENSES.polish)
})

test('from a fresh project to an installed office', { timeout: 300_000 }, async (t) => {
  const box = folder(t, { 'gitconfig': '' })
  const [remote, project, homes] = ['remote', '내 프로젝트', 'homes'].map((n) => path.join(box, n))
  const env = { ...process.env, OFFICE_HOMES: homes, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(box, 'gitconfig') }
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  const setupFrom = (copy, ...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(copy, 'setup.mjs'), ...args], { cwd: box, env, encoding: 'utf8' })
    return { status, said: stdout + stderr }
  }
  const setup = (...args) => setupFrom(source, ...args)
  // Git finds "GitHub" in a folder next door, so nothing leaves this computer.
  writeFileSync(env.GIT_CONFIG_GLOBAL, `[url "${remote.replaceAll('\\', '/')}"]\n\tinsteadOf = https://github.com/me/shop\n[user]\n\tname = T\n\temail = t@example.com\n`)
  git(box, 'init', '-q', '--bare', '-b', 'trunk', remote)
  mkdirSync(project)
  assert.match(setup('draft', project).said, /not a git repository/)
  git(project, 'init', '-q', '-b', 'trunk')
  assert.match(setup('draft', project).said, /no "origin" on github.com/)
  git(project, 'remote', 'add', 'origin', 'https://github.com/me/shop')
  assert.match(setup('draft', project).said, /still empty/)
  writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'shop', version: '1.0.0', scripts: { test: 'node check.js' } }))
  writeFileSync(path.join(project, 'check.js'), 'process.exit(0)\n')
  git(project, 'add', '-A')
  git(project, 'commit', '-qm', 'first')
  git(project, 'push', '-q', 'origin', 'trunk')

  assert.equal(setup('draft', project).status, 0)
  const file = path.join(project, '.office', 'config.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(config.base, 'trunk')
  assert.match(setup('test', project).said, /TODO/, 'a draft is not enough')
  writeFileSync(file, JSON.stringify({ ...config, name: '가게 HQ', about: 'a shop', areas: ['shop'], quickTest: undefined, tryIt: undefined }))
  assert.match(setup('test', project).said, /still a draft/)
  writeFileSync(path.join(project, '.office', 'brief.md'), 'A shop.')
  const tried = setup('test', project)
  assert.equal(tried.status, 0, tried.said)
  assert.match(tried.said, /PASS {2}Tests/)
  assert.ok(existsSync(path.join(homes, 'me--shop', 'desks', 'ravi', 'check.js')))

  if (!process.env.OFFICE_TEST_INSTALL) return t.diagnostic('Set OFFICE_TEST_INSTALL=1 to install for real too')
  const done = setup(project, '--no-open')
  assert.equal(done.status, 0, done.said)
  if (process.platform === 'win32') assert.match(done.said, /가게 HQ is on your desktop/)
  assert.deepEqual(JSON.parse(readFileSync(path.join(homes, 'me--shop', 'app', 'place.json'), 'utf8')).base, 'trunk')
  writeFileSync(path.join(project, '.office', 'brief.md'), 'A better shop.')
  assert.equal(setup().status, 0, 'updating needs no folder')
  assert.equal(readFileSync(path.join(homes, 'me--shop', 'app', 'project', 'brief.md'), 'utf8'), 'A better shop.')

  // A copy of the office, improved for this project only.
  const copy = path.join(box, 'office for shop')
  cpSync(source, copy, { recursive: true, filter: (f) => !['node_modules', '.git'].includes(path.basename(f)) })
  writeFileSync(path.join(copy, 'CUSTOM.md'), '# Changed for the shop')
  writeFileSync(path.join(copy, 'public', 'extra.js'), '')
  const extra = path.join(homes, 'me--shop', 'app', 'public', 'extra.js')
  const improved = setupFrom(copy, project, '--no-open')
  assert.equal(improved.status, 0, improved.said)
  assert.match(setup().said, /Left alone: 가게 HQ/)
  const refused = setup(project, '--no-open')
  assert.equal(refused.status, 1)
  assert.match(refused.said, /improvements of its own/)
  assert.ok(existsSync(extra), 'the plain office did not undo the improvement')
  assert.equal(setupFrom(copy).status, 0, 'its own copy updates it')
  assert.ok(existsSync(extra))
  assert.equal(setup(project, '--no-open', '--replace').status, 0)
  assert.ok(!existsSync(extra))
})
