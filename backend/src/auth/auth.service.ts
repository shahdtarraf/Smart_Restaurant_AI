import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration.js';
import {
  USERS_REPOSITORY,
  type UsersRepository,
} from '../users/users.repository.js';
import type {
  ForgotPasswordDto,
  LoginDto,
  RefreshTokenDto,
  RegisterCustomerDto,
  ResetPasswordDto,
} from './auth.schemas.js';
import {
  type AuthenticatedUser,
  type AuthResponseDto,
  LOCKOUT_DURATION_MINUTES,
  MAX_FAILED_LOGIN_ATTEMPTS,
  type UserDetailDto,
} from './auth.types.js';
import { assertAccountEligibleForAccess } from './guards/supabase-auth.guard.js';
import {
  AUTH_GATEWAY,
  type SupabaseAuthGatewayInterface,
} from './supabase-auth.gateway.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    @Inject(AUTH_GATEWAY)
    private readonly authGateway: SupabaseAuthGatewayInterface,
    @Inject(USERS_REPOSITORY)
    private readonly usersRepository: UsersRepository,
  ) {}

  async registerCustomer(dto: RegisterCustomerDto): Promise<AuthResponseDto> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.usersRepository.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'EMAIL_ALREADY_REGISTERED',
        message: 'البريد الإلكتروني مسجل مسبقاً في النظام',
      });
    }

    const authUser = await this.authGateway.createConfirmedAuthUser({
      email: normalizedEmail,
      password: dto.password,
      fullName: dto.fullName.trim(),
    });

    let createdUser: UserDetailDto;
    try {
      // الدور في التسجيل العام دائماً 'customer' حصراً ولا يمكن للمستخدم تمريره أو تعديله
      createdUser = await this.usersRepository.createCustomerWithProfile({
        authUserId: authUser.authUserId,
        email: normalizedEmail,
        fullName: dto.fullName.trim(),
        phone: dto.phone && dto.phone.trim() !== '' ? dto.phone.trim() : null,
        preferredLanguage: dto.preferredLanguage ?? 'ar',
        defaultSeatingZone: dto.defaultSeatingZone ?? 'indoor',
        dietaryPreferences: dto.dietaryPreferences ?? [],
        allergies: dto.allergies ?? [],
      });
    } catch (error) {
      await this.authGateway.deleteAuthUser(authUser.authUserId);
      throw error;
    }

    const signedIn = await this.authGateway.signInWithPassword({
      email: normalizedEmail,
      password: dto.password,
    });

    if (!signedIn) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'INITIAL_SESSION_FAILED',
        message: 'تم إنشاء الحساب بنجاح، يرجى تسجيل الدخول للمتابعة',
      });
    }

    const loggedInUser = await this.usersRepository.recordSuccessfulLogin(
      createdUser.id,
    );

    return {
      user: loggedInUser,
      session: signedIn.session,
    };
  }

  async login(dto: LoginDto): Promise<AuthResponseDto> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    let existingUser = await this.usersRepository.findByEmail(normalizedEmail);

    if (existingUser) {
      if (
        existingUser.accountStatus === 'locked' &&
        existingUser.lockedUntil &&
        Date.parse(existingUser.lockedUntil) <= Date.now()
      ) {
        existingUser = await this.usersRepository.clearTemporaryLockout(
          existingUser.id,
        );
      }
      assertAccountEligibleForAccess(existingUser);
    }

    const signedIn = await this.authGateway.signInWithPassword({
      email: normalizedEmail,
      password: dto.password,
    });

    if (!signedIn) {
      if (existingUser) {
        const updatedAfterFail =
          await this.usersRepository.recordFailedLoginAttempt(
            existingUser.id,
            MAX_FAILED_LOGIN_ATTEMPTS,
            LOCKOUT_DURATION_MINUTES,
          );
        if (updatedAfterFail.accountStatus === 'locked') {
          throw new ForbiddenException({
            statusCode: 403,
            errorCode: 'ACCOUNT_LOCKED',
            accountStatus: 'locked',
            lockedUntil: updatedAfterFail.lockedUntil,
            message: `تم قفل الحساب مؤقتاً لمدة ${LOCKOUT_DURATION_MINUTES} دقيقة بعد تجاوز الحد المسموح من المحاولات الفاشلة`,
          });
        }
      }

      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'INVALID_CREDENTIALS',
        message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة',
      });
    }

    const dbUser =
      existingUser ??
      (await this.usersRepository.findByAuthUserId(
        signedIn.authUser.authUserId,
      ));

    if (!dbUser) {
      await this.authGateway.signOutAccessToken(signedIn.session.accessToken);
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'USER_PROFILE_NOT_FOUND',
        message: 'لا يوجد ملف مستخدم مفعّل مرتبط بهذا الحساب',
      });
    }

    try {
      assertAccountEligibleForAccess(dbUser);
    } catch (error) {
      await this.authGateway.signOutAccessToken(signedIn.session.accessToken);
      throw error;
    }

    const updatedUser = await this.usersRepository.recordSuccessfulLogin(
      dbUser.id,
    );

    return {
      user: updatedUser,
      session: signedIn.session,
    };
  }

  async refreshSession(dto: RefreshTokenDto): Promise<AuthResponseDto> {
    const refreshed = await this.authGateway.refreshSession(dto.refreshToken);
    if (!refreshed) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'INVALID_REFRESH_TOKEN',
        message: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً',
      });
    }

    let dbUser =
      (await this.usersRepository.findByAuthUserId(
        refreshed.authUser.authUserId,
      )) ??
      (refreshed.authUser.email
        ? await this.usersRepository.findByEmail(refreshed.authUser.email)
        : null);

    if (!dbUser) {
      await this.authGateway.signOutAccessToken(refreshed.session.accessToken);
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'USER_PROFILE_NOT_FOUND',
        message: 'لا يوجد سجل مستخدم مرتبط بهذه الجلسة',
      });
    }

    if (
      dbUser.accountStatus === 'locked' &&
      dbUser.lockedUntil &&
      Date.parse(dbUser.lockedUntil) <= Date.now()
    ) {
      dbUser = await this.usersRepository.clearTemporaryLockout(dbUser.id);
    }

    try {
      assertAccountEligibleForAccess(dbUser);
    } catch (error) {
      await this.authGateway.signOutAccessToken(refreshed.session.accessToken);
      throw error;
    }

    return {
      user: dbUser,
      session: refreshed.session,
    };
  }

  async logout(
    currentUser: AuthenticatedUser,
  ): Promise<{ message: string }> {
    await this.authGateway.signOutAccessToken(currentUser.accessToken);
    return { message: 'تم تسجيل الخروج وإنهاء الجلسة بنجاح' };
  }

  async forgotPassword(
    dto: ForgotPasswordDto,
  ): Promise<{ message: string }> {
    const corsOrigin = this.config.get('corsOrigin', { infer: true });
    const redirectTo = `${corsOrigin.replace(/\/$/, '')}/reset-password`;
    await this.authGateway.sendPasswordResetEmail({
      email: dto.email.trim().toLowerCase(),
      redirectTo,
    });
    return {
      message:
        'إذا كان البريد الإلكتروني مسجلاً في النظام، فقد تم إرسال رابط استعادة كلمة المرور إليه',
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const verified = await this.authGateway.verifyAccessToken(dto.accessToken);
    if (!verified) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'INVALID_RECOVERY_TOKEN',
        message: 'رابط استعادة كلمة المرور غير صالح أو منتهي الصلاحية',
      });
    }

    const dbUser =
      (await this.usersRepository.findByAuthUserId(verified.authUserId)) ??
      (await this.usersRepository.findByEmail(verified.email));

    if (!dbUser) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'USER_PROFILE_NOT_FOUND',
        message: 'لا يوجد سجل مستخدم مرتبط بهذا الحساب',
      });
    }

    if (dbUser.accountStatus === 'suspended') {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'ACCOUNT_SUSPENDED',
        message: 'لا يمكن استعادة كلمة المرور لحساب موقوف إدارياً',
      });
    }
    if (dbUser.accountStatus === 'inactive') {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'ACCOUNT_INACTIVE',
        message: 'لا يمكن استعادة كلمة المرور لحساب غير نشط',
      });
    }

    await this.authGateway.updateUserPassword(
      verified.authUserId,
      dto.newPassword,
    );
    await this.authGateway.signOutAccessToken(dto.accessToken);

    if (dbUser.accountStatus === 'locked' || dbUser.failedLoginAttempts > 0) {
      await this.usersRepository.clearTemporaryLockout(dbUser.id);
    }

    return {
      message:
        'تم إعادة تعيين كلمة المرور بنجاح، يمكنك الآن تسجيل الدخول بكلمة المرور الجديدة',
    };
  }

  async getMe(currentUser: AuthenticatedUser): Promise<UserDetailDto> {
    const dbUser = await this.usersRepository.findById(currentUser.id);
    if (!dbUser) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'USER_NOT_FOUND',
        message: 'لم يتم العثور على بيانات المستخدم',
      });
    }
    return dbUser;
  }
}
