import dotenv from 'dotenv'
import { z } from 'zod'

// Only load `.env` if core env vars are missing. This prevents a local
// `.env` from overriding explicit SAM/local env-vars or CI settings.
if (!process.env.NODE_ENV && !process.env.MONGODB_URI && !process.env.JWT_SECRET) {
  dotenv.config()
}

const requiredVariables = ['NODE_ENV', 'JWT_SECRET', 'APP_URL'] as const

for (const variableName of requiredVariables) {
  if (!process.env[variableName] || process.env[variableName]?.trim() === '') {
    throw new Error(`Missing required environment variable: ${variableName}`)
  }
}

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  NODE_ENV: z.enum(['development', 'production', 'test']),
  JWT_SECRET: z.string().min(1),
  APP_URL: z.string().url(),
  MONGODB_URI: z.string().min(1).optional(),
  MONGODB_DB_NAME: z.string().min(1).default('kinevents'),
  EMAIL_FROM_NAME: z.string().default('KinEvents'),
  EMAIL_SERVICE_URL: z.string().optional(),
  EMAIL_SERVICE_API_KEY: z.string().optional(),
  OWNER_EMAIL: z.string().optional(),
  WHATSAPP_PHONE_ID: z.string().optional(),
  WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().optional(),
  WHATSAPP_TOKEN: z.string().optional(),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  LOGIN_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
  AUTH_THROTTLE_SECRET: z.string().optional(),
  AUTH_AUDIT_RETENTION_HOURS: z.coerce.number().int().positive().default(168),
})

export const env = envSchema.parse({
  PORT: process.env.PORT,
  NODE_ENV: process.env.NODE_ENV,
  JWT_SECRET: process.env.JWT_SECRET,
  APP_URL: process.env.APP_URL,
  MONGODB_URI: process.env.MONGODB_URI,
  MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
  EMAIL_FROM_NAME: process.env.EMAIL_FROM_NAME,
  EMAIL_SERVICE_URL: process.env.EMAIL_SERVICE_URL,
  EMAIL_SERVICE_API_KEY: process.env.EMAIL_SERVICE_API_KEY,
  OWNER_EMAIL: process.env.OWNER_EMAIL,
  WHATSAPP_PHONE_ID: process.env.WHATSAPP_PHONE_ID,
  WHATSAPP_BUSINESS_ACCOUNT_ID: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID,
  WHATSAPP_TOKEN: process.env.WHATSAPP_TOKEN,
  LOGIN_RATE_LIMIT_MAX: process.env.LOGIN_RATE_LIMIT_MAX,
  LOGIN_RATE_LIMIT_WINDOW_MINUTES: process.env.LOGIN_RATE_LIMIT_WINDOW_MINUTES,
  AUTH_THROTTLE_SECRET: process.env.AUTH_THROTTLE_SECRET,
  AUTH_AUDIT_RETENTION_HOURS: process.env.AUTH_AUDIT_RETENTION_HOURS,
})
