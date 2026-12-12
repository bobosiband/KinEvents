/* eslint-disable no-console */
import { MongoClient } from 'mongodb'
import { execFileSync, spawnSync } from 'child_process'
import { existsSync, mkdirSync, statSync } from 'fs'
import { join } from 'path'

/**
 * One-shot migration: copies every sub-array from the legacy
 * datastore/appdata document into typed collections under the
 * kinevents_v2 database. Never writes to the legacy database.
 *
 * Usage:
 *   ts-node scripts/migrate-to-collections.ts --dry-run
 *   ts-node scripts/migrate-to-collections.ts --resync
 *   ts-node scripts/migrate-to-collections.ts --verify
 *   ts-node scripts/migrate-to-collections.ts --skip-backup   # danger: only for CI
 *
 * All modes are idempotent: --resync upserts by id, --verify only reads.
 * `--dry-run` and `--resync` take a mongodump first (and upload it to S3
 * if KINEVENTS_BACKUP_BUCKET is set) — the script aborts if the dump or
 * the upload fails. Pass `--skip-backup` only when running against a
 * disposable test cluster; it is NOT safe in production.
 */

interface CollectionPlan {
  readonly name: string
  readonly sourceField: string
}

const COLLECTIONS: readonly CollectionPlan[] = [
  { name: 'users', sourceField: 'users' },
  { name: 'events', sourceField: 'events' },
  { name: 'rsvps', sourceField: 'rsvps' },
  { name: 'accessRequests', sourceField: 'accessRequests' },
  { name: 'accessRequestHistory', sourceField: 'accessRequestHistory' },
  { name: 'notifications', sourceField: 'notifications' },
  { name: 'messages', sourceField: 'messages' },
  { name: 'giftPools', sourceField: 'giftPools' },
  { name: 'giftContributions', sourceField: 'giftContributions' },
  { name: 'auditLogs', sourceField: 'auditLogs' },
  { name: 'authAttempts', sourceField: 'authAttempts' },
  { name: 'content', sourceField: 'content' },
]

type Mode = 'dry-run' | 'resync' | 'verify'

function readMode(): Mode {
  const args = process.argv.slice(2)
  if (args.includes('--dry-run')) return 'dry-run'
  if (args.includes('--resync')) return 'resync'
  if (args.includes('--verify')) return 'verify'
  throw new Error('Pass one of: --dry-run, --resync, --verify')
}

function hasFlag(flag: string): boolean {
  return process.argv.slice(2).includes(flag)
}

/**
 * Takes a `mongodump` of the legacy database and (when configured) uploads
 * the archive to S3. Aborts if either step fails — the hard rule from the
 * owner is "before any data change, take a mongodump and keep it, both
 * locally and in S3." --verify is read-only so a missing backup there is
 * tolerated; --dry-run and --resync insist on one.
 */
function takeBackupOrAbort(mongoUri: string, dbName: string): string | null {
  const backupsDir = join(process.cwd(), 'backups')
  mkdirSync(backupsDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const archive = join(backupsDir, `pre-cutover-${stamp}.gz`)

  const which = spawnSync('bash', ['-lc', 'command -v mongodump'])
  if (which.status !== 0) {
    throw new Error(
      `[BACKUP] mongodump not found on PATH. Install the MongoDB Database Tools and retry, or re-run with --skip-backup (not allowed in production).`,
    )
  }

  try {
    execFileSync('mongodump', [`--uri=${mongoUri}`, `--db=${dbName}`, `--archive=${archive}`, '--gzip'], {
      stdio: 'inherit',
    })
  } catch (err) {
    throw new Error(`[BACKUP] mongodump failed: ${String(err)}`)
  }

  if (!existsSync(archive) || statSync(archive).size === 0) {
    throw new Error(`[BACKUP] archive missing or zero-byte at ${archive}`)
  }
  console.log(`[BACKUP] local dump ok: ${archive}`)

  const bucket = process.env.KINEVENTS_BACKUP_BUCKET?.trim()
  if (bucket) {
    try {
      execFileSync('aws', ['s3', 'cp', archive, `s3://${bucket}/db/`], { stdio: 'inherit' })
      console.log(`[BACKUP] uploaded to s3://${bucket}/db/`)
    } catch (err) {
      throw new Error(`[BACKUP] s3 upload failed: ${String(err)}`)
    }
  } else {
    console.warn('[BACKUP] KINEVENTS_BACKUP_BUCKET not set — keeping the dump local only.')
  }

  return archive
}

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI?.trim()
  if (!uri) throw new Error('MONGODB_URI not set')
  const sourceDbName = (process.env.MONGODB_DB_NAME ?? 'kinevents').trim()
  const targetDbName = `${sourceDbName}_v2`
  const mode = readMode()

  if ((mode === 'dry-run' || mode === 'resync') && !hasFlag('--skip-backup')) {
    takeBackupOrAbort(uri, sourceDbName)
  }

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 })
  await client.connect()

  try {
    const sourceDb = client.db(sourceDbName)
    const targetDb = client.db(targetDbName)

    console.log(`[MIGRATE] mode=${mode} source=${sourceDbName} target=${targetDbName}`)

    const legacyDoc = await sourceDb.collection('datastore').findOne({ name: 'appdata' })
    if (!legacyDoc) {
      console.log('[MIGRATE] No legacy appdata document found — nothing to migrate.')
      return
    }
    const data = (legacyDoc.data ?? {}) as Record<string, readonly { id?: string }[]>

    const report: Record<string, { source: number; target: number; missing: readonly string[] }> = {}

    for (const plan of COLLECTIONS) {
      const sourceRows = Array.isArray(data[plan.sourceField]) ? data[plan.sourceField]! : []
      const sourceCount = sourceRows.length

      if (mode === 'resync') {
        let upserted = 0
        for (const row of sourceRows) {
          const key = row?.id ?? (row as { key?: string } | undefined)?.key
          if (!key) continue
          const now = new Date().toISOString()
          const rowCreatedAt = (row as { createdAt?: string }).createdAt ?? now
          const { createdAt: _ignored, ...rowWithoutCreatedAt } = row as Record<string, unknown>
          void _ignored
          await targetDb.collection(plan.name).updateOne(
            { $or: [{ id: key }, { key }] },
            {
              $set: {
                ...rowWithoutCreatedAt,
                id: key,
                updatedAt: (row as { updatedAt?: string }).updatedAt ?? now,
              },
              $setOnInsert: { createdAt: rowCreatedAt },
            },
            { upsert: true },
          )
          upserted += 1
        }
        console.log(`[MIGRATE] ${plan.name}: upserted ${upserted}`)
      }

      const targetCount = await targetDb.collection(plan.name).countDocuments()
      const targetIds = new Set<string>(
        (await targetDb.collection(plan.name).find({}, { projection: { id: 1 } }).toArray()).map((d) => d.id as string),
      )
      const missing: string[] = []
      for (const row of sourceRows) {
        if (row?.id && !targetIds.has(row.id)) missing.push(row.id)
      }
      report[plan.name] = { source: sourceCount, target: targetCount, missing }
      const status = missing.length === 0 ? 'OK' : `MISSING ${missing.length}`
      console.log(`[MIGRATE] ${plan.name}: source=${sourceCount} target=${targetCount} ${status}`)
    }

    if (mode === 'verify' || mode === 'resync') {
      const usersMissing = report['users']?.missing.length ?? 0
      if (usersMissing > 0) {
        throw new Error(`[VERIFY FAIL] ${usersMissing} user id(s) missing in kinevents_v2 — never delete a user.`)
      }
    }

    if (mode === 'dry-run') {
      console.log('[MIGRATE] Dry run complete — no writes performed.')
    }
    console.log(JSON.stringify(report, null, 2))
  } finally {
    await client.close()
  }
}

main().catch((err) => {
  console.error('[MIGRATE] FAILED:', err)
  process.exit(1)
})
