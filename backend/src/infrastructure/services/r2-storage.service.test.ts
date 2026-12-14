import { describe, it, expect, vi, beforeEach } from 'vitest';

const { sendMock, s3ClientCtorMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  s3ClientCtorMock: vi.fn(),
}));

vi.mock('@aws-sdk/client-s3', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@aws-sdk/client-s3')>();
  return {
    ...actual,
    S3Client: vi.fn().mockImplementation(function (this: unknown, options: unknown) {
      s3ClientCtorMock(options);
      return { send: sendMock };
    }),
  };
});

import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { R2StorageService } from './r2-storage.service.js';

const PNG_BUFFER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_BUFFER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BUFFER = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

const VALID_CONFIG = {
  endpoint: 'https://account123.r2.cloudflarestorage.com',
  accessKeyId: 'r2-access-key',
  secretAccessKey: 'r2-secret-key',
  bucketName: 'fcommerce-media',
  publicBaseUrl: 'https://media.example.com/',
};

describe('R2StorageService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendMock.mockResolvedValue({});
  });

  it('constructs S3Client with Cloudflare R2 region, endpoint, and checksum settings', async () => {
    const service = new R2StorageService(VALID_CONFIG);

    const result = await service.uploadBusinessLogo(PNG_BUFFER, 'biz-1');

    expect(s3ClientCtorMock).toHaveBeenCalledTimes(1);
    expect(s3ClientCtorMock).toHaveBeenCalledWith({
      region: 'auto',
      endpoint: 'https://account123.r2.cloudflarestorage.com',
      credentials: {
        accessKeyId: 'r2-access-key',
        secretAccessKey: 'r2-secret-key',
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });

    expect(sendMock).toHaveBeenCalledTimes(1);
    const command = sendMock.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: 'fcommerce-media',
      Body: PNG_BUFFER,
      ContentType: 'image/png',
      CacheControl: 'public, max-age=31536000, immutable',
    });
    expect(result.key).toMatch(/^business-logos\/biz-1\/[0-9a-f-]+\.png$/);
    expect(result.url).toBe(`https://media.example.com/${result.key}`);
  });

  it('uploads product and variant images under separate prefixes with magic-byte MIME types', async () => {
    const service = new R2StorageService(VALID_CONFIG);

    const productImage = await service.uploadProductImage(JPEG_BUFFER, 'biz-2', false);
    const variantImage = await service.uploadProductImage(WEBP_BUFFER, 'biz-2', true);

    expect(s3ClientCtorMock).toHaveBeenCalledTimes(1);
    expect(productImage.publicId).toMatch(/^products\/biz-2\/[0-9a-f-]+\.jpg$/);
    expect(productImage.url).toBe(`https://media.example.com/${productImage.publicId}`);

    expect(variantImage.publicId).toMatch(/^products\/biz-2\/variants\/[0-9a-f-]+\.webp$/);
    expect(variantImage.url).toBe(`https://media.example.com/${variantImage.publicId}`);

    const firstCommand = sendMock.mock.calls[0][0] as PutObjectCommand;
    const secondCommand = sendMock.mock.calls[1][0] as PutObjectCommand;
    expect(firstCommand.input.ContentType).toBe('image/jpeg');
    expect(secondCommand.input.ContentType).toBe('image/webp');
  });

  it('deletes an uploaded object by key', async () => {
    const service = new R2StorageService(VALID_CONFIG);

    await service.deleteProductImage('products/biz-2/item.png');

    expect(sendMock).toHaveBeenCalledTimes(1);
    const command = sendMock.mock.calls[0][0];
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(command.input).toEqual({
      Bucket: 'fcommerce-media',
      Key: 'products/biz-2/item.png',
    });
  });

  it('rejects unsupported binary payloads before calling R2', async () => {
    const service = new R2StorageService(VALID_CONFIG);

    await expect(service.uploadProductImage(Buffer.from('not-an-image'), 'biz-1')).rejects.toThrow(
      'Unsupported image format',
    );
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('fails cleanly when R2 configuration is incomplete', async () => {
    const service = new R2StorageService({
      endpoint: VALID_CONFIG.endpoint,
    });

    await expect(service.uploadBusinessLogo(PNG_BUFFER, 'biz-1')).rejects.toThrow(
      'Cloudflare R2 storage is not configured',
    );
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('refuses to delete an object when the bucket is not configured', async () => {
    const service = new R2StorageService({
      endpoint: VALID_CONFIG.endpoint,
      accessKeyId: VALID_CONFIG.accessKeyId,
      secretAccessKey: VALID_CONFIG.secretAccessKey,
      publicBaseUrl: VALID_CONFIG.publicBaseUrl,
    });

    await expect(service.deleteProductImage('products/biz-2/item.png')).rejects.toThrow(
      'Cloudflare R2 storage is not configured',
    );
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('treats whitespace-only configuration values as missing', async () => {
    const service = new R2StorageService({ ...VALID_CONFIG, bucketName: '   ' });

    await expect(service.uploadProductImage(PNG_BUFFER, 'biz-1')).rejects.toThrow(
      'Cloudflare R2 storage is not configured',
    );
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('trims the public base URL so the stored key never picks up stray whitespace', async () => {
    const service = new R2StorageService({
      ...VALID_CONFIG,
      publicBaseUrl: '  https://media.example.com//  ',
    });

    const result = await service.uploadProductImage(PNG_BUFFER, 'biz-3');

    expect(result.url).toBe(`https://media.example.com/${result.publicId}`);
    expect(result.url).not.toMatch(/\/\/products/);
  });

  it('reuses a single S3 client across uploads and deletes', async () => {
    const service = new R2StorageService(VALID_CONFIG);

    await service.uploadProductImage(PNG_BUFFER, 'biz-1');
    await service.uploadProductImage(PNG_BUFFER, 'biz-1', true);
    await service.deleteProductImage('products/biz-1/item.png');

    expect(s3ClientCtorMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledTimes(3);
  });

  it('propagates storage failures from the upload call to the caller', async () => {
    const service = new R2StorageService(VALID_CONFIG);
    sendMock.mockRejectedValueOnce(new Error('AccessDenied'));

    await expect(service.uploadProductImage(PNG_BUFFER, 'biz-1')).rejects.toThrow('AccessDenied');
  });

  it('propagates storage failures from the delete call to the caller', async () => {
    const service = new R2StorageService(VALID_CONFIG);
    sendMock.mockRejectedValueOnce(new Error('NoSuchKey'));

    await expect(service.deleteProductImage('products/biz-1/missing.png')).rejects.toThrow(
      'NoSuchKey',
    );
  });
});
