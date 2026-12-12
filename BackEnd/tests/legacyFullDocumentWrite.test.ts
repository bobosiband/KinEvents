import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'

/**
 * The 2026-11 data-loss incidents all came from the same shape: a service
 * reading the entire legacy `datastore` document, mutating it in memory,
 * and writing it back with a full-document `$set: { data }`. Two invocations
 * racing against each other blew away whichever one wrote second.
 *
 * Only the legacy store wrapper (`BackEnd/src/config/db.ts`) is allowed to
 * do that now. Any other file that reintroduces `$set: { data }` fails CI.
 */

const projectRoot = join(__dirname, '..')
const scanRoots = ['src', 'api']
const allowedPaths = new Set<string>([
  'src/config/db.ts',
  'src/stores/LegacyDocumentEventStore.ts',
  'src/stores/LegacyDocumentUserStore.ts',
])
const forbiddenPattern = /\$set\s*:\s*\{\s*data\b/

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    const stat = statSync(path)
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist' || entry === '.lambda-pkg') continue
      walk(path, acc)
    } else if (entry.endsWith('.ts')) {
      acc.push(path)
    }
  }
  return acc
}

describe('legacy whole-document writes are quarantined', () => {
  it('only the legacy datastore wrapper may write with { $set: { data } }', () => {
    const offenders: string[] = []
    for (const root of scanRoots) {
      const abs = join(projectRoot, root)
      for (const file of walk(abs)) {
        const rel = relative(projectRoot, file)
        if (allowedPaths.has(rel)) continue
        const source = readFileSync(file, 'utf8')
        if (forbiddenPattern.test(source)) offenders.push(rel)
      }
    }
    expect(offenders).toEqual([])
  })
})
