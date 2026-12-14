import { describe, it, expect } from 'vitest';
import { detectImageType, imageExtensionForMimeType, isAllowedMediaUrl } from './image-type.js';

describe('image-type helpers', () => {
  it('maps supported image MIME types to file extensions', () => {
    expect(imageExtensionForMimeType('image/jpeg')).toBe('jpg');
    expect(imageExtensionForMimeType('image/png')).toBe('png');
    expect(imageExtensionForMimeType('image/gif')).toBe('gif');
    expect(imageExtensionForMimeType('image/webp')).toBe('webp');
  });

  it('detects supported image magic bytes', () => {
    expect(detectImageType(Buffer.from([0xff, 0xd8, 0xff]))).toBe('image/jpeg');
    expect(detectImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      'image/png',
    );
    expect(detectImageType(Buffer.from('GIF89a'))).toBe('image/gif');
    expect(detectImageType(Buffer.from('RIFF1234WEBP'))).toBe('image/webp');
    expect(detectImageType(Buffer.from('plain text'))).toBeNull();
  });

  it('allows only HTTPS URLs under the configured public media base URL', () => {
    const base = 'https://media.example.com';
    expect(isAllowedMediaUrl('https://media.example.com/products/biz-1/item.png', base)).toBe(true);
    expect(
      isAllowedMediaUrl(
        'https://media.example.com/assets/products/biz-1/item.png',
        'https://media.example.com/assets/',
      ),
    ).toBe(true);
    expect(
      isAllowedMediaUrl(
        'https://media.example.com/other/item.png',
        'https://media.example.com/assets',
      ),
    ).toBe(false);
    expect(isAllowedMediaUrl('https://evil.example/products/biz-1/item.png', base)).toBe(false);
    expect(isAllowedMediaUrl('http://media.example.com/products/biz-1/item.png', base)).toBe(false);
    expect(isAllowedMediaUrl('https://user:pass@media.example.com/products/item.png', base)).toBe(
      false,
    );
    expect(isAllowedMediaUrl('https://media.example.com/', base)).toBe(false);
    expect(isAllowedMediaUrl('not-a-url', base)).toBe(false);
  });

  it('allows local loopback HTTP URLs only when the configured base URL is the same loopback HTTP origin', () => {
    const localBase = 'http://localhost:9000/media';
    expect(
      isAllowedMediaUrl('http://localhost:9000/media/products/biz-1/item.png', localBase),
    ).toBe(true);
    expect(isAllowedMediaUrl('http://localhost:9000/other/item.png', localBase)).toBe(false);
    expect(
      isAllowedMediaUrl('https://localhost:9000/media/products/biz-1/item.png', localBase),
    ).toBe(false);
    expect(
      isAllowedMediaUrl(
        'http://127.0.0.1:9000/media/products/biz-1/item.png',
        'http://127.0.0.1:9000/media',
      ),
    ).toBe(true);
    // A production HTTPS base never allows localhost HTTP, and non-local HTTP is always rejected.
    expect(
      isAllowedMediaUrl(
        'http://localhost:9000/media/products/biz-1/item.png',
        'https://media.example.com',
      ),
    ).toBe(false);
    expect(
      isAllowedMediaUrl(
        'http://media.example.com/products/biz-1/item.png',
        'http://media.example.com',
      ),
    ).toBe(false);
  });
});
