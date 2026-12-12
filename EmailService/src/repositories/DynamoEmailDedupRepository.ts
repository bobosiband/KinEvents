import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb'
import { AppConfig } from '../config/AppConfig'
import type { EmailDedupClaim, IEmailDedupRepository } from './IEmailDedupRepository'

export class DynamoEmailDedupRepository implements IEmailDedupRepository {
  private readonly client: DynamoDBDocumentClient
  private readonly tableName: string

  public constructor(client?: DynamoDBDocumentClient, tableName?: string) {
    this.client = client ?? DynamoDBDocumentClient.from(new DynamoDBClient({ region: AppConfig.awsRegion }))
    this.tableName = tableName ?? AppConfig.emailDedupTable
  }

  public async tryClaim(claim: EmailDedupClaim): Promise<boolean> {
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: { ...claim },
          ConditionExpression: 'attribute_not_exists(dedupKey)',
        }),
      )
      return true
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false
      const name = error instanceof Error ? error.name : ''
      if (name === 'ConditionalCheckFailedException') return false
      throw error
    }
  }
}
