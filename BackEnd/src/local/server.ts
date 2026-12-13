import { randomUUID } from 'crypto'

import { app, routes } from '../app'
import { env } from '../config/env'
import { featureFlags } from '../config/FeatureFlags'
import { getData, initData, persistData, setData } from '../config/db'
import { MongoConnection } from '../db/MongoConnection'
import { UserRepository, type IUserRow } from '../db/UserRepository'
import type { IUser } from '../interfaces/user.interface'

function makeSeedAdmin(): IUser {
  const now = new Date().toISOString()
  return {
    id: randomUUID(),
    name: 'Local Admin',
    email: 'local-admin@kinevents.test',
    role: 'admin',
    accessStatus: 'approved',
    birthday: '1990-01-01',
    capabilities: [
      'create_event',
      'edit_any_event',
      'delete_any_event',
      'edit_locked_event',
      'manage_users',
      'edit_content',
    ],
    notificationPrefs: { level: 'all', channels: ['email', 'whatsapp'] },
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * Tenth and final service migration — dev-only local server entry
 * point. When `useCollections=true`, seed through `UserRepository`
 * so the dev loop exercises the v2 code path (plus a legacy mirror
 * so `readData()` reflects the seed too). Legacy-only fallback for
 * when Mongo isn't reachable.
 */
async function seedLocalAdminIfNeeded(): Promise<void> {
  if (process.env.NODE_ENV === 'production') return
  const current = getData()
  if ((current.users?.length || 0) > 0) return

  const admin = makeSeedAdmin()

  if (featureFlags.useCollections) {
    try {
      const repo = new UserRepository(MongoConnection.get())
      const row = { ...admin, deletedAt: null } as unknown as IUserRow
      await repo.insertOne(row)
    } catch (error) {
      console.error('[DB] v2 seed failed, falling back to legacy:', error)
    }
  }

  setData({ ...current, users: [admin] })
  await persistData().catch((err) => console.error('[DB] persist seed error', err))
  console.log('[DB] Seeded Local Admin:', admin.email)
}

async function startServer(): Promise<void> {
  await initData()

  try {
    await seedLocalAdminIfNeeded()
  } catch (err) {
    console.error('[DB] Error while seeding users', err)
  }

  app.listen(env.PORT, () => {
    console.log('KinEvents backend local server')
    console.log(`Listening on port ${env.PORT}`)
    for (const route of routes) {
      console.log(`${String(route.method).toUpperCase()} ${route.path}`)
    }
  })
}

void startServer()
