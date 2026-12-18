// Collect a conservative superset from installed, locked non-development packages.
// Missing notices must be supplied from the respective upstream repositories.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'))).packages
const additions = process.argv[2]
const emit = []
for (const [dir, item] of Object.entries(lock)) {
  if (!dir || item.dev) continue
  const location = path.join(root, dir)
  if (item.optional && !fs.existsSync(location)) continue
  const { name, version } = JSON.parse(fs.readFileSync(path.join(location, 'package.json')))
  if (version !== item.version) throw Error('Dependency drift: ' + name)
  const files = fs.readdirSync(location)
    .filter(f => /^(licen[cs]e|notice|copyright|copying)([.-].+)?$/i.test(f))
    .map(f => path.join(location, f)).filter(f => fs.statSync(f).isFile())
  if (!files.length && additions && ['react-remove-scroll-bar', 'remark-math'].includes(name)) {
    files.push(path.join(additions, name + '.txt'))
  }
  if (!files.length) throw Error('No license file: ' + name)
  emit.push(name + ' ' + version, ...files.map(f => fs.readFileSync(f, 'utf8')))
}
process.stdout.write(emit.join('\n\n'))
