import {
  type ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { UsersRepository } from '../../users/users.repository.js';
import {
  type AuthenticatedUser,
  ROLE_CAPABILITIES,
  ROLE_LABELS_AR,
  USER_ROLES,
  type UserDetailDto,
  type UserRole,
} from '../auth.types.js';
import type { SupabaseAuthGatewayInterface } from '../supabase-auth.gateway.js';
import { RolesGuard } from './roles.guard.js';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';

function makeDbUser(
  role: UserRole,
  overrides: Partial<UserDetailDto> = {},
): UserDetailDto {
  return {
    id: overrides.id ?? '22222222-2222-4222-8222-222222222222',
    authUserId: overrides.authUserId ?? 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    email: overrides.email ?? `${role}@restaurant.test`,
    phone: null,
    fullName: `مستخدم ${role}`,
    role,
    roleLabelAr: ROLE_LABELS_AR[role],
    accountStatus: overrides.accountStatus ?? 'active',
    failedLoginAttempts: overrides.failedLoginAttempts ?? 0,
    lockedUntil: overrides.lockedUntil ?? null,
    notificationsEnabled: true,
    preferredLanguage: 'ar',
    lastLoginAt: null,
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
    capabilities: ROLE_CAPABILITIES[role],
    customerProfile: null,
    employeeProfile: null,
  };
}

function makeHttpContext(requestObj: {
  headers?: Record<string, string | undefined>;
  user?: AuthenticatedUser;
}): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => requestObj,
    }),
  } as unknown as ExecutionContext;
}

describe('SupabaseAuthGuard & RolesGuard', () => {
  it('يرفض الطلب بدون ترويسة Bearer بـ 401 MISSING_BEARER_TOKEN', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const guard = new SupabaseAuthGuard(
      reflector,
      { verifyAccessToken: vi.fn() } as unknown as SupabaseAuthGatewayInterface,
      {} as unknown as UsersRepository,
    );

    await expect(
      guard.canActivate(makeHttpContext({ headers: {} })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('يتحقق من JWT خادمياً ويعتمد الدور من قاعدة البيانات حصراً وليس من العميل', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const authGateway = {
      verifyAccessToken: vi.fn().mockResolvedValue({
        authUserId: 'auth-cust-1',
        email: 'customer@restaurant.test',
      }),
    } as unknown as SupabaseAuthGatewayInterface;
    const usersRepo = {
      findByAuthUserId: vi.fn().mockResolvedValue(makeDbUser('customer')),
    } as unknown as UsersRepository;

    const guard = new SupabaseAuthGuard(reflector, authGateway, usersRepo);
    const req: {
      headers: Record<string, string>;
      user?: AuthenticatedUser;
    } = {
      headers: {
        authorization: 'Bearer valid-jwt-token',
        'x-spoofed-role': 'owner',
      },
    };

    const allowed = await guard.canActivate(makeHttpContext(req));
    expect(allowed).toBe(true);
    expect(req.user?.role).toBe('customer');
  });

  it('يمنع الوصول بحساب مقفول حتى لو كان توكن JWT صالحاً', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const authGateway = {
      verifyAccessToken: vi.fn().mockResolvedValue({
        authUserId: 'auth-locked-1',
        email: 'locked@restaurant.test',
      }),
    } as unknown as SupabaseAuthGatewayInterface;
    const usersRepo = {
      findByAuthUserId: vi.fn().mockResolvedValue(
        makeDbUser('customer', {
          accountStatus: 'locked',
          lockedUntil: new Date(Date.now() + 300_000).toISOString(),
        }),
      ),
    } as unknown as UsersRepository;

    const guard = new SupabaseAuthGuard(reflector, authGateway, usersRepo);
    await expect(
      guard.canActivate(
        makeHttpContext({ headers: { authorization: 'Bearer valid-jwt' } }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('RolesGuard يتحقق من الأدوار الستة جميعها ويمنع الأدوار غير المخولة بـ 403', () => {
    for (const role of USER_ROLES) {
      const reflectorAllowed = {
        getAllAndOverride: vi
          .fn()
          .mockImplementation((key: string) =>
            key === 'isPublicRoute' ? false : [role],
          ),
      } as unknown as Reflector;

      const guardAllowed = new RolesGuard(reflectorAllowed);
      const ctx = makeHttpContext({
        user: {
          id: 'u1',
          authUserId: 'a1',
          email: `${role}@restaurant.test`,
          fullName: role,
          role,
          accountStatus: 'active',
          accessToken: 'tok',
        },
      });
      expect(guardAllowed.canActivate(ctx)).toBe(true);

      const otherRole: UserRole = role === 'owner' ? 'customer' : 'owner';
      const reflectorDenied = {
        getAllAndOverride: vi
          .fn()
          .mockImplementation((key: string) =>
            key === 'isPublicRoute' ? false : [otherRole],
          ),
      } as unknown as Reflector;
      const guardDenied = new RolesGuard(reflectorDenied);
      expect(() => guardDenied.canActivate(ctx)).toThrowError(
        ForbiddenException,
      );
    }
  });
});
