import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { ClamAvDaemonClient } from '../messagingEngine';

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const MIME_BY_SIGNATURE = [
  { mimeType: 'application/pdf', extension: /\.pdf$/i, matches: (bytes: Buffer) => bytes.subarray(0, 5).toString('ascii') === '%PDF-' },
  { mimeType: 'image/jpeg', extension: /\.(jpe?g)$/i, matches: (bytes: Buffer) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  { mimeType: 'image/png', extension: /\.png$/i, matches: (bytes: Buffer) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
] as const;

export class KycDocumentStorageError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'KycDocumentStorageError';
    Object.setPrototypeOf(this, KycDocumentStorageError.prototype);
  }
}

export interface KycStoredDocument {
  objectKey: string;
  encryptedVaultUri: string;
  sha256: string;
  mimeType: string;
  fileSizeBytes: number;
  ivHex: string;
  authTagHex: string;
  wrappedDataKey: string;
  encryptionKeyId: string;
  virusScanEngine: string;
  virusScannedAt: string;
}

export interface KycObjectStore {
  putObject(objectKey: string, body: Buffer): Promise<void>;
  getObject(objectKey: string): Promise<Buffer>;
  deleteObject(objectKey: string): Promise<void>;
}

interface VaultWrappedKey {
  ciphertext: string;
  keyVersion: number;
}

interface StorageConfig {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

function getStorageConfig(): StorageConfig {
  const bucket = process.env.S3_BUCKET_DOCS?.trim();
  const region = process.env.S3_REGION?.trim();
  const accessKeyId = process.env.S3_ACCESS_KEY?.trim();
  const secretAccessKey = process.env.S3_SECRET_KEY?.trim();
  const endpoint = process.env.S3_ENDPOINT?.trim();
  if (!bucket || !region || !accessKeyId || !secretAccessKey) {
    throw new KycDocumentStorageError(
      'KYC_STORAGE_NOT_CONFIGURED',
      'Le stockage privé KYC n’est pas configuré.',
      503
    );
  }
  return {
    bucket,
    region,
    endpoint: endpoint || undefined,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
  };
}

class AwsKycObjectStore implements KycObjectStore {
  private client: S3Client | null = null;
  private bucket: string | null = null;

  private getClient(): { client: S3Client; bucket: string } {
    const config = getStorageConfig();
    if (!this.client) {
      this.client = new S3Client({
        region: config.region,
        endpoint: config.endpoint,
        forcePathStyle: config.forcePathStyle,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      });
      this.bucket = config.bucket;
    }
    return { client: this.client, bucket: this.bucket ?? config.bucket };
  }

  public async putObject(objectKey: string, body: Buffer): Promise<void> {
    const { client, bucket } = this.getClient();
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          Body: body,
          ContentType: 'application/octet-stream',
          ServerSideEncryption: 'AES256',
        })
      );
    } catch {
      throw new KycDocumentStorageError(
        'KYC_STORAGE_WRITE_FAILED',
        'Le document chiffré n’a pas pu être enregistré dans le stockage privé.',
        503
      );
    }
  }

  public async getObject(objectKey: string): Promise<Buffer> {
    const { client, bucket } = this.getClient();
    try {
      const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }));
      if (!response.Body) {
        throw new KycDocumentStorageError(
          'KYC_STORAGE_OBJECT_NOT_FOUND',
          'Le document chiffré est introuvable dans le stockage privé.',
          404
        );
      }
      return Buffer.from(await response.Body.transformToByteArray());
    } catch (error) {
      if (error instanceof KycDocumentStorageError) throw error;
      throw new KycDocumentStorageError(
        'KYC_STORAGE_READ_FAILED',
        'Le document chiffré n’a pas pu être lu depuis le stockage privé.',
        503
      );
    }
  }

  public async deleteObject(objectKey: string): Promise<void> {
    const { client, bucket } = this.getClient();
    try {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }));
    } catch {
      throw new KycDocumentStorageError(
        'KYC_STORAGE_CLEANUP_FAILED',
        'Le document chiffré temporaire n’a pas pu être supprimé après une erreur.',
        503
      );
    }
  }
}

async function wrapDataKey(dataKey: Buffer): Promise<VaultWrappedKey> {
  const address = process.env.KMS_VAULT_ADDR?.trim().replace(/\/+$/, '');
  const token = process.env.KMS_VAULT_TOKEN?.trim();
  const keyName = process.env.KMS_VAULT_TRANSIT_KEY?.trim();
  if (!address || !token || !keyName) {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_NOT_CONFIGURED',
      'Le service de gestion des clés KYC n’est pas configuré.',
      503
    );
  }

  let response: Response;
  try {
    response = await fetch(`${address}/v1/transit/encrypt/${encodeURIComponent(keyName)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Vault-Token': token,
      },
      body: JSON.stringify({ plaintext: dataKey.toString('base64') }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_UNAVAILABLE',
      'Le service de gestion des clés KYC est indisponible.',
      503
    );
  }

  if (!response.ok) {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_UNAVAILABLE',
      'Le service de gestion des clés KYC a refusé la demande de chiffrement.',
      503
    );
  }
  let payload: { data?: { ciphertext?: string; key_version?: number } };
  try {
    payload = (await response.json()) as { data?: { ciphertext?: string; key_version?: number } };
  } catch {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_INVALID_RESPONSE',
      'Le service de gestion des clés KYC a retourné une réponse illisible.',
      503
    );
  }
  if (
    !payload.data?.ciphertext ||
    !Number.isSafeInteger(payload.data.key_version) ||
    (payload.data.key_version as number) < 1
  ) {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_INVALID_RESPONSE',
      'Le service de gestion des clés KYC a retourné une réponse invalide.',
      503
    );
  }
  return {
    ciphertext: payload.data.ciphertext,
    keyVersion: payload.data.key_version as number,
  };
}

async function unwrapDataKey(wrappedDataKey: string): Promise<Buffer> {
  const address = process.env.KMS_VAULT_ADDR?.trim().replace(/\/+$/, '');
  const token = process.env.KMS_VAULT_TOKEN?.trim();
  const keyName = process.env.KMS_VAULT_TRANSIT_KEY?.trim();
  if (!address || !token || !keyName) {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_NOT_CONFIGURED',
      'Le service de gestion des clés KYC n’est pas configuré.',
      503
    );
  }

  let response: Response;
  try {
    response = await fetch(`${address}/v1/transit/decrypt/${encodeURIComponent(keyName)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Vault-Token': token,
      },
      body: JSON.stringify({ ciphertext: wrappedDataKey }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_UNAVAILABLE',
      'Le service de gestion des clés KYC est indisponible.',
      503
    );
  }
  if (!response.ok) {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_UNAVAILABLE',
      'Le service de gestion des clés KYC a refusé la demande de déchiffrement.',
      503
    );
  }

  let payload: { data?: { plaintext?: string } };
  try {
    payload = (await response.json()) as { data?: { plaintext?: string } };
  } catch {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_INVALID_RESPONSE',
      'Le service de gestion des clés KYC a retourné une réponse illisible.',
      503
    );
  }
  if (!payload.data?.plaintext) {
    throw new KycDocumentStorageError(
      'KYC_KEY_PROVIDER_INVALID_RESPONSE',
      'Le service de gestion des clés KYC a retourné une réponse invalide.',
      503
    );
  }
  return Buffer.from(payload.data.plaintext, 'base64');
}

export class KycDocumentStorageService {
  constructor(
    private readonly objectStore: KycObjectStore = new AwsKycObjectStore(),
    private readonly scanFile: typeof ClamAvDaemonClient.scanStreamWithClamd = (buffer) =>
      ClamAvDaemonClient.scanStreamWithClamd(buffer),
    private readonly wrapKey: typeof wrapDataKey = wrapDataKey,
    private readonly unwrapKey: typeof unwrapDataKey = unwrapDataKey
  ) {}

  public async storeDocument(params: {
    dossierId: string;
    docType: string;
    fileName: string;
    file: Buffer;
    allowedFormats?: string;
    maxFileSizeBytes?: number;
  }): Promise<KycStoredDocument> {
    const fileName = params.fileName.replace(/\\/g, '/').split('/').pop()?.trim() ?? '';
    const file = params.file;
    if (!fileName || fileName.length > 255 || /[\u0000-\u001f\u007f]/.test(fileName)) {
      throw new KycDocumentStorageError('KYC_INVALID_FILE_NAME', 'Nom de fichier invalide.', 400);
    }
    if (!Buffer.isBuffer(file) || file.length === 0) {
      throw new KycDocumentStorageError('KYC_FILE_REQUIRED', 'Un fichier non vide est obligatoire.', 400);
    }
    const maxFileSizeBytes = Math.min(
      MAX_DOCUMENT_BYTES,
      params.maxFileSizeBytes ?? MAX_DOCUMENT_BYTES
    );
    if (file.length > maxFileSizeBytes) {
      throw new KycDocumentStorageError(
        'KYC_FILE_SIZE_EXCEEDS_10MB',
        `La taille du fichier dépasse la limite autorisée de ${Math.floor(
          maxFileSizeBytes / (1024 * 1024)
        )} Mo.`,
        413
      );
    }

    const detectedType = MIME_BY_SIGNATURE.find(
      (candidate) => candidate.extension.test(fileName) && candidate.matches(file)
    );
    if (!detectedType) {
      throw new KycDocumentStorageError(
        'KYC_FILE_TYPE_INVALID',
        'Le contenu du fichier ne correspond pas à un PDF, JPG ou PNG valide.',
        415
      );
    }
    const formatName =
      detectedType.mimeType === 'application/pdf'
        ? 'PDF'
        : detectedType.mimeType === 'image/jpeg'
        ? 'JPG'
        : 'PNG';
    const allowedFormats = params.allowedFormats
      ?.split(',')
      .map((format) => format.trim().toUpperCase());
    if (allowedFormats && !allowedFormats.includes(formatName)) {
      throw new KycDocumentStorageError(
        'KYC_FILE_FORMAT_NOT_ALLOWED',
        `Le format ${formatName} n’est pas autorisé pour ce type de document.`,
        415
      );
    }

    let scanResult;
    try {
      scanResult = await this.scanFile(file);
    } catch {
      throw new KycDocumentStorageError(
        'KYC_ANTIVIRUS_SCAN_FAILED',
        'Le contrôle antivirus n’a pas pu être effectué.',
        503
      );
    }
    if (
      scanResult.status !== 'CLEAN' ||
      !scanResult.engine.trim() ||
      !Number.isFinite(Date.parse(scanResult.scannedAt))
    ) {
      throw new KycDocumentStorageError(
        scanResult.status === 'INFECTED' || scanResult.status === 'QUARANTINED'
          ? 'KYC_FILE_INFECTED'
          : 'KYC_ANTIVIRUS_SCAN_FAILED',
        scanResult.status === 'INFECTED' || scanResult.status === 'QUARANTINED'
          ? 'Le fichier a été refusé par le contrôle antivirus.'
          : 'Le contrôle antivirus est indisponible ; le fichier n’a pas été accepté.',
        scanResult.status === 'INFECTED' || scanResult.status === 'QUARANTINED' ? 422 : 503
      );
    }

    const dataKey = randomBytes(32);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', dataKey, iv);
    const encryptedBytes = Buffer.concat([cipher.update(file), cipher.final()]);
    let wrappedKey: VaultWrappedKey;
    try {
      wrappedKey = await this.wrapKey(dataKey);
    } finally {
      dataKey.fill(0);
    }
    const sha256 = createHash('sha256').update(file).digest('hex');
    const objectKey = `kyc/${params.dossierId}/${randomUUID()}.enc`;

    await this.objectStore.putObject(objectKey, encryptedBytes);

    const bucket = process.env.S3_BUCKET_DOCS?.trim();
    if (!bucket) {
      await this.objectStore.deleteObject(objectKey);
      throw new KycDocumentStorageError(
        'KYC_STORAGE_NOT_CONFIGURED',
        'Le stockage privé KYC n’est pas configuré.',
        503
      );
    }

    return {
      objectKey,
      encryptedVaultUri: `s3://${bucket}/${objectKey}`,
      sha256,
      mimeType: detectedType.mimeType,
      fileSizeBytes: file.length,
      ivHex: iv.toString('hex'),
      authTagHex: cipher.getAuthTag().toString('hex'),
      wrappedDataKey: wrappedKey.ciphertext,
      encryptionKeyId: `${process.env.KMS_VAULT_TRANSIT_KEY?.trim()}/v${wrappedKey.keyVersion}`,
      virusScanEngine: scanResult.engine,
      virusScannedAt: scanResult.scannedAt,
    };
  }

  public deleteDocument(objectKey: string): Promise<void> {
    return this.objectStore.deleteObject(objectKey);
  }

  public async decryptDocument(params: {
    objectKey: string;
    wrappedDataKey: string;
    ivHex: string;
    authTagHex: string;
    sha256: string;
  }): Promise<Buffer> {
    if (
      !/^[a-f0-9]{24}$/i.test(params.ivHex) ||
      !/^[a-f0-9]{32}$/i.test(params.authTagHex) ||
      !/^[a-f0-9]{64}$/i.test(params.sha256)
    ) {
      throw new KycDocumentStorageError(
        'KYC_DOCUMENT_METADATA_INVALID',
        'Les métadonnées cryptographiques du document sont invalides.',
        422
      );
    }

    const encryptedBytes = await this.objectStore.getObject(params.objectKey);
    if (encryptedBytes.length > MAX_DOCUMENT_BYTES + 16) {
      throw new KycDocumentStorageError(
        'KYC_DOCUMENT_INTEGRITY_FAILED',
        'La taille du document chiffré dépasse la limite autorisée.',
        422
      );
    }
    const dataKey = await this.unwrapKey(params.wrappedDataKey);
    if (dataKey.length !== 32) {
      dataKey.fill(0);
      throw new KycDocumentStorageError(
        'KYC_KEY_PROVIDER_INVALID_RESPONSE',
        'Le service de gestion des clés a retourné une clé invalide.',
        503
      );
    }

    let plaintext: Buffer;
    try {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        dataKey,
        Buffer.from(params.ivHex, 'hex')
      );
      decipher.setAuthTag(Buffer.from(params.authTagHex, 'hex'));
      plaintext = Buffer.concat([decipher.update(encryptedBytes), decipher.final()]);
    } catch {
      throw new KycDocumentStorageError(
        'KYC_DOCUMENT_INTEGRITY_FAILED',
        'Le document n’a pas passé la vérification d’intégrité cryptographique.',
        422
      );
    } finally {
      dataKey.fill(0);
    }

    const actualHash = createHash('sha256').update(plaintext).digest();
    const expectedHash = Buffer.from(params.sha256, 'hex');
    if (!timingSafeEqual(actualHash, expectedHash)) {
      plaintext.fill(0);
      throw new KycDocumentStorageError(
        'KYC_DOCUMENT_INTEGRITY_FAILED',
        'L’empreinte du document déchiffré ne correspond pas à la valeur enregistrée.',
        422
      );
    }
    return plaintext;
  }
}

export const kycDocumentStorageService = new KycDocumentStorageService();
