import { ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AuthenticatedUser,
  ROLE_CAPABILITIES,
  ROLE_LABELS_AR,
  type UserDetailDto,
  type UserRole,
} from '../auth/auth.types.js';
import type { SupabaseAuthGatewayInterface } from '../auth/supabase-auth.gateway.js';
import type { AppConfig } from '../config/configuration.js';
import type { UsersRepository } from './users.repository.js';
import { UsersService } from './users.service.js';

function makeActor(role: UserRole, id = 'actor-uuid-1'): AuthenticatedUser {
  return {
    id,
    authUserId: `auth-${id}`,
    email: `${role}@restaurant.test`,
    fullName: `مستخدم ${role}`,
    role,
    accountStatus: 'active',
    accessToken: 'tok',
  };
}

function makeUserDetail(
  role: UserRole,
  id = 'target-uuid-1',
): UserDetailDto {
  return {
    id,
    authUserId: `auth-${id}`,
    email: `${role}-${id}@restaurant.test`,
    phone: null,
    fullName: `هدف ${role}`,
    role,
    roleLabelAr: ROLE_LABELS_AR[role],
    accountStatus: 'active',
    failedLoginAttempts: 0,
    lockedUntil: null,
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

describe('UsersService (Anti-Escalation & Cross-User Isolation)', () => {
  let service: UsersService;
  let usersRepo: { [K in keyof UsersRepository]: ReturnType<typeof vi.fn> };
  let authGateway: {
    [K in keyof SupabaseAuthGatewayInterface]: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    const config = {
      get: vi.fn().mockReturnValue('http://localhost:5173'),
    } as unknown as ConfigService<AppConfig, true>;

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

    service = new UsersService(
      config,
      usersRepo as unknown as UsersRepository,
      authGateway as unknown as SupabaseAuthGatewayInterface,
    );
  });

  it('يمنع المدير من إنشاء حساب بدور manager أو owner (منع تصعيد الصلاحيات)', async () => {
    const manager = makeActor('manager');

    await expect(
      service.createStaff(manager, {
        email: 'escalate@restaurant.test',
        fullName: 'محاولة تصعيد',
        role: 'owner',
        password: 'Password123',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      service.createStaff(manager, {
        email: 'escalate2@restaurant.test',
        fullName: 'محاولة تصعيد مدير',
        role: 'manager',
        password: 'Password123',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('يسمح للمالك بإنشاء مدير جديد وتعيين الأدوار، ويمنعه من تخفيض دوره الشخصي', async () => {
    const owner = makeActor('owner', 'owner-1');
    usersRepo.findByEmail.mockResolvedValue(null);
    authGateway.createConfirmedAuthUser.mockResolvedValue({
      authUserId: 'auth-mgr-1',
      email: 'mgr@restaurant.test',
    });
    usersRepo.createStaffWithEmployeeProfile.mockResolvedValue(
      makeUserDetail('manager', 'mgr-1'),
    );

    const created = await service.createStaff(owner, {
      email: 'mgr@restaurant.test',
      fullName: 'مدير الصالة',
      role: 'manager',
      password: 'Password123',
    });
    expect(created.role).toBe('manager');

    await expect(
      service.updateUserRole(owner, 'owner-1', { role: 'customer' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('يعزل بيانات الموظفين عن موظف الاستقبال ويسمح له بقراءة الزبائن فقط', async () => {
    const receptionist = makeActor('receptionist');

    usersRepo.findById.mockResolvedValueOnce(makeUserDetail('customer', 'c-1'));
    const customer = await service.getUserById(receptionist, 'c-1');
    expect(customer.role).toBe('customer');

    usersRepo.findById.mockResolvedValueOnce(
      makeUserDetail('kitchen_staff', 'k-1'),
    );
    await expect(
      service.getUserById(receptionist, 'k-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('يمنع المدير من إيقاف أو قفل حساب المالك أو مدير آخر، ويمنع قفل الحساب الذاتي', async () => {
    const manager = makeActor('manager', 'mgr-self');

    await expect(
      service.updateAccountStatus(manager, 'mgr-self', {
        accountStatus: 'locked',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    usersRepo.findById.mockResolvedValueOnce(makeUserDetail('owner', 'own-1'));
    await expect(
      service.updateAccountStatus(manager, 'own-1', {
        accountStatus: 'suspended',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
