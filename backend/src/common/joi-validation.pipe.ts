import {
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import type Joi from 'joi';

/**
 * أنبوب تحقق صارم يعتمد على مخططات Joi ويرفض الحقول غير المصرح بها
 * لمنع هجمات التعيين الجماعي (Mass Assignment) وتصعيد الصلاحيات عبر جسم الطلب.
 */
@Injectable()
export class JoiValidationPipe<T = unknown> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: Joi.ObjectSchema<T>) {}

  transform(value: unknown): T {
    const payload = value ?? {};
    const result = this.schema.validate(payload, {
      abortEarly: false,
      allowUnknown: false,
      stripUnknown: false,
      convert: true,
    });

    if (result.error) {
      const hasUnknownField = result.error.details.some(
        (detail) => detail.type === 'object.unknown',
      );
      const details = result.error.details.map((detail) => ({
        field: detail.path.join('.'),
        type: detail.type,
        message: detail.message,
      }));

      throw new BadRequestException({
        statusCode: 400,
        errorCode: hasUnknownField
          ? 'PRIVILEGED_OR_UNKNOWN_FIELD_REJECTED'
          : 'VALIDATION_ERROR',
        message: hasUnknownField
          ? 'يحتوي الطلب على حقول غير مسموح بتمريرها أو محمية أمنياً'
          : 'بيانات الطلب غير صالحة، يرجى التحقق من الحقول المدخلة',
        details,
      });
    }

    return result.value;
  }
}
