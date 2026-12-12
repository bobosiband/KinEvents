import { useEffect, useState } from 'react'
import { Card } from '@/components/ui/Card/Card'
import { Badge } from '@/components/ui/Badge/Badge'
import { getData } from '@/services/api/apiClient'
import { ENDPOINTS } from '@/services/api/endpoints'
import { todaySydney } from '@/utils/familyClock'

interface EmailLogRow {
  readonly id: string
  readonly templateName: string
  readonly recipientEmail: string
  readonly recipientId: string
  readonly subject: string
  readonly status: 'sent' | 'failed' | 'skipped'
  readonly createdAt: string
  readonly sentAt?: string
  readonly error?: string
}

interface StatusCount {
  readonly sent: number
  readonly failed: number
  readonly skipped: number
}

function sydneyDateOf(iso: string): string {
  const d = new Date(iso)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d)
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`
}

function tallyByTemplate(rows: readonly EmailLogRow[]): Map<string, StatusCount> {
  const out = new Map<string, StatusCount>()
  for (const row of rows) {
    const prev = out.get(row.templateName) ?? { sent: 0, failed: 0, skipped: 0 }
    const next: StatusCount =
      row.status === 'sent'
        ? { ...prev, sent: prev.sent + 1 }
        : row.status === 'failed'
          ? { ...prev, failed: prev.failed + 1 }
          : { ...prev, skipped: prev.skipped + 1 }
    out.set(row.templateName, next)
  }
  return out
}

export function EmailsToday() {
  const [logs, setLogs] = useState<readonly EmailLogRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await getData<readonly EmailLogRow[]>(ENDPOINTS.ADMIN_EMAIL_LOGS)
        if (cancelled) return
        setLogs(data ?? [])
      } catch (err) {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Failed to load email logs')
        setLogs([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const today = todaySydney()
  const todaysLogs = (logs ?? []).filter((row) => sydneyDateOf(row.createdAt) === today)
  const tally = tallyByTemplate(todaysLogs)

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Emails today</h1>
        <p className="text-sm text-muted-foreground">
          Rows from the EmailService log for {today} (Australia/Sydney).
        </p>
      </div>

      {error ? (
        <Card className="p-3 text-sm text-destructive">{error}</Card>
      ) : null}

      <Card className="space-y-2">
        <div className="font-medium">By template</div>
        {tally.size === 0 ? (
          <div className="text-sm text-muted-foreground">No emails sent today.</div>
        ) : (
          Array.from(tally.entries()).map(([template, counts]) => (
            <div key={template} className="flex items-center justify-between gap-4 py-2">
              <div className="font-mono text-sm">{template}</div>
              <div className="flex items-center gap-2">
                <Badge variant="success">{counts.sent} sent</Badge>
                {counts.failed > 0 ? <Badge variant="danger">{counts.failed} failed</Badge> : null}
                {counts.skipped > 0 ? <Badge variant="neutral">{counts.skipped} skipped</Badge> : null}
              </div>
            </div>
          ))
        )}
      </Card>

      <Card className="space-y-2">
        <div className="font-medium">All rows today</div>
        {todaysLogs.length === 0 ? (
          <div className="text-sm text-muted-foreground">No rows.</div>
        ) : (
          <div className="divide-y">
            {todaysLogs.map((row) => (
              <div key={row.id} className="py-2 text-sm flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="truncate">{row.subject}</div>
                  <div className="text-xs text-muted-foreground truncate">
                    {row.templateName} → {row.recipientEmail}
                  </div>
                </div>
                <Badge
                  variant={row.status === 'sent' ? 'success' : row.status === 'failed' ? 'danger' : 'neutral'}
                >
                  {row.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
