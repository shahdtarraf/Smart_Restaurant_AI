import {
  BadRequestException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.module.js';
import {
  buildSafeMenuImagePath,
  MAX_MENU_IMAGE_BYTES,
  SupabaseMenuStorageGateway,
  validateAndDetectImageFormat,
} from './menu-storage.gateway.js';

const VALID_PNG_BUFFER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

const VALID_JPEG_BUFFER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

const VALID_WEBP_BUFFER = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'ascii'),
]);

describe('MenuStorageGateway & Image Upload Security Validation', () => {
  it('يقبل التواقيع الثنائية الصحيحة لصور PNG و JPEG و WebP فقط', () => {
    expect(
      validateAndDetectImageFormat({
        buffer: VALID_PNG_BUFFER,
        mimetype: 'image/png',
        size: VALID_PNG_BUFFER.length,
      }),
    ).toBe('image/png');

    expect(
      validateAndDetectImageFormat({
        buffer: VALID_JPEG_BUFFER,
        mimetype: 'image/jpeg',
        size: VALID_JPEG_BUFFER.length,
      }),
    ).toBe('image/jpeg');

    expect(
      validateAndDetectImageFormat({
        buffer: VALID_WEBP_BUFFER,
        mimetype: 'image/webp',
        size: VALID_WEBP_BUFFER.length,
      }),
    ).toBe('image/webp');
  });

  it('يرفض الصيغ غير المسموحة (مثل SVG/HTML) والمحتوى المزيف وتجاوز الحجم الأقصى 2MB', () => {
    // صيغة SVG غير مسموحة
    expect(() =>
      validateAndDetectImageFormat({
        buffer: Buffer.from('<svg onload="alert(1)"></svg>', 'utf8'),
        mimetype: 'image/svg+xml',
        size: 30,
      }),
    ).toThrowError(BadRequestException);

    // محتوى نصي متنكر بنوع MIME صورة PNG
    expect(() =>
      validateAndDetectImageFormat({
        buffer: Buffer.from('<!DOCTYPE html><script>evil()</script>', 'utf8'),
        mimetype: 'image/png',
        size: 40,
      }),
    ).toThrowError(BadRequestException);

    // تجاوز حد 2 ميغابايت
    expect(() =>
      validateAndDetectImageFormat({
        buffer: VALID_PNG_BUFFER,
        mimetype: 'image/png',
        size: MAX_MENU_IMAGE_BYTES + 1,
      }),
    ).toThrowError(PayloadTooLargeException);
  });

  it('يولد أسماء مسارات آمنة ومعزولة ويمنع أي محاولة Path Traversal', () => {
    const path = buildSafeMenuImagePath(
      '11111111-2222-4333-8444-555555555555/../../etc/passwd',
      'image/png',
    );
    expect(path).not.toContain('..');
    expect(path).not.toContain('etc');
    expect(path).toMatch(
      /^menu-items\/11111111-2222-4333-8444-555555555555\/\d+-[a-f0-9]+\.png$/,
    );
  });

  it('يعيد خطأ 503 واضحاً وموثقاً إذا كانت حاوية التخزين غير منشأة في Supabase', async () => {
    const uploadMock = vi.fn().mockResolvedValue({
      data: null,
      error: { message: 'Bucket not found' },
    });
    const fakeDb = {
      supabase: {
        storage: {
          from: () => ({
            upload: uploadMock,
          }),
        },
      },
    } as unknown as DatabaseService;

    const gateway = new SupabaseMenuStorageGateway(fakeDb);
    await expect(
      gateway.uploadMenuItemImage('11111111-2222-4333-8444-555555555555', {
        buffer: VALID_PNG_BUFFER,
        mimetype: 'image/png',
        size: VALID_PNG_BUFFER.length,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
