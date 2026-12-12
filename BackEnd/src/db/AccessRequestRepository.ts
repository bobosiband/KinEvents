import type { IAccessRequest } from '../interfaces/auth.interface'
import { BaseRepository, type IIndexSpec, type ISoftDeletable } from './BaseRepository'

export type IAccessRequestRow = IAccessRequest & ISoftDeletable

export class AccessRequestRepository extends BaseRepository<IAccessRequestRow> {
  protected readonly collectionName: string = 'accessRequests'
  protected readonly indexes: readonly IIndexSpec[] = [
    { spec: { email: 1 }, options: { name: 'accessreq_email' } },
    { spec: { status: 1, requestedAt: -1 }, options: { name: 'accessreq_status_recent' } },
    { spec: { deletedAt: 1 }, options: { name: 'accessreq_deleted_at' } },
  ]
}
