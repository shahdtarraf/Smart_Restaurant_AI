import { randomUUID } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.module.js';

export const MENU_STORAGE_GATEWAY = Symbol('MENU_STORAGE_GATEWAY');

export const MAX_MENU_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MiB
export const DEFAULT_MENU_STORAGE_BUCKET = 'menu-assets';

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export interface UploadedImageInput {
  buffer: Buffer;
  mimetype: string;
  size: number;
  originalname?: string;
}

export interface StoredMenuImageResult {
  bucket: string;
  objectPath: string;
  publicUrl: string;
  mimeType: AllowedImageMimeType;
  sizeBytes: number;
}

export interface MenuStorageGatewayInterface {
  uploadMenuItemImage(
    menuItemId: string,
    file: UploadedImageInput,
  ): Promise<StoredMenuImageResult>;
  deleteManagedImageByUrl(imageUrl: string | null): Promise<void>;
}

const MIME_TO_EXTENSION: Record<AllowedImageMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * يتحقق من التوقيع الثنائي الفعلي للملف (Magic Bytes) ونوع MIME وحجم الملف
 * لمنع رفع ملفات تنفيذية أو SVG ضارة متنكرة بامتداد صورة.
 */
export function validateAndDetectImageFormat(
  file: UploadedImageInput | undefined | null,
): AllowedImageMimeType {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'IMAGE_FILE_REQUIRED',
      message: 'يرجى إرفاق ملف صورة صالح غير فارغ',
    });
  }

  const actualSize = Math.max(file.buffer.length, file.size ?? 0);
  if (actualSize > MAX_MENU_IMAGE_BYTES) {
    throw new PayloadTooLargeException({
      statusCode: 413,
      errorCode: 'IMAGE_FILE_TOO_LARGE',
      maxBytes: MAX_MENU_IMAGE_BYTES,
      message: 'يتجاوز حجم الصورة الحد الأقصى المسموح به (2 ميغابايت)',
    });
  }

  const normalizedMime = file.mimetype?.trim().toLowerCase() ?? '';
  if (
    !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalizedMime)
  ) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'UNSUPPORTED_IMAGE_TYPE',
      allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
      message: 'صيغة الصورة غير مدعومة؛ الصيغ المسموحة هي JPEG و PNG و WebP فقط',
    });
  }

  const buf = file.buffer;
  const isJpeg =
    buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  const isWebp =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';

  const detectedMime: AllowedImageMimeType | null = isJpeg
    ? 'image/jpeg'
    : isPng
      ? 'image/png'
      : isWebp
        ? 'image/webp'
        : null;

  if (!detectedMime || detectedMime !== normalizedMime) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'INVALID_IMAGE_SIGNATURE',
      message:
        'محتوى الملف الثنائي لا يطابق توقيع صورة صالحة من النوع المعلن (JPEG/PNG/WebP)',
    });
  }

  return detectedMime;
}

/**
 * يولد مسار تخزين آمن ومعزول خالٍ تماماً من اسم الملف القادم من المستخدم لمنع Path Traversal.
 */
export function buildSafeMenuImagePath(
  menuItemId: string,
  mimeType: AllowedImageMimeType,
): string {
  const uuidMatch =
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(
      menuItemId,
    );
  const safeItemId = uuidMatch
    ? uuidMatch[0].toLowerCase()
    : menuItemId.replace(/[^a-fA-F0-9-]/g, '').slice(0, 36) || 'unknown';
  const ext = MIME_TO_EXTENSION[mimeType];
  const uniqueToken = randomUUID().replace(/-/g, '').slice(0, 12);
  return `menu-items/${safeItemId}/${Date.now()}-${uniqueToken}.${ext}`;
}

@Injectable()
export class SupabaseMenuStorageGateway implements MenuStorageGatewayInterface {
  private readonly bucketName: string;

  constructor(private readonly database: DatabaseService) {
    const envBucket = process.env.SUPABASE_MENU_IMAGES_BUCKET?.trim();
    this.bucketName =
      envBucket && envBucket.length > 0
        ? envBucket
        : DEFAULT_MENU_STORAGE_BUCKET;
  }

  async uploadMenuItemImage(
    menuItemId: string,
    file: UploadedImageInput,
  ): Promise<StoredMenuImageResult> {
    const verifiedMime = validateAndDetectImageFormat(file);

    if (!this.database.supabase) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        errorCode: 'SUPABASE_STORAGE_NOT_CONFIGURED',
        message: 'خدمة التخزين السحابي غير مهيأة في الخادم الخلفي',
      });
    }

    const objectPath = buildSafeMenuImagePath(menuItemId, verifiedMime);
    const { error } = await this.database.supabase.storage
      .from(this.bucketName)
      .upload(objectPath, file.buffer, {
        contentType: verifiedMime,
        cacheControl: '3600',
        upsert: false,
      });

    if (error) {
      const lower = error.message.toLowerCase();
      if (lower.includes('bucket') && lower.includes('not found')) {
        throw new ServiceUnavailableException({
          statusCode: 503,
          errorCode: 'STORAGE_BUCKET_NOT_PROVISIONED',
          bucket: this.bucketName,
          message: `حاوية التخزين السحابية (${this.bucketName}) غير منشأة بعد في مشروع Supabase؛ راجع دليل الإعداد أو استخدم رابط صورة HTTPS معتمداً مؤقتاً`,
        });
      }
      throw new BadGatewayException({
        statusCode: 502,
        errorCode: 'STORAGE_UPLOAD_FAILED',
        message: 'تعذر رفع صورة الصنف إلى خدمة التخزين السحابي',
      });
    }

    const { data } = this.database.supabase.storage
      .from(this.bucketName)
      .getPublicUrl(objectPath);

    return {
      bucket: this.bucketName,
      objectPath,
      publicUrl: data.publicUrl,
      mimeType: verifiedMime,
      sizeBytes: file.buffer.length,
    };
  }

  async deleteManagedImageByUrl(imageUrl: string | null): Promise<void> {
    if (!imageUrl || !this.database.supabase) return;
    const marker = `/storage/v1/object/public/${this.bucketName}/`;
    const idx = imageUrl.indexOf(marker);
    if (idx === -1) return;

    const objectPath = decodeURIComponent(imageUrl.slice(idx + marker.length));
    if (!objectPath || objectPath.includes('..')) return;

    await this.database.supabase.storage
      .from(this.bucketName)
      .remove([objectPath])
      .catch(() => undefined);
  }
}
