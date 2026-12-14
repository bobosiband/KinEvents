import express, { type NextFunction, type Request, type Response } from 'express'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import swaggerUi from 'swagger-ui-express'

import swaggerDocument from './config/swagger'
import { readData, waitForDb, isDbReady } from './config/db'
import approveAccessHandler from '../api/auth/approve-access'
import requestAccessHandler from '../api/auth/request-access'
import loginHandler from '../api/auth/login'
import revokeAccessHandler from '../api/auth/revoke-access'
import pinVerifyHandler from '../api/auth/pin/verify'
import pinSetupRequestHandler from '../api/auth/pin/setup-request'
import pinSetupConfirmHandler from '../api/auth/pin/setup-confirm'
import pinChangeHandler from '../api/auth/pin/change'
import devicesListHandler from '../api/auth/devices/index'
import devicesForgetHandler from '../api/auth/devices/forget'
import adminContentHandler from '../api/admin/content'
import adminDashboardHandler from '../api/admin/dashboard'
import createAdminHandler from '../api/admin/create-admin'
import adminCleanupHandler from '../api/admin/cleanup'
import emailLogsHandler from '../api/admin/email-logs'
import invalidPhonesHandler from '../api/admin/invalid-phones'
import birthdayGenerateHandler from '../api/birthdays/generate'
import birthdayRemindersHandler from '../api/birthdays/reminders'
import birthdayUpcomingHandler from '../api/birthdays/upcoming'
import eventByIdHandler from '../api/events/[id]'
import eventsHandler from '../api/events/index'
import eventRemindersHandler from '../api/events/reminders'
import eventRsvpHandler from '../api/events/rsvp'
import notificationsHandler from '../api/notifications/index'
import notificationSendHandler from '../api/notifications/send'
import notificationReadHandler from '../api/notifications/[id]/read'
import notificationByIdHandler from '../api/notifications/[id]'
import userByIdHandler from '../api/users/[id]'
import usersHandler from '../api/users/index'
import promoteUserHandler from '../api/users/promote'
import debugDbHandler from '../api/debug/db'
import configFlagsHandler from '../api/config/flags'
import configAdminPagesHandler from '../api/config/admin-pages'
import icsFeedHandler from '../api/ics/feed'
import icsRotateHandler from '../api/me/ics/rotate'
import calendarFeedHandler from '../api/me/calendar-feed'
import adminResetCalendarTokenHandler from '../api/admin/users/reset-calendar-token'
import eventCommentsHandler from '../api/events/[eventId]/comments'
import eventCommentByIdHandler from '../api/events/[eventId]/comments/[commentId]'
import celebrateEventHandler from '../api/celebrate/[eventId]'
import celebrateWishesHandler from '../api/celebrate/[eventId]/wishes'
import adminHideWishHandler from '../api/admin/wishes/[id]/hide'
import sharedListsHandler from '../api/events/[eventId]/lists'
import sharedListItemsHandler from '../api/lists/[listId]/items'
import sharedListItemClaimHandler from '../api/lists/items/[itemId]/claim'
import ledgerListHandler from '../api/ledger/index'
import ledgerAdjustHandler from '../api/ledger/adjust'
import wishlistForEventHandler from '../api/events/[eventId]/wishlist'
import wishlistByIdHandler from '../api/wishlist/[id]'
import pollsHandler from '../api/polls/index'
import pollByIdHandler from '../api/polls/[id]'
import pollVoteHandler from '../api/polls/[id]/vote'
import pollCloseHandler from '../api/polls/[id]/close'
import chatMessagesHandler from '../api/chat/messages/index'
import chatMessagesReadHandler from '../api/chat/messages/read'
import chatMessageByIdHandler from '../api/chat/messages/[id]'
import chatUnreadCountHandler from '../api/chat/unread-count'
import { corsMiddleware } from './middleware/cors'
import giftPoolsHandler from '../api/gift-pools/index'
import giftPoolByIdHandler from '../api/gift-pools/[id]'
import giftPoolConfirmReceivedHandler from '../api/gift-pools/[id]/confirm-received'
import giftPoolContributeHandler from '../api/gift-pools/[id]/contribute'
import giftPoolByEventHandler from '../api/gift-pools/by-event/[eventId]'
import giftPoolPendingContributionsHandler from '../api/gift-pools/[id]/pending-contributions'
import giftPoolApproveContributionHandler from '../api/gift-pools/[id]/approve-contribution'
import giftPoolRejectContributionHandler from '../api/gift-pools/[id]/reject-contribution'
import giftPoolRecordContributionHandler from '../api/gift-pools/[id]/record-contribution'
import giftPoolReopenHandler from '../api/gift-pools/[id]/reopen'
import adminResetPinHandler from '../api/admin/users/reset-pin'
import pinStatusHandler from '../api/auth/pin/status'

type VercelHandler = (req: VercelRequest, res: VercelResponse) => void | Promise<void>

export const routes = [
  { method: 'all', path: '/api/auth/request-access', handler: requestAccessHandler },
  { method: 'all', path: '/api/auth/login', handler: loginHandler },
  { method: 'all', path: '/api/auth/approve-access', handler: approveAccessHandler },
  { method: 'all', path: '/api/auth/revoke-access', handler: revokeAccessHandler },
  { method: 'all', path: '/api/auth/pin/verify', handler: pinVerifyHandler },
  { method: 'all', path: '/api/auth/pin/setup/request', handler: pinSetupRequestHandler },
  { method: 'all', path: '/api/auth/pin/setup/confirm', handler: pinSetupConfirmHandler },
  { method: 'all', path: '/api/auth/pin/change', handler: pinChangeHandler },
  { method: 'all', path: '/api/auth/pin/status', handler: pinStatusHandler },
  { method: 'all', path: '/api/admin/users/reset-pin', handler: adminResetPinHandler },
  { method: 'all', path: '/api/auth/devices', handler: devicesListHandler },
  { method: 'all', path: '/api/auth/devices/forget', handler: devicesForgetHandler },
  { method: 'all', path: '/api/users', handler: usersHandler },
  { method: 'all', path: '/api/users/promote', handler: promoteUserHandler },
  { method: 'all', path: '/api/users/:id', handler: userByIdHandler },
  { method: 'all', path: '/api/events', handler: eventsHandler },
  { method: 'all', path: '/api/events/reminders', handler: eventRemindersHandler },
  { method: 'all', path: '/api/events/rsvp', handler: eventRsvpHandler },
  { method: 'all', path: '/api/events/:id', handler: eventByIdHandler },
  { method: 'all', path: '/api/birthdays/upcoming', handler: birthdayUpcomingHandler },
  { method: 'all', path: '/api/birthdays/reminders', handler: birthdayRemindersHandler },
  { method: 'all', path: '/api/birthdays/generate', handler: birthdayGenerateHandler },
  { method: 'all', path: '/api/notifications', handler: notificationsHandler },
  { method: 'all', path: '/api/notifications/send', handler: notificationSendHandler },
  { method: 'all', path: '/api/notifications/:id/read', handler: notificationReadHandler },
  { method: 'all', path: '/api/notifications/:id', handler: notificationByIdHandler },
  // Gift Pools — specific paths MUST come before /:id to avoid Express shadowing them
  { method: 'all', path: '/api/gift-pools/by-event/:eventId', handler: giftPoolByEventHandler },
  { method: 'all', path: '/api/gift-pools/:id/confirm-received', handler: giftPoolConfirmReceivedHandler },
  { method: 'all', path: '/api/gift-pools/:id/reopen', handler: giftPoolReopenHandler },
  { method: 'all', path: '/api/gift-pools/:id/pending-contributions', handler: giftPoolPendingContributionsHandler },
  { method: 'all', path: '/api/gift-pools/:id/approve-contribution', handler: giftPoolApproveContributionHandler },
  { method: 'all', path: '/api/gift-pools/:id/reject-contribution', handler: giftPoolRejectContributionHandler },
  { method: 'all', path: '/api/gift-pools/:id/record-contribution', handler: giftPoolRecordContributionHandler },
  { method: 'all', path: '/api/gift-pools/:id/contribute', handler: giftPoolContributeHandler },
  { method: 'all', path: '/api/gift-pools/:id', handler: giftPoolByIdHandler },
  { method: 'all', path: '/api/gift-pools', handler: giftPoolsHandler },
  // Keep /read ahead of the message collection route so the static path does not get
  // captured by the dynamic /api/chat/messages/:id handler.
  { method: 'all', path: '/api/chat/messages/read', handler: chatMessagesReadHandler },
  { method: 'all', path: '/api/chat/messages', handler: chatMessagesHandler },
  { method: 'all', path: '/api/chat/messages/:id', handler: chatMessageByIdHandler },
  { method: 'all', path: '/api/chat/unread-count', handler: chatUnreadCountHandler },
  { method: 'all', path: '/api/admin/create-admin', handler: createAdminHandler },
  { method: 'all', path: '/api/admin/dashboard', handler: adminDashboardHandler },
  { method: 'all', path: '/api/admin/content', handler: adminContentHandler },
  { method: 'all', path: '/api/admin/cleanup', handler: adminCleanupHandler },
  { method: 'all', path: '/api/admin/email-logs', handler: emailLogsHandler },
  { method: 'all', path: '/api/admin/invalid-phones', handler: invalidPhonesHandler },
  { method: 'all', path: '/api/debug/db', handler: debugDbHandler },
  { method: 'all', path: '/api/config/flags', handler: configFlagsHandler },
  { method: 'all', path: '/api/config/admin-pages', handler: configAdminPagesHandler },
  { method: 'all', path: '/api/ics/feed', handler: icsFeedHandler },
  { method: 'all', path: '/api/me/ics/rotate', handler: icsRotateHandler },
  { method: 'all', path: '/api/me/calendar-feed', handler: calendarFeedHandler },
  { method: 'all', path: '/api/admin/users/reset-calendar-token', handler: adminResetCalendarTokenHandler },
  { method: 'all', path: '/api/events/:eventId/comments/:commentId', handler: eventCommentByIdHandler },
  { method: 'all', path: '/api/events/:eventId/comments', handler: eventCommentsHandler },
  { method: 'all', path: '/api/celebrate/:eventId/wishes', handler: celebrateWishesHandler },
  { method: 'all', path: '/api/celebrate/:eventId', handler: celebrateEventHandler },
  { method: 'all', path: '/api/admin/wishes/:id/hide', handler: adminHideWishHandler },
  { method: 'all', path: '/api/events/:eventId/lists', handler: sharedListsHandler },
  { method: 'all', path: '/api/lists/:listId/items', handler: sharedListItemsHandler },
  { method: 'all', path: '/api/lists/items/:itemId/claim', handler: sharedListItemClaimHandler },
  { method: 'all', path: '/api/ledger/adjust', handler: ledgerAdjustHandler },
  { method: 'all', path: '/api/ledger', handler: ledgerListHandler },
  { method: 'all', path: '/api/events/:eventId/wishlist', handler: wishlistForEventHandler },
  { method: 'all', path: '/api/wishlist/:id', handler: wishlistByIdHandler },
  { method: 'all', path: '/api/polls', handler: pollsHandler },
  { method: 'all', path: '/api/polls/:id/vote', handler: pollVoteHandler },
  { method: 'all', path: '/api/polls/:id/close', handler: pollCloseHandler },
  { method: 'all', path: '/api/polls/:id', handler: pollByIdHandler },
] as const

function toVercelHandler(handler: VercelHandler) {
  return async (req: Request, res: Response) => {
    try {
      await handler(req as unknown as VercelRequest, res as unknown as VercelResponse)
    } catch (error) {
      console.error('[ROUTE] Unhandled error in handler:', error instanceof Error ? error.stack : error)

      if (!res.headersSent) {
        res.status(500).json({ success: false, message: 'An internal error occurred. Please try again.' })
      }
    }
  }
}

export function createApp() {
  const app = express()

  app.use(express.json())
  app.use(corsMiddleware)

  app.use((req, res, next) => {
    const startedAt = Date.now()

    res.on('finish', () => {
      const elapsedMs = Date.now() - startedAt
      console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} in ${elapsedMs}ms`)
    })

    next()
  })

  app.get('/health', async (_req, res) => {
    try {
      await waitForDb()
      const db = await readData()
      res.json({
        status: 'ok',
        env: process.env.NODE_ENV,
        dbReady: isDbReady(),
        userCount: db.users.length,
      })
    } catch (err) {
      res.status(503).json({ status: 'degraded', error: 'Database not ready' })
    }
  })

  app.get('/ready', async (_req, res) => {
    if (!isDbReady()) {
      res.status(503).json({ ready: false, reason: 'Database initializing' })
      return
    }
    res.json({ ready: true })
  })

  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument as unknown as swaggerUi.SwaggerUiOptions))
  
  for (const route of routes) {
    app[route.method](route.path, toVercelHandler(route.handler))
  }

  // Global error handler
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    console.error('[APP] Unhandled error:', err)
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'An unexpected error occurred.' })
    }
  })

  return app
}

export const app = createApp()
