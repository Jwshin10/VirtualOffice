// A first draft of a project's settings, made by looking at its files. Whoever sets the office up corrects it.

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', 'target', 'bin', 'obj', 'Pods', 'venv'])
const under = (dir, file) => (dir === '.' ? file : `${dir}/${file}`)
const scope = (dir) => (dir === '.' ? {} : { for: [`${dir}/`] })
const part = (dir, name) => (dir === '.' ? name : `${name} (${dir})`)

/** Every folder down to two levels, with the names of its files. */
async function folders(root, dir = '.', depth = 0) {
  const entries = await readdir(path.join(root, dir), { withFileTypes: true })
  const inner = depth < 2 ? entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)) : []
  const found = { dir, files: entries.filter((e) => e.isFile()).map((e) => e.name), dirs: entries.filter((e) => e.isDirectory()).map((e) => e.name) }
  return [found, ...(await Promise.all(inner.map((e) => folders(root, under(dir, e.name), depth + 1)))).flat()]
}

const MANAGERS = [
  ['pnpm-lock.yaml', 'pnpm install --frozen-lockfile', 'pnpm'],
  ['yarn.lock', 'yarn install --immutable', 'yarn'],
  ['bun.lock', 'bun install --frozen-lockfile', 'bun'],
  ['bun.lockb', 'bun install --frozen-lockfile', 'bun'],
  ['package-lock.json', 'npm ci --prefer-offline --no-audit --no-fund', 'npm'],
]
const SCRIPTS = [['Types', ['typecheck', 'type-check', 'check-types', 'tsc']], ['Lint', ['lint']], ['Tests', ['test', 'test:unit']], ['Build', ['build']]]

async function node({ root, dir, files, parent }) {
  const pkg = JSON.parse(await readFile(path.join(root, dir, 'package.json'), 'utf8').catch(() => '{}'))
  const locked = MANAGERS.find(([lock]) => files.includes(lock))
  const [lock, install, tool] = locked ?? parent ?? [null, 'npm install --no-package-lock --no-audit --no-fund', 'npm']
  // Part of a workspace: the folder above installs its packages too.
  const own = locked || !parent
  // Yarn 1 doesn't know --immutable.
  const run = tool === 'yarn' && !files.includes('.yarnrc.yml') ? 'yarn install --frozen-lockfile' : install
  const has = (name) => pkg.scripts?.[name] && !/no test specified/.test(pkg.scripts[name])
  return {
    install: own ? [{ in: dir, run, files: ['package.json', lock].filter(Boolean), keep: ['node_modules'] }] : [],
    checks: SCRIPTS.flatMap(([name, scripts]) => {
      const script = scripts.find(has)
      return script ? [{ name: part(dir, name), in: dir, run: `${tool} run ${script}`, ...scope(dir) }] : []
    }),
    sensitive: ['package.json', lock].filter(Boolean).map((f) => under(dir, f)),
    leads: pkg.workspaces || files.includes('pnpm-workspace.yaml') ? [lock, install, tool] : null,
  }
}

async function python({ root, dir, files, dirs }) {
  const read = (f) => (files.includes(f) ? readFile(path.join(root, dir, f), 'utf8') : '')
  const said = (await Promise.all(['pyproject.toml', 'requirements.txt', 'requirements-dev.txt', 'setup.cfg'].map(read))).join('\n')
  const uv = files.includes('uv.lock')
  const poetry = files.includes('poetry.lock')
  const wants = files.includes('requirements-dev.txt') ? 'requirements-dev.txt' : 'requirements.txt'
  const what = files.includes(wants) ? `-r ${wants}` : '-e .'
  const run = uv ? 'uv sync' : poetry ? 'poetry install' : {
    windows: `python -m venv .venv && .venv\\Scripts\\python -m pip install ${what}`,
    other: `python3 -m venv .venv && .venv/bin/python -m pip install ${what}`,
  }
  const tool = (args) => (uv ? `uv run ${args}` : poetry ? `poetry run ${args}` : { windows: `.venv\\Scripts\\python -m ${args}`, other: `.venv/bin/python -m ${args}` })
  const watched = ['pyproject.toml', 'uv.lock', 'poetry.lock', 'requirements.txt', 'requirements-dev.txt', 'setup.py'].filter((f) => files.includes(f))
  const checks = []
  if (/\bruff\b/.test(said)) checks.push({ name: part(dir, 'Lint'), in: dir, run: tool('ruff check .'), ...scope(dir) })
  if (/\bpytest\b/.test(said) || files.includes('pytest.ini')) checks.push({ name: part(dir, 'Tests'), in: dir, run: tool('pytest'), ...scope(dir) })
  else if (dirs.includes('tests')) checks.push({ name: part(dir, 'Tests'), in: dir, run: tool(uv || poetry ? 'python -m unittest discover -s tests' : 'unittest discover -s tests'), ...scope(dir) })
  return { install: [{ in: dir, run, files: watched, keep: ['.venv'] }], checks, sensitive: watched.map((f) => under(dir, f)) }
}

const simple = (install, checks, keep, watched) => ({ dir, files }) => {
  const seen = files.filter((f) => watched.test(f))
  return {
    install: install ? [{ in: dir, run: install, files: seen, keep }] : [],
    checks: checks.map(([name, run]) => ({ name: part(dir, name), in: dir, run, ...scope(dir) })),
    sensitive: seen.map((f) => under(dir, f)),
  }
}

/** Which files give a kind of project away, and what follows from it. */
const KINDS = [
  { name: 'JavaScript or TypeScript', sign: (f) => f === 'package.json', look: node },
  { name: 'Python', sign: (f) => ['pyproject.toml', 'requirements.txt', 'setup.py'].includes(f), look: python },
  { name: 'Go', sign: (f) => f === 'go.mod', look: simple('go mod download', [['Vet', 'go vet ./...'], ['Tests', 'go test ./...']], [], /^go\.(mod|sum)$/) },
  { name: 'Rust', sign: (f) => f === 'Cargo.toml', inside: true, look: simple('cargo fetch', [['Types', 'cargo check --all-targets'], ['Tests', 'cargo test']], ['target'], /^Cargo\.(toml|lock)$/) },
  { name: 'Flutter or Dart', sign: (f) => f === 'pubspec.yaml', look: simple('flutter pub get', [['Lint', 'flutter analyze'], ['Tests', 'flutter test']], ['.dart_tool'], /^pubspec\.(yaml|lock)$/) },
  { name: '.NET', sign: (f) => /\.(sln|slnx|csproj|fsproj)$/.test(f), inside: true, look: simple('dotnet restore', [['Build', 'dotnet build --nologo'], ['Tests', 'dotnet test --nologo']], [], /\.(sln|slnx|csproj|fsproj)$|^Directory\./) },
  { name: 'Gradle', sign: (f) => f === 'gradlew', look: simple(null, [['Tests', { windows: 'gradlew.bat test', other: './gradlew test' }]], [], /^(build|settings)\.gradle(\.kts)?$/) },
  { name: 'Maven', sign: (f) => f === 'pom.xml', inside: true, look: simple(null, [['Tests', 'mvn -q test']], [], /^pom\.xml$/) },
]

/** What the files of a project say: how to install its packages, how to check it, and which files are delicate. */
export async function detect(root) {
  const all = await folders(root)
  const result = { kinds: [], install: [], checks: [], sensitive: [] }
  for (const kind of KINDS) {
    const leads = [] // folders whose install or build covers the ones inside them
    for (const found of all.filter((f) => f.files.some(kind.sign))) {
      const above = leads.find((l) => l.dir === '.' || found.dir.startsWith(`${l.dir}/`))
      if (above && kind.inside) continue
      const { install, checks, sensitive, leads: tool } = await kind.look({ root, ...found, parent: above?.tool })
      if (kind.inside || tool) leads.push({ dir: found.dir, tool })
      if (!result.kinds.includes(kind.name)) result.kinds.push(kind.name)
      result.install.push(...install)
      result.checks.push(...checks)
      result.sensitive.push(...sensitive)
    }
  }
  const env = all.flatMap(({ dir, files, dirs }) => dirs.filter((d) => /^(migrations?|supabase|prisma|terraform|infra)$/.test(d)).map((d) => `${under(dir, d)}/`).concat(files.filter((f) => /^(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/.test(f)).map((f) => under(dir, f))))
  result.sensitive.push(...env)
  return result
}

/** The two files a new project starts with. */
export function draft({ project, base, found }) {
  return {
    name: `${project} HQ`,
    project,
    about: 'TODO: what it is and who it is for, in a few words, such as "a web app for sharing recipes with family"',
    base,
    areas: ['TODO: five to twelve parts of the project that can be worked on separately'],
    install: found.install,
    checks: found.checks,
    quickTest: 'TODO: how to test only the files one touched',
    tryIt: 'TODO: how the owner tries a change, such as "in the browser, after npm run dev"',
    sensitive: found.sensitive,
  }
}
