import { useState, type FormEvent } from 'react'
import toast from 'react-hot-toast'
import { ExternalLink, Gift, Plus, Trash2, EyeOff, Eye } from 'lucide-react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { useFeatureFlags } from '@/features/featureFlags'
import {
  useCreateWishlistItem,
  useDeleteWishlistItem,
  useUpdateWishlistItem,
  useWishlist,
} from '../hooks/useWishlist'

interface WishlistWidgetProps {
  eventId: string
  birthdayUserId: string
  currentUserId: string
  currentUserRole: string
}

/**
 * Birthday wishlist display + editor. Only the birthday person
 * (or admin) sees the Add/Edit/Delete controls; everyone else gets
 * a read-only list with "towards:" picking left to ContributeForm.
 * Admins also see a Hide/Unhide moderation toggle per item.
 */
export function WishlistWidget({ eventId, birthdayUserId, currentUserId, currentUserRole }: WishlistWidgetProps) {
  const flags = useFeatureFlags()
  const wishlist = useWishlist(eventId)
  const create = useCreateWishlistItem(eventId)
  const update = useUpdateWishlistItem(eventId)
  const remove = useDeleteWishlistItem(eventId)
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [priceHint, setPriceHint] = useState('')

  if (!flags.wishlists) return null
  if (wishlist.isLoading) return null

  const items = wishlist.data ?? []
  const isOwner = currentUserId === birthdayUserId
  const isAdmin = currentUserRole === 'admin' || currentUserRole === 'manager'
  const canEdit = isOwner || isAdmin
  if (items.length === 0 && !canEdit) return null

  const handleCreate = (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) {
      toast.error('A title is required')
      return
    }
    create.mutate(
      { title: title.trim(), url: url.trim() || undefined, priceHint: priceHint.trim() || undefined },
      {
        onSuccess: () => {
          toast.success('Added to wishlist')
          setTitle('')
          setUrl('')
          setPriceHint('')
          setAdding(false)
        },
        onError: (err: Error) => toast.error(err.message || 'Failed to add item'),
      },
    )
  }

  return (
    <Card className="space-y-4" data-testid="wishlist-widget">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Gift className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold">
            {isOwner ? 'My wishlist' : 'Wishlist'}
          </h2>
        </div>
        {canEdit ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setAdding(true)}
            icon={<Plus className="h-3.5 w-3.5" />}
          >
            Add item
          </Button>
        ) : null}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {isOwner
            ? 'Nothing here yet — add something you’d love.'
            : 'No wishlist items yet.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const canEditItem = item.userId === currentUserId || isAdmin
            return (
              <li
                key={item.id}
                className="rounded-xl bg-muted p-3 text-sm space-y-1"
                data-testid="wishlist-item"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium truncate">{item.title}</p>
                    {item.priceHint ? (
                      <p className="text-xs text-muted-foreground">Price hint: {item.priceHint}</p>
                    ) : null}
                    {item.hidden ? <Badge tone="secondary" pill>Hidden by admin</Badge> : null}
                  </div>
                  {item.url ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl px-3 text-primary hover:bg-primary/10"
                      aria-label={`Open ${item.title}`}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : null}
                </div>
                {canEditItem ? (
                  <div className="flex gap-2 flex-wrap">
                    {isAdmin ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          update.mutate(
                            { id: item.id, payload: { hidden: !item.hidden, hiddenReason: item.hidden ? undefined : 'admin moderation' } },
                            {
                              onSuccess: () => toast.success(item.hidden ? 'Shown' : 'Hidden'),
                              onError: (err: Error) => toast.error(err.message || 'Failed'),
                            },
                          )
                        }}
                        icon={item.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      >
                        {item.hidden ? 'Unhide' : 'Hide'}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (!window.confirm(`Remove "${item.title}" from the wishlist?`)) return
                        remove.mutate(item.id, {
                          onSuccess: () => toast.success('Removed'),
                          onError: (err: Error) => toast.error(err.message || 'Failed'),
                        })
                      }}
                      icon={<Trash2 className="h-3.5 w-3.5" />}
                    >
                      Remove
                    </Button>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      <Modal title="Add a wishlist item" open={adding} onClose={() => setAdding(false)}>
        <form onSubmit={handleCreate} className="space-y-3">
          <Input
            label="What would you love?"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            hint="Short and specific — e.g. 'Noise-cancelling headphones'"
            fullWidth
          />
          <Input
            label="Link (optional)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            hint="Must start with https://"
            fullWidth
          />
          <Input
            label="Price hint (optional)"
            value={priceHint}
            onChange={(e) => setPriceHint(e.target.value)}
            hint="e.g. 'under $200'"
            fullWidth
          />
          <div className="flex gap-3">
            <Button type="submit" loading={create.isPending}>Add</Button>
            <Button type="button" variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
        </form>
      </Modal>
    </Card>
  )
}
