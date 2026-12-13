import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthenticatedUser, UserRole } from './auth.types.js';

export const IS_PUBLIC_KEY = 'isPublicRoute';
export const ROLES_KEY = 'requiredUserRoles';

/** يسمح بالوصول العام إلى المسار بدون توكن مصادقة. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** يقيد الوصول إلى المسار بالأدوار المحددة من قاعدة البيانات حصراً. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

/** يستخرج هوية المستخدم المتحقق منه من الطلب الحالي. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    if (!request.user) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'AUTHENTICATION_REQUIRED',
        message: 'يجب تسجيل الدخول للوصول إلى هذا المورد',
      });
    }
    return request.user;
  },
);
