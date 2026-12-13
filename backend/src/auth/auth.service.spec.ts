import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/configuration.js';
import type { UsersRepository } from '../users/users.repository.js';
import { AuthService } from './auth.service.js';
import {
  LOCKOUT_DURATION_MINUTES,
  MAX_FAILED_LOGIN_ATTEMPTS,
  ROLE_CAPABILITIES,
  ROLE_LABELS_AR,
  type UserDetailDto,
  type UserRole,
} from './auth.types.js';
import type { SupabaseAuthGatewayInterface } from './supabase-auth.gateway.js';

function buildUser(overrides: Partial<UserDetailDto> = {}): UserDetailDto {
  const role: UserRole = overrides.role ?? 'customer';
  return {
    id: overrides.id ?? '11111111-1111-4111-8111-111111111111',
    authUserId: overrides.authUserId ?? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    email: overrides.email ?? 'customer@restaurant.test',
    phone: overrides.phone ?? '+963900000001',
    fullName: overrides.fullName ?? 'زبون تجريبي',
    role,
    roleLabelAr: ROLE_LABELS_AR[role],
    accountStatus: overrides.accountStatus ?? 'active',
    failedLoginAttempts: overrides.failedLoginAttempts ?? 0,
    lockedUntil: overrides.lockedUntil ?? null,
    notificationsEnabled: overrides.notificationsEnabled ?? true,
    preferredLanguage: overrides.preferredLanguage ?? 'ar',
    lastLoginAt: overrides.lastLoginAt ?? null,
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
    capabilities: ROLE_CAPABILITIES[role],
    customerProfile:
      overrides.customerProfile !== undefined
        ? overrides.customerProfile
        : role === 'customer'
          ? {
              joinedAt: '2026-12-13T00:00:00.000Z',
              favoriteCategoryId: null,
              dietaryPreferences: [],
              allergies: [],
              defaultSeatingZone: 'indoor',
              loyaltyPoints: 0,
              totalOrdersCount: 0,
              totalSpent: 0,
              notes: null,
            }
          : null,
    employeeProfile: overrides.employeeProfile ?? null,
  };
}

describe('AuthService', () => {
  let config: ConfigService<AppConfig, true>;
  let authGateway: {
    [K in keyof SupabaseAuthGatewayInterface]: ReturnType<typeof vi.fn>;
  };
  let usersRepo: {
    [K in keyof UsersRepository]: ReturnType<typeof vi.fn>;
  };
  let service: AuthService;

  beforeEach(() => {
    config = {
      get: vi.fn().mockReturnValue('http://localhost:5173'),
    } as unknown as ConfigService<AppConfig, true>;

    authGateway = {
      verifyAccessToken: vi.fn(),
      createConfirmedAuthUser: vi.fn(),
      inviteAuthUser: vi.fn(),
      signInWithPassword: vi.fn(),
      refreshSession: vi.fn(),
      sendPasswordResetEmail: vi.fn(),
      updateUserPassword: vi.fn(),
      signOutAccessToken: vi.fn(),
      deleteAuthUser: vi.fn(),
    };

    usersRepo = {
      findById: vi.fn(),
      findByAuthUserId: vi.fn(),
      findByEmail: vi.fn(),
      listUsers: vi.fn(),
      createCustomerWithProfile: vi.fn(),
      createStaffWithEmployeeProfile: vi.fn(),
      recordFailedLoginAttempt: vi.fn(),
      recordSuccessfulLogin: vi.fn(),
      clearTemporaryLockout: vi.fn(),
      updateSelfProfile: vi.fn(),
      adminUpdateUser: vi.fn(),
      updateUserRole: vi.fn(),
      updateAccountStatus: vi.fn(),
    };

    service = new AuthService(
      config,
      authGateway as unknown as SupabaseAuthGatewayInterface,
      usersRepo as unknown as UsersRepository,
    );
  });

  it('يسجل الزبون الجديد بدور customer حصراً ويعيد الجلسة المبدئية', async () => {
    const created = buildUser({ email: 'new@restaurant.test' });
    usersRepo.findByEmail.mockResolvedValue(null);
    authGateway.createConfirmedAuthUser.mockResolvedValue({
      authUserId: created.authUserId,
      email: created.email,
    });
    usersRepo.createCustomerWithProfile.mockResolvedValue(created);
    authGateway.signInWithPassword.mockResolvedValue({
      authUser: { authUserId: created.authUserId, email: created.email },
      session: {
        accessToken: 'jwt-access-1',
        refreshToken: 'jwt-refresh-1',
        expiresIn: 3600,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        tokenType: 'bearer',
      },
    });
    usersRepo.recordSuccessfulLogin.mockResolvedValue({
      ...created,
      lastLoginAt: new Date().toISOString(),
    });

    const result = await service.registerCustomer({
      email: '  NEW@Restaurant.test ',
      password: 'Password123',
      fullName: 'سارة الدمشقي',
      phone: '+963911111111',
      defaultSeatingZone: 'outdoor',
      dietaryPreferences: ['مشاوي'],
      allergies: ['فول سوداني'],
    });

    expect(result.user.role).toBe('customer');
    expect(result.session.accessToken).toBe('jwt-access-1');
    expect(usersRepo.createCustomerWithProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'new@restaurant.test',
        defaultSeatingZone: 'outdoor',
      }),
    );
  });

  it('يتراجع عن إنشاء حساب Supabase Auth إذا فشل حفظ سجل قاعدة البيانات', async () => {
    usersRepo.findByEmail.mockResolvedValue(null);
    authGateway.createConfirmedAuthUser.mockResolvedValue({
      authUserId: 'auth-rollback-1',
      email: 'fail@restaurant.test',
    });
    usersRepo.createCustomerWithProfile.mockRejectedValue(
      new ConflictException('DB conflict'),
    );

    await expect(
      service.registerCustomer({
        email: 'fail@restaurant.test',
        password: 'Password123',
        fullName: 'مستخدم فاشل',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(authGateway.deleteAuthUser).toHaveBeenCalledWith('auth-rollback-1');
  });

  it('يرفض بيانات الدخول الخاطئة ويقفل الحساب مؤقتاً عند المحاولة الخامسة', async () => {
    const existing = buildUser({ failedLoginAttempts: 4 });
    usersRepo.findByEmail.mockResolvedValue(existing);
    authGateway.signInWithPassword.mockResolvedValue(null);

    const lockedUntil = new Date(
      Date.now() + LOCKOUT_DURATION_MINUTES * 60_000,
    ).toISOString();
    usersRepo.recordFailedLoginAttempt.mockResolvedValue(
      buildUser({
        failedLoginAttempts: MAX_FAILED_LOGIN_ATTEMPTS,
        accountStatus: 'locked',
        lockedUntil,
      }),
    );

    await expect(
      service.login({
        email: existing.email,
        password: 'WrongPassword1',
      }),
    ).rejects.toThrowError(ForbiddenException);

    expect(usersRepo.recordFailedLoginAttempt).toHaveBeenCalledWith(
      existing.id,
      MAX_FAILED_LOGIN_ATTEMPTS,
      LOCKOUT_DURATION_MINUTES,
    );
  });

  it('يفك القفل المؤقت تلقائياً عند انتهاء مدة القفل الزمني ويسمح بالدخول', async () => {
    const expiredLock = new Date(Date.now() - 60_000).toISOString();
    const lockedUser = buildUser({
      accountStatus: 'locked',
      failedLoginAttempts: 5,
      lockedUntil: expiredLock,
    });
    const unlockedUser = buildUser({
      accountStatus: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
    });

    usersRepo.findByEmail.mockResolvedValue(lockedUser);
    usersRepo.clearTemporaryLockout.mockResolvedValue(unlockedUser);
    authGateway.signInWithPassword.mockResolvedValue({
      authUser: {
        authUserId: unlockedUser.authUserId!,
        email: unlockedUser.email,
      },
      session: {
        accessToken: 'jwt-after-unlock',
        refreshToken: 'refresh-after-unlock',
        expiresIn: 3600,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        tokenType: 'bearer',
      },
    });
    usersRepo.recordSuccessfulLogin.mockResolvedValue(unlockedUser);

    const res = await service.login({
      email: unlockedUser.email,
      password: 'ValidPassword1',
    });

    expect(usersRepo.clearTemporaryLockout).toHaveBeenCalledWith(lockedUser.id);
    expect(res.session.accessToken).toBe('jwt-after-unlock');
  });

  it('يرفض تحديث الجلسة (refreshSession) إذا تم إيقاف الحساب إدارياً ويسحب التوكن الجديد', async () => {
    const suspended = buildUser({ accountStatus: 'suspended' });
    authGateway.refreshSession.mockResolvedValue({
      authUser: { authUserId: suspended.authUserId!, email: suspended.email },
      session: {
        accessToken: 'new-token-to-revoke',
        refreshToken: 'new-refresh',
        expiresIn: 3600,
        expiresAt: null,
        tokenType: 'bearer',
      },
    });
    usersRepo.findByAuthUserId.mockResolvedValue(suspended);

    await expect(
      service.refreshSession({ refreshToken: 'valid-old-refresh-token' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(authGateway.signOutAccessToken).toHaveBeenCalledWith(
      'new-token-to-revoke',
    );
  });

  it('يعيد تعيين كلمة المرور برمز استعادة صالح ويفك القفل المؤقت', async () => {
    const lockedUser = buildUser({
      accountStatus: 'locked',
      failedLoginAttempts: 5,
      lockedUntil: new Date(Date.now() + 600_000).toISOString(),
    });

    authGateway.verifyAccessToken.mockResolvedValue({
      authUserId: lockedUser.authUserId!,
      email: lockedUser.email,
    });
    usersRepo.findByAuthUserId.mockResolvedValue(lockedUser);
    authGateway.updateUserPassword.mockResolvedValue(undefined);
    authGateway.signOutAccessToken.mockResolvedValue(undefined);
    usersRepo.clearTemporaryLockout.mockResolvedValue(
      buildUser({ accountStatus: 'active', failedLoginAttempts: 0 }),
    );

    const res = await service.resetPassword({
      accessToken: 'valid-recovery-access-token',
      newPassword: 'NewStrongPassword99',
    });

    expect(res.message).toContain('تم إعادة تعيين كلمة المرور بنجاح');
    expect(authGateway.updateUserPassword).toHaveBeenCalledWith(
      lockedUser.authUserId,
      'NewStrongPassword99',
    );
    expect(usersRepo.clearTemporaryLockout).toHaveBeenCalledWith(lockedUser.id);
  });

  it('يرفض رمز الاستعادة المنتهي أو المزور بـ 401 Unauthorized', async () => {
    authGateway.verifyAccessToken.mockResolvedValue(null);

    await expect(
      service.resetPassword({
        accessToken: 'expired-or-forged-token',
        newPassword: 'NewStrongPassword99',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
