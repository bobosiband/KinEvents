import type { IUser } from '../interfaces/user.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IUserRow = IUser & ISoftDeletable

/**
 * Writable users collection. The existing `src/stores/MongoUserRepository`
 * is a read-only wrapper used by `StoreFactory`; this repo is the
 * `BaseRepository<T>` subclass that services use for targeted writes.
 */
export class UserRepository extends BaseRepository<IUserRow> {
  protected readonly collectionName: string = 'users'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { email: 1 }, options: { unique: true, name: 'user_email_unique' } },
    { spec: { role: 1 }, options: { name: 'user_role' } },
    { spec: { isOwner: 1 }, options: { name: 'user_is_owner' } },
    { spec: { deletedAt: 1 }, options: { name: 'user_deleted_at' } },
  ]
}
