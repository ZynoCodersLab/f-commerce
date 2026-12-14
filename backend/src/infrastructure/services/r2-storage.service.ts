import { randomUUID } from 'node:crypto';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type {
  BusinessLogoStorage,
  UploadedBusinessLogo,
} from '../../application/ports/business-logo-storage.js';
import type {
  ProductImageStorage,
  UploadedProductImage,
} from '../../application/ports/product-image-storage.js';
import { detectImageType, imageExtensionForMimeType } from '../../domain/image-type.js';
import { config } from '../config.js';

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export interface R2StorageConfig {
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  bucketName?: string;
  publicBaseUrl?: string;
}

interface ResolvedR2StorageConfig {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string;
}

/**
 * S3-compatible object storage adapter targeting Cloudflare R2.
 *
 * Uses `region: 'auto'` and disables automatic CRC checksum headers unless
 * required so PutObject works reliably against R2 across AWS SDK v3 releases.
 */
export class R2StorageService implements BusinessLogoStorage, ProductImageStorage {
  private client: S3Client | null = null;
  private readonly rawConfig: R2StorageConfig;

  constructor(storageConfig?: R2StorageConfig) {
    this.rawConfig = storageConfig ?? {
      endpoint: config.R2_ENDPOINT,
      accessKeyId: config.R2_ACCESS_KEY_ID,
      secretAccessKey: config.R2_SECRET_ACCESS_KEY,
      bucketName: config.R2_BUCKET_NAME,
      publicBaseUrl: config.R2_PUBLIC_BASE_URL,
    };
  }

  async uploadBusinessLogo(buffer: Buffer, businessId: string): Promise<UploadedBusinessLogo> {
    const keyPrefix = `business-logos/${businessId}`;
    const uploaded = await this.uploadObject(buffer, keyPrefix);
    return { url: uploaded.url, key: uploaded.key };
  }

  async uploadProductImage(
    buffer: Buffer,
    businessId: string,
    variant = false,
  ): Promise<UploadedProductImage> {
    const keyPrefix = variant ? `products/${businessId}/variants` : `products/${businessId}`;
    const uploaded = await this.uploadObject(buffer, keyPrefix);
    return { url: uploaded.url, publicId: uploaded.key };
  }

  async deleteProductImage(publicId: string): Promise<void> {
    const resolved = this.resolveConfig();
    const client = this.getClient(resolved);
    await client.send(
      new DeleteObjectCommand({
        Bucket: resolved.bucketName,
        Key: publicId,
      }),
    );
  }

  private async uploadObject(
    buffer: Buffer,
    keyPrefix: string,
  ): Promise<{ url: string; key: string }> {
    const mimeType = detectImageType(buffer);
    if (!mimeType) {
      throw new Error('Unsupported image format');
    }

    const resolved = this.resolveConfig();
    const client = this.getClient(resolved);
    const extension = imageExtensionForMimeType(mimeType);
    const key = `${keyPrefix}/${randomUUID()}.${extension}`;

    await client.send(
      new PutObjectCommand({
        Bucket: resolved.bucketName,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      }),
    );

    return {
      url: `${resolved.publicBaseUrl}/${key}`,
      key,
    };
  }

  private resolveConfig(): ResolvedR2StorageConfig {
    const endpoint = this.rawConfig.endpoint?.trim();
    const accessKeyId = this.rawConfig.accessKeyId?.trim();
    const secretAccessKey = this.rawConfig.secretAccessKey?.trim();
    const bucketName = this.rawConfig.bucketName?.trim();
    const publicBaseUrl = this.rawConfig.publicBaseUrl?.trim().replace(/\/+$/, '');

    if (!endpoint || !accessKeyId || !secretAccessKey || !bucketName || !publicBaseUrl) {
      throw new Error(
        'Cloudflare R2 storage is not configured. Set R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL.',
      );
    }

    return {
      endpoint,
      accessKeyId,
      secretAccessKey,
      bucketName,
      publicBaseUrl,
    };
  }

  private getClient(resolved: ResolvedR2StorageConfig): S3Client {
    if (!this.client) {
      this.client = new S3Client({
        region: 'auto',
        endpoint: resolved.endpoint,
        credentials: {
          accessKeyId: resolved.accessKeyId,
          secretAccessKey: resolved.secretAccessKey,
        },
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      });
    }
    return this.client;
  }
}
