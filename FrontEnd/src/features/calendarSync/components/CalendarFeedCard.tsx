import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Calendar, Copy, RefreshCw } from 'lucide-react'

import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { env } from '@/config/env'
import { getData, postData } from '@/services/api/apiClient'
import { useFeatureFlags } from '@/features/featureFlags'

interface CalendarFeedResponse {
  token: string | null
}

interface RotateResponse {
  token: string
}

/**
 * Profile card for the per-user ICS calendar feed URL. Shows "Create
 * link" when the user has no token yet; once minted, shows the full
 * URL plus Copy + Reset actions. Hidden entirely when the calendarSync
 * feature flag is off.
 */
export function CalendarFeedCard() {
  const flags = useFeatureFlags()
  const client = useQueryClient()

  const feed = useQuery<CalendarFeedResponse>({
    queryKey: ['me', 'calendar-feed'],
    queryFn: () => getData<CalendarFeedResponse>('/api/me/calendar-feed'),
    enabled: flags.calendarSync,
  })

  const rotate = useMutation({
    mutationFn: () => postData<RotateResponse, Record<string, never>>('/api/me/ics/rotate', {}),
    onSuccess: () => {
      toast.success('Calendar link ready')
      client.invalidateQueries({ queryKey: ['me', 'calendar-feed'] })
    },
    onError: (err: Error) => toast.error(err.message || 'Failed to update calendar link'),
  })

  if (!flags.calendarSync) return null

  const apiBase = env.apiUrl?.replace(/\/$/, '') ?? ''
  const token = feed.data?.token ?? null
  const feedUrl = token ? `${apiBase}/api/ics/feed?token=${encodeURIComponent(token)}` : null

  const copyUrl = async () => {
    if (!feedUrl) return
    try {
      await navigator.clipboard.writeText(feedUrl)
      toast.success('Copied calendar link')
    } catch {
      toast.error('Could not copy — tap and hold the URL instead')
    }
  }

  return (
    <Card className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
          <Calendar className="w-5 h-5 text-primary" />
        </div>
        <div className="flex-1">
          <p className="font-semibold text-sm">My calendar feed</p>
          <p className="text-xs text-muted-foreground">
            Subscribe from Google / Apple / Outlook. Updates within an hour of changes.
          </p>
        </div>
      </div>

      {token && feedUrl ? (
        <>
          <code
            className="block w-full overflow-x-auto rounded-xl bg-muted px-3 py-2 text-xs"
            data-testid="calendar-feed-url"
          >
            {feedUrl}
          </code>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={copyUrl}
              icon={<Copy className="h-4 w-4" />}
            >
              Copy link
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={rotate.isPending}
              onClick={() => {
                if (!window.confirm('Reset your calendar link? Any existing subscriptions will stop updating until you share the new URL.')) return
                rotate.mutate()
              }}
              icon={<RefreshCw className="h-4 w-4" />}
            >
              Reset link
            </Button>
          </div>
        </>
      ) : (
        <Button
          type="button"
          size="sm"
          loading={rotate.isPending}
          onClick={() => rotate.mutate()}
          icon={<Calendar className="h-4 w-4" />}
        >
          Create my calendar link
        </Button>
      )}
    </Card>
  )
}
