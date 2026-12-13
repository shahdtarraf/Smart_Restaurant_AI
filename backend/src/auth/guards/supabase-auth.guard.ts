import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  USERS_REPOSITORY,
  type UsersRepository,
} from '../../users/users.repository.js';
import { IS_PUBLIC_KEY } from '../auth.decorators.js';
import type { AuthenticatedUser, UserDetailDto } from '../auth.types.js';
import {
  AUTH_GATEWAY,
  type SupabaseAuthGatewayInterface,
} from '../supabase-auth.gateway.js';

export function assertAccountEligibleForAccess(user: UserDetailDto): void {
  const now = Date.now();
  const lockedUntilMs = user.lockedUntil ? Date.parse(user.lockedUntil) : null;
  const hasActiveTimeLock =
    lockedUntilMs !== null && !Number.isNaN(lockedUntilMs) && lockedUntilMs > now;

  if (hasActiveTimeLock || (user.accountStatus === 'locked' && lockedUntilMs === null)) {
    throw new ForbiddenException({
      statusCode: 403,
      errorCode: 'ACCOUNT_LOCKED',
      accountStatus: 'locked',
      lockedUntil: user.lockedUntil,
      message: user.lockedUntil
        ? `الحساب مقفول مؤقتاً لدواعي الأمان حتى ${user.lockedUntil}`
        : 'الحساب مقفول حالياً، يرجى مراجعة إدارة المطعم',
    });
  }

  if (user.accountStatus === 'suspended') {
    throw new ForbiddenException({
      statusCode: 403,
      errorCode: 'ACCOUNT_SUSPENDED',
      accountStatus: 'suspended',
      message: 'تم إيقاف هذا الحساب إدارياً ولا يمكنه الوصول إلى النظام',
    });
  }

  if (user.accountStatus === 'inactive') {
    throw new ForbiddenException({
      statusCode: 403,
      errorCode: 'ACCOUNT_INACTIVE',
      accountStatus: 'inactive',
      message: 'هذا الحساب غير نشط حالياً، يرجى التواصل مع الإدارة لتفعيله',
    });
  }
}

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH_GATEWAY)
    private readonly authGateway: SupabaseAuthGatewayInterface,
    @Inject(USERS_REPOSITORY)
    private readonly usersRepository: UsersRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{
      headers?: Record<string, string | string[] | undefined>;
      user?: AuthenticatedUser;
    }>();

    const rawAuth = request.headers?.authorization;
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;

    if (!authHeader || !/^Bearer\s+\S+/i.test(authHeader)) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'MISSING_BEARER_TOKEN',
        message: 'رمز المصادقة مفقود أو بصيغة غير صالحة',
      });
    }

    const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    const verifiedToken = await this.authGateway.verifyAccessToken(accessToken);
    if (!verifiedToken) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'INVALID_OR_EXPIRED_TOKEN',
        message: 'انتهت صلاحية الجلسة أو أن رمز المصادقة غير صالح',
      });
    }

    let dbUser =
      (await this.usersRepository.findByAuthUserId(verifiedToken.authUserId)) ??
      (await this.usersRepository.findByEmail(verifiedToken.email));

    if (!dbUser) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'USER_PROFILE_NOT_FOUND',
        message: 'لا يوجد سجل مستخدم مرتبط بهذا الحساب في النظام',
      });
    }

    // فك القفل المؤقت تلقائياً إذا انتهت مدة القفل الزمني المحددة
    if (
      dbUser.accountStatus === 'locked' &&
      dbUser.lockedUntil &&
      Date.parse(dbUser.lockedUntil) <= Date.now()
    ) {
      dbUser = await this.usersRepository.clearTemporaryLockout(dbUser.id);
    }

    assertAccountEligibleForAccess(dbUser);

    // نعتمد الدور والحالة من قاعدة البيانات حصراً ولا نثق بأي بيانات مرسلة من الواجهة أو الميتاداتا
    request.user = {
      id: dbUser.id,
      authUserId: dbUser.authUserId,
      email: dbUser.email,
      fullName: dbUser.fullName,
      role: dbUser.role,
      accountStatus: dbUser.accountStatus,
      accessToken,
    };

    return true;
  }
}
