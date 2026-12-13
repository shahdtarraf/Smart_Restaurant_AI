import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, ROLES_KEY } from '../auth.decorators.js';
import {
  type AuthenticatedUser,
  ROLE_LABELS_AR,
  type UserRole,
} from '../auth.types.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredRoles = this.reflector.getAllAndOverride<
      UserRole[] | undefined
    >(ROLES_KEY, [context.getHandler(), context.getClass()]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();

    if (!request.user) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'AUTHENTICATION_REQUIRED',
        message: 'يجب تسجيل الدخول للوصول إلى هذا المورد',
      });
    }

    if (!requiredRoles.includes(request.user.role)) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'INSUFFICIENT_ROLE',
        currentRole: request.user.role,
        currentRoleLabelAr: ROLE_LABELS_AR[request.user.role],
        requiredRoles,
        message: 'ليس لديك الصلاحية اللازمة للوصول إلى هذا الإجراء',
      });
    }

    return true;
  }
}
