import { useState, type FormEvent } from 'react'
import toast from 'react-hot-toast'
import { Vote, Plus, Lock, Trash2, Check } from 'lucide-react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { useFeatureFlags } from '@/features/featureFlags'
import {
  useClosePoll,
  useCreatePoll,
  useDeletePoll,
  usePolls,
  useVotePoll,
} from '../hooks/usePolls'
import type { Poll } from '../api/polls.api'

interface PollsSectionProps {
  currentUserId: string
  currentUserRole: string
}

/**
 * Home-page polls section. Shows open polls first. Any approved
 * member can create a poll from the "New poll" modal — 2 to 6
 * options, pick a close time. Voting is one-tap; a user can change
 * their vote until the poll closes. Closed polls show the result.
 */
export function PollsSection({ currentUserId, currentUserRole }: PollsSectionProps) {
  const flags = useFeatureFlags()
  const polls = usePolls({ includeClosed: true })
  const create = useCreatePoll()
  const vote = useVotePoll()
  const close = useClosePoll()
  const remove = useDeletePoll()
  const [creating, setCreating] = useState(false)

  if (!flags.polls) return null

  const items = polls.data ?? []
  const open = items.filter((p) => !p.closedAt && Date.parse(p.closesAt) > Date.now())
  const closed = items.filter((p) => p.closedAt || Date.parse(p.closesAt) <= Date.now())

  const isAdmin = currentUserRole === 'admin' || currentUserRole === 'manager'

  const handleVote = (poll: Poll, optionId: string): void => {
    vote.mutate(
      { id: poll.id, optionId },
      {
        onSuccess: () => toast.success('Vote recorded'),
        onError: (err: Error) => toast.error(err.message || 'Failed to vote'),
      },
    )
  }

  const handleClose = (poll: Poll): void => {
    if (!window.confirm('Close this poll now? Nobody can vote once it closes.')) return
    close.mutate(poll.id, {
      onSuccess: () => toast.success('Poll closed'),
      onError: (err: Error) => toast.error(err.message || 'Failed to close'),
    })
  }

  const handleDelete = (poll: Poll): void => {
    if (!window.confirm(`Delete the poll "${poll.question}"?`)) return
    remove.mutate(poll.id, {
      onSuccess: () => toast.success('Poll deleted'),
      onError: (err: Error) => toast.error(err.message || 'Failed to delete'),
    })
  }

  return (
    <section data-testid="polls-section" className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Vote className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold">Polls</h2>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => setCreating(true)}
          icon={<Plus className="h-3.5 w-3.5" />}
        >
          New poll
        </Button>
      </div>

      {polls.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : null}

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No polls yet. Start one — "Beach or park on Saturday?" works.
        </p>
      ) : null}

      <div className="space-y-3">
        {open.map((poll) => (
          <PollCard
            key={poll.id}
            poll={poll}
            currentUserId={currentUserId}
            canClose={poll.createdBy === currentUserId || isAdmin}
            canDelete={isAdmin}
            onVote={(optionId) => handleVote(poll, optionId)}
            onClose={() => handleClose(poll)}
            onDelete={() => handleDelete(poll)}
          />
        ))}
        {closed.length > 0 ? (
          <details className="rounded-2xl border border-border bg-card">
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
              Closed polls ({closed.length})
            </summary>
            <div className="space-y-3 p-3">
              {closed.map((poll) => (
                <PollCard
                  key={poll.id}
                  poll={poll}
                  currentUserId={currentUserId}
                  canClose={false}
                  canDelete={isAdmin}
                  onVote={() => undefined}
                  onClose={() => undefined}
                  onDelete={() => handleDelete(poll)}
                />
              ))}
            </div>
          </details>
        ) : null}
      </div>

      <CreatePollModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreate={async (payload) => {
          await create.mutateAsync(payload, {
            onSuccess: () => {
              toast.success('Poll created')
              setCreating(false)
            },
            onError: (err: Error) => toast.error(err.message || 'Failed to create'),
          })
        }}
        pending={create.isPending}
      />
    </section>
  )
}

interface PollCardProps {
  poll: Poll
  currentUserId: string
  canClose: boolean
  canDelete: boolean
  onVote: (optionId: string) => void
  onClose: () => void
  onDelete: () => void
}

function PollCard({ poll, currentUserId, canClose, canDelete, onVote, onClose, onDelete }: PollCardProps) {
  const isClosed = Boolean(poll.closedAt) || Date.parse(poll.closesAt) <= Date.now()
  const totalVotes = poll.options.reduce((sum, o) => sum + o.votes.length, 0)
  const myVoteOptionId = poll.options.find((o) => o.votes.includes(currentUserId))?.id ?? null

  return (
    <Card className="space-y-3" data-testid="poll-card">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-base">{poll.question}</p>
          <p className="text-xs text-muted-foreground">
            {isClosed
              ? `Closed · ${totalVotes} vote${totalVotes === 1 ? '' : 's'}`
              : `Closes ${new Date(poll.closesAt).toLocaleString()} · ${totalVotes} vote${totalVotes === 1 ? '' : 's'}`}
          </p>
        </div>
        {isClosed ? <Badge tone="neutral" pill>Closed</Badge> : <Badge tone="primary" pill>Open</Badge>}
      </div>

      <ul className="space-y-2">
        {poll.options.map((option) => {
          const pct = totalVotes > 0 ? Math.round((option.votes.length / totalVotes) * 100) : 0
          const isMine = myVoteOptionId === option.id
          return (
            <li key={option.id}>
              <button
                type="button"
                disabled={isClosed}
                onClick={() => onVote(option.id)}
                className={
                  'relative w-full min-h-11 rounded-xl border px-3 py-2.5 text-left transition overflow-hidden ' +
                  (isMine
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border hover:bg-muted text-foreground')
                  + (isClosed ? ' cursor-default opacity-90' : ' cursor-pointer')
                }
                data-testid="poll-option"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-primary/10"
                  style={{ width: `${pct}%` }}
                  aria-hidden
                />
                <div className="relative flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {isMine ? <Check className="h-3.5 w-3.5 text-primary" aria-hidden /> : null}
                    {option.label}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {option.votes.length} · {pct}%
                  </span>
                </div>
              </button>
            </li>
          )
        })}
      </ul>

      {(canClose && !isClosed) || canDelete ? (
        <div className="flex gap-2 flex-wrap">
          {canClose && !isClosed ? (
            <Button type="button" size="sm" variant="secondary" onClick={onClose} icon={<Lock className="h-3.5 w-3.5" />}>
              Close poll
            </Button>
          ) : null}
          {canDelete ? (
            <Button type="button" size="sm" variant="ghost" onClick={onDelete} icon={<Trash2 className="h-3.5 w-3.5" />}>
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  )
}

interface CreatePollModalProps {
  open: boolean
  pending: boolean
  onClose: () => void
  onCreate: (payload: { question: string; options: string[]; closesAt: string }) => Promise<void>
}

function CreatePollModal({ open, pending, onClose, onCreate }: CreatePollModalProps) {
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState<string[]>(['', ''])
  const [closesAt, setClosesAt] = useState(() => {
    const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    // 'YYYY-MM-DDTHH:mm' for datetime-local input
    const pad = (n: number): string => n.toString().padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  })

  const addOption = (): void => {
    if (options.length < 6) setOptions([...options, ''])
  }
  const removeOption = (i: number): void => {
    if (options.length > 2) setOptions(options.filter((_, idx) => idx !== i))
  }
  const updateOption = (i: number, value: string): void => {
    setOptions(options.map((o, idx) => (idx === i ? value : o)))
  }

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    const trimmedOptions = options.map((o) => o.trim()).filter((o) => o.length > 0)
    if (!question.trim() || trimmedOptions.length < 2) {
      toast.error('Add a question and at least 2 options')
      return
    }
    await onCreate({
      question: question.trim(),
      options: trimmedOptions,
      closesAt: new Date(closesAt).toISOString(),
    })
    setQuestion('')
    setOptions(['', ''])
  }

  return (
    <Modal title="New poll" open={open} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        <Input
          label="Question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          hint="e.g. 'Beach or park on Saturday?'"
          fullWidth
        />
        <div className="space-y-2">
          <span className="text-sm font-medium">Options ({options.length}/6)</span>
          {options.map((option, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                label={`Option ${i + 1}`}
                value={option}
                onChange={(e) => updateOption(i, e.target.value)}
                fullWidth
              />
              {options.length > 2 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => removeOption(i)}
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  aria-label={`Remove option ${i + 1}`}
                >
                  Remove
                </Button>
              ) : null}
            </div>
          ))}
          {options.length < 6 ? (
            <Button type="button" size="sm" variant="secondary" onClick={addOption} icon={<Plus className="h-3.5 w-3.5" />}>
              Add option
            </Button>
          ) : null}
        </div>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Closes at</span>
          <input
            type="datetime-local"
            value={closesAt}
            onChange={(e) => setClosesAt(e.target.value)}
            className="w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
        </label>
        <div className="flex gap-3">
          <Button type="submit" loading={pending}>Create poll</Button>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Modal>
  )
}
