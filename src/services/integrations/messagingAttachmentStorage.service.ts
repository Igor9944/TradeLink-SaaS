import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

export interface MessagingAttachmentObjectStore {
  putObject(storageKey: string, content: Buffer): Promise<void>;
  getObject(storageKey: string): Promise<Buffer>;
  deleteObject(storageKey: string): Promise<void>;
}

export class MessagingAttachmentStorageError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number
  ) {
    super(code);
    this.name = 'MessagingAttachmentStorageError';
  }
}

export class S3MessagingAttachmentObjectStore implements MessagingAttachmentObjectStore {
  private client: S3Client | null = null;
  private bucket: string | null = null;

  private getClient(): { client: S3Client; bucket: string } {
    const bucket = process.env.S3_BUCKET_DOCS?.trim();
    const region = process.env.S3_REGION?.trim();
    const accessKeyId = process.env.S3_ACCESS_KEY?.trim();
    const secretAccessKey = process.env.S3_SECRET_KEY?.trim();
    const endpoint = process.env.S3_ENDPOINT?.trim();
    if (!bucket || !region || !accessKeyId || !secretAccessKey) {
      throw new MessagingAttachmentStorageError('MESSAGING_PRIVATE_STORAGE_NOT_CONFIGURED', 503);
    }

    if (!this.client) {
      this.client = new S3Client({
        region,
        endpoint: endpoint || undefined,
        forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
        credentials: { accessKeyId, secretAccessKey },
      });
      this.bucket = bucket;
    }

    return { client: this.client, bucket: this.bucket ?? bucket };
  }

  public async putObject(storageKey: string, content: Buffer): Promise<void> {
    const { client, bucket } = this.getClient();
    try {
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: content,
        ContentType: 'application/octet-stream',
        ServerSideEncryption: 'AES256',
      }));
    } catch {
      throw new MessagingAttachmentStorageError('MESSAGING_PRIVATE_STORAGE_WRITE_FAILED', 503);
    }
  }

  public async getObject(storageKey: string): Promise<Buffer> {
    const { client, bucket } = this.getClient();
    try {
      const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: storageKey }));
      if (!response.Body) {
        throw new MessagingAttachmentStorageError('MESSAGING_ATTACHMENT_OBJECT_NOT_FOUND', 404);
      }
      return Buffer.from(await response.Body.transformToByteArray());
    } catch (error) {
      if (error instanceof MessagingAttachmentStorageError) throw error;
      throw new MessagingAttachmentStorageError('MESSAGING_PRIVATE_STORAGE_READ_FAILED', 503);
    }
  }

  public async deleteObject(storageKey: string): Promise<void> {
    const { client, bucket } = this.getClient();
    try {
      await client.send(new DeleteObjectCommand({
        Bucket: bucket,
        Key: storageKey,
      }));
    } catch {
      throw new MessagingAttachmentStorageError('MESSAGING_PRIVATE_STORAGE_DELETE_FAILED', 503);
    }
  }
}

export const defaultMessagingAttachmentObjectStore = new S3MessagingAttachmentObjectStore();
