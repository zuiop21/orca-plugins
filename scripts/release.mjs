// Lists a plugin's committed version in orca-catalog.json, then publishes it as its own GitHub release.
//   node scripts/release.mjs <plugin-id>            update and commit the catalog
//   node scripts/release.mjs <plugin-id> --publish  also push, and create the release with its zip
import { execFileSync, execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const [id, flag] = process.argv.slice(2)
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id ?? '') || (flag && flag !== '--publish')) {
  console.error('Usage: node scripts/release.mjs <plugin-id> [--publish]')
  process.exit(1)
}
process.chdir(fileURLToPath(new URL('..', import.meta.url)))

const OWNER = 'zuiop21'
const REPO = `https://github.com/${OWNER}/orca-plugins`
const path = `plugins/${id}`
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
// `orca` is a .cmd shim on Windows, so it needs a shell. Only the checked id above reaches it.
const orca = (args) => JSON.parse(execSync(`orca plugin ${args} --json`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }))

if (git('status', '--porcelain')) throw new Error('Commit your changes first: a release is made from the last commit.')
const manifest = JSON.parse(readFileSync(`${path}/orca-plugin.json`, 'utf8'))
if (manifest.id !== id) throw new Error(`${path} holds the plugin "${manifest.id}".`)
orca(`validate ./${path}`)

const catalog = JSON.parse(readFileSync('orca-catalog.json', 'utf8'))
const key = `${OWNER}.${id}`
let entry = catalog.plugins.find((p) => p.id === key)
if (!entry) {
  entry = { id: key, source: { kind: 'git', url: `${REPO}.git`, ref: 'main', path }, releases: [] }
  catalog.plugins.push(entry)
}
entry.description = manifest.description

if (entry.releases.some((r) => r.version === manifest.version)) {
  if (flag !== '--publish') throw new Error(`${key} ${manifest.version} is already listed. Raise "version" in its manifest.`)
} else {
  entry.releases.unshift(orca(`release-entry ./${path}`).result.entry)
  writeFileSync('orca-catalog.json', JSON.stringify(catalog, null, 2) + '\n')
  try {
    orca('validate ./orca-catalog.json')
  } catch (error) {
    git('checkout', '--', 'orca-catalog.json')
    throw error
  }
  git('commit', '-m', `List ${id} ${manifest.version}`, '--', 'orca-catalog.json')
}

if (flag === '--publish') {
  const { commit } = entry.releases.find((r) => r.version === manifest.version)
  const tag = `${id}-v${manifest.version}`
  const zip = `dist/${tag}.zip`
  mkdirSync('dist', { recursive: true })
  git('archive', '--format=zip', `--prefix=${id}/`, `--output=${zip}`, `${commit}:${path}`)
  git('push', 'origin', 'HEAD:main')
  // A branch with the plugin at its root, because Orca's Git URL install can't look inside a folder.
  const parent = git('ls-remote', 'origin', `refs/heads/${id}`).split('\t')[0]
  if (parent) git('fetch', 'origin', parent)
  const root = git('commit-tree', `${commit}:${path}`, ...(parent ? ['-p', parent] : []), '-m', `${manifest.name} ${manifest.version}`)
  git('push', 'origin', `${root}:refs/heads/${id}`)
  const notes = `Install from the catalog with \`orca plugin install ${key}\`, or unzip and install the folder. See ${REPO}/tree/main/${path}`
  execFileSync('gh', ['release', 'create', tag, zip, '--target', commit, '--title', `${manifest.name} ${manifest.version}`, '--notes', notes], { stdio: 'inherit' })
}
