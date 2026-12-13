import toast from 'react-hot-toast'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DataTable, type Column } from '@/admin/components/DataTable/DataTable'
import { useDeleteUser, usePromoteUser, useSetUserAccessStatus, useUsers } from '@/features/users/hooks/useUsers'
import type { User, UserRole } from '@/features/users/types/user.types'
import { adminResetPin } from '@/features/auth/api/pin.api'

type UserWithPin = User & { pinSet?: boolean }

const columns: Column<UserWithPin>[] = [
  { key: 'name', header: 'Name' },
  {
    key: 'email',
    header: 'Email',
    render: (row: UserWithPin) => {
      const [local, domain] = row.email.split('@')
      return `${local[0]}***@${domain}`
    },
  },
  { key: 'role', header: 'Role' },
  { key: 'accessStatus', header: 'Status' },
  {
    key: 'pinSet',
    header: 'PIN',
    render: (row: UserWithPin) => {
      if (row.role !== 'admin' && row.role !== 'manager') return '—'
      if (row.pinSet === undefined) return '—'
      return row.pinSet ? 'yes' : 'no'
    },
  },
]

export function ManageUsers() {
  const users = useUsers()
  const promote = usePromoteUser()
  const remove = useDeleteUser()
  const setAccessStatus = useSetUserAccessStatus()
  const queryClient = useQueryClient()

  const resetPin = useMutation({
    mutationFn: adminResetPin,
    onSuccess: () => {
      toast.success('PIN reset and trusted devices cleared')
      queryClient.invalidateQueries({ queryKey: ['users'] })
    },
    onError: (err: Error) => toast.error(err.message || 'Failed to reset PIN'),
  })

  const nextRole = (role: UserRole): UserRole => role === 'member' ? 'manager' : 'admin'

  const revokeAccess = (user: UserWithPin) => {
    if (!window.confirm(`Revoke access for ${user.name}? They will be signed out immediately and unable to log in until reinstated.`)) return
    setAccessStatus.mutate(
      { id: user.id, accessStatus: 'revoked' },
      {
        onSuccess: () => toast.success('Access revoked'),
        onError: err => toast.error(err instanceof Error ? err.message : 'Failed to revoke access'),
      }
    )
  }

  const reinstateAccess = (user: UserWithPin) => {
    setAccessStatus.mutate(
      { id: user.id, accessStatus: 'approved' },
      {
        onSuccess: () => toast.success('Access reinstated'),
        onError: err => toast.error(err instanceof Error ? err.message : 'Failed to reinstate access'),
      }
    )
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Manage Users</h1>
      <DataTable
        columns={columns}
        data={(users.data as UserWithPin[] | undefined) || []}
        loading={users.isLoading}
        emptyMessage="No users found."
        actions={[
          {
            label: 'Promote',
            onClick: user =>
              promote.mutate(
                { userId: user.id, role: nextRole(user.role) },
                {
                  onSuccess: () => toast.success('User promoted'),
                  onError: err => toast.error(err instanceof Error ? err.message : 'Failed to promote'),
                }
              ),
          },
          {
            label: 'Reset PIN',
            isVisible: (user: UserWithPin) =>
              (user.role === 'admin' || user.role === 'manager') && user.pinSet === true,
            onClick: (user: UserWithPin) => {
              if (!window.confirm(`Reset ${user.name}'s PIN and forget all their trusted devices? They'll need to re-run setup from their email.`)) return
              resetPin.mutate(user.id)
            },
          },
          {
            label: 'Revoke access',
            tone: 'danger',
            isVisible: user => user.accessStatus === 'approved',
            onClick: revokeAccess,
          },
          {
            label: 'Reinstate access',
            isVisible: user => user.accessStatus === 'revoked',
            onClick: reinstateAccess,
          },
          {
            label: 'Delete',
            tone: 'danger',
            onClick: user =>
              remove.mutate(user.id, {
                onSuccess: () => toast.success('User deleted'),
                onError: err => toast.error(err instanceof Error ? err.message : 'Failed to delete'),
              }),
          },
        ]}
      />
    </div>
  )
}
