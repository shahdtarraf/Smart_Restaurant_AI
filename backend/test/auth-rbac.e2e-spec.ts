import { randomUUID } from 'node:crypto';
import { ConflictException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  type AccountStatus,
  ROLE_CAPABILITIES,
  ROLE_DEFAULT_DEPARTMENT,
  ROLE_LABELS_AR,
  USER_ROLES,
  type UserDetailDto,
  type UserRole,
} from '../src/auth/auth.types.js';
import {
  AUTH_GATEWAY,
  type SupabaseAuthGatewayInterface,
  type SupabaseSignInResult,
  type VerifiedSupabaseTokenUser,
} from '../src/auth/supabase-auth.gateway.js';
import {
  type AdminUpdateUserParams,
  type CreateCustomerAccountParams,
  type CreateStaffAccountParams,
  type ListUsersFilter,
  type UpdateSelfProfileParams,
  USERS_REPOSITORY,
  type UsersRepository,
} from '../src/users/users.repository.js';

/**
 * مستودع وبوابة مصادقة حالة كاملة بالذاكرة لاختبار دورة المصادقة والصلاحيات
 * عبر بروتوكول HTTP الفعلي وحراس NestJS الشاملين (SupabaseAuthGuard + RolesGuard + JoiValidationPipe).
 */
class InMemoryAuthAndUsersHarness
  implements SupabaseAuthGatewayInterface, UsersRepository
{
  private readonly authCredentials = new Map<
    string,
    { authUserId: string; email: string; password: string }
  >();
  private readonly activeAccessTokens = new Map<
    string,
    { authUserId: string; email: string; expiresAtMs: number }
  >();
  private readonly activeRefreshTokens = new Map<
    string,
    { authUserId: string; email: string }
  >();
  private readonly usersById = new Map<string, UserDetailDto>();

  issueCustomToken(params: {
    authUserId: string;
    email: string;
    expiresInMs: number;
  }): string {
    const token = `tok_${randomUUID()}`;
    this.activeAccessTokens.set(token, {
      authUserId: params.authUserId,
      email: params.email.toLowerCase(),
      expiresAtMs: Date.now() + params.expiresInMs,
    });
    return token;
  }

  seedRoleAccount(role: UserRole, email: string, password: string): {
    user: UserDetailDto;
    accessToken: string;
  } {
    const authUserId = randomUUID();
    const id = randomUUID();
    const lowerEmail = email.toLowerCase();
    this.authCredentials.set(authUserId, {
      authUserId,
      email: lowerEmail,
      password,
    });

    const now = new Date().toISOString();
    const user: UserDetailDto = {
      id,
      authUserId,
      email: lowerEmail,
      phone: null,
      fullName: `مستخدم ${ROLE_LABELS_AR[role]}`,
      role,
      roleLabelAr: ROLE_LABELS_AR[role],
      accountStatus: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      notificationsEnabled: true,
      preferredLanguage: 'ar',
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
      capabilities: ROLE_CAPABILITIES[role],
      customerProfile:
        role === 'customer'
          ? {
              joinedAt: now,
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
      employeeProfile:
        role !== 'customer'
          ? {
              id: randomUUID(),
              employeeCode: `EMP-${role.slice(0, 4).toUpperCase()}-${id.slice(0, 4)}`,
              jobTitle: ROLE_LABELS_AR[role],
              department: ROLE_DEFAULT_DEPARTMENT[role],
              kitchenStation: null,
              employmentType: 'full_time',
              salaryMonthly: 5000,
              hourlyRate: 0,
              maxWeeklyHours: 48,
              skills: [],
              hireDate: '2026-12-01',
              isActive: true,
            }
          : null,
    };

    this.usersById.set(id, user);
    const accessToken = this.issueCustomToken({
      authUserId,
      email: lowerEmail,
      expiresInMs: 3_600_000,
    });
    return { user, accessToken };
  }

  // --- SupabaseAuthGatewayInterface ---
  async verifyAccessToken(
    accessToken: string,
  ): Promise<VerifiedSupabaseTokenUser | null> {
    const record = this.activeAccessTokens.get(accessToken);
    if (!record) return null;
    if (record.expiresAtMs <= Date.now()) {
      this.activeAccessTokens.delete(accessToken);
      return null;
    }
    return { authUserId: record.authUserId, email: record.email };
  }

  async createConfirmedAuthUser(params: {
    email: string;
    password: string;
    fullName: string;
  }): Promise<VerifiedSupabaseTokenUser> {
    const lower = params.email.toLowerCase();
    for (const cred of this.authCredentials.values()) {
      if (cred.email === lower) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'EMAIL_ALREADY_REGISTERED',
          message: 'البريد الإلكتروني مسجل مسبقاً في النظام',
        });
      }
    }
    const authUserId = randomUUID();
    this.authCredentials.set(authUserId, {
      authUserId,
      email: lower,
      password: params.password,
    });
    return { authUserId, email: lower };
  }

  async inviteAuthUser(params: {
    email: string;
    fullName: string;
    redirectTo?: string;
  }): Promise<VerifiedSupabaseTokenUser> {
    return this.createConfirmedAuthUser({
      email: params.email,
      password: `Invited_${randomUUID()}9`,
      fullName: params.fullName,
    });
  }

  async signInWithPassword(params: {
    email: string;
    password: string;
  }): Promise<SupabaseSignInResult | null> {
    const lower = params.email.toLowerCase();
    const found = [...this.authCredentials.values()].find(
      (c) => c.email === lower && c.password === params.password,
    );
    if (!found) return null;

    const accessToken = this.issueCustomToken({
      authUserId: found.authUserId,
      email: found.email,
      expiresInMs: 3_600_000,
    });
    const refreshToken = `ref_${randomUUID()}`;
    this.activeRefreshTokens.set(refreshToken, {
      authUserId: found.authUserId,
      email: found.email,
    });

    return {
      authUser: { authUserId: found.authUserId, email: found.email },
      session: {
        accessToken,
        refreshToken,
        expiresIn: 3600,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        tokenType: 'bearer',
      },
    };
  }

  async refreshSession(
    refreshToken: string,
  ): Promise<SupabaseSignInResult | null> {
    const record = this.activeRefreshTokens.get(refreshToken);
    if (!record) return null;
    this.activeRefreshTokens.delete(refreshToken);

    const newAccessToken = this.issueCustomToken({
      authUserId: record.authUserId,
      email: record.email,
      expiresInMs: 3_600_000,
    });
    const newRefreshToken = `ref_${randomUUID()}`;
    this.activeRefreshTokens.set(newRefreshToken, record);

    return {
      authUser: record,
      session: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        expiresIn: 3600,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        tokenType: 'bearer',
      },
    };
  }

  async sendPasswordResetEmail(): Promise<void> {
    return undefined;
  }

  async updateUserPassword(
    authUserId: string,
    newPassword: string,
  ): Promise<void> {
    const cred = this.authCredentials.get(authUserId);
    if (cred) {
      cred.password = newPassword;
    }
  }

  async signOutAccessToken(accessToken: string): Promise<void> {
    this.activeAccessTokens.delete(accessToken);
  }

  async deleteAuthUser(authUserId: string): Promise<void> {
    this.authCredentials.delete(authUserId);
  }

  // --- UsersRepository ---
  async findById(id: string): Promise<UserDetailDto | null> {
    return this.usersById.get(id) ?? null;
  }

  async findByAuthUserId(authUserId: string): Promise<UserDetailDto | null> {
    for (const u of this.usersById.values()) {
      if (u.authUserId === authUserId || u.id === authUserId) return u;
    }
    return null;
  }

  async findByEmail(email: string): Promise<UserDetailDto | null> {
    const lower = email.trim().toLowerCase();
    for (const u of this.usersById.values()) {
      if (u.email === lower) return u;
    }
    return null;
  }

  async listUsers(filter?: ListUsersFilter): Promise<UserDetailDto[]> {
    return [...this.usersById.values()].filter((u) => {
      if (filter?.role && u.role !== filter.role) return false;
      if (filter?.accountStatus && u.accountStatus !== filter.accountStatus) {
        return false;
      }
      return true;
    });
  }

  async createCustomerWithProfile(
    params: CreateCustomerAccountParams,
  ): Promise<UserDetailDto> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const created: UserDetailDto = {
      id,
      authUserId: params.authUserId,
      email: params.email.toLowerCase(),
      phone: params.phone,
      fullName: params.fullName,
      role: 'customer',
      roleLabelAr: ROLE_LABELS_AR.customer,
      accountStatus: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      notificationsEnabled: true,
      preferredLanguage: params.preferredLanguage,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
      capabilities: ROLE_CAPABILITIES.customer,
      customerProfile: {
        joinedAt: now,
        favoriteCategoryId: null,
        dietaryPreferences: params.dietaryPreferences,
        allergies: params.allergies,
        defaultSeatingZone: params.defaultSeatingZone,
        loyaltyPoints: 0,
        totalOrdersCount: 0,
        totalSpent: 0,
        notes: null,
      },
      employeeProfile: null,
    };
    this.usersById.set(id, created);
    return created;
  }

  async createStaffWithEmployeeProfile(
    params: CreateStaffAccountParams,
  ): Promise<UserDetailDto> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const created: UserDetailDto = {
      id,
      authUserId: params.authUserId,
      email: params.email.toLowerCase(),
      phone: params.phone,
      fullName: params.fullName,
      role: params.role,
      roleLabelAr: ROLE_LABELS_AR[params.role],
      accountStatus: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      notificationsEnabled: true,
      preferredLanguage: 'ar',
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
      capabilities: ROLE_CAPABILITIES[params.role],
      customerProfile: null,
      employeeProfile: {
        id: randomUUID(),
        employeeCode: params.employeeCode,
        jobTitle: params.jobTitle,
        department: params.department,
        kitchenStation: params.kitchenStation,
        employmentType: params.employmentType,
        salaryMonthly: params.salaryMonthly,
        hourlyRate: params.hourlyRate,
        maxWeeklyHours: params.maxWeeklyHours,
        skills: params.skills,
        hireDate: now.slice(0, 10),
        isActive: true,
      },
    };
    this.usersById.set(id, created);
    return created;
  }

  async recordFailedLoginAttempt(
    userId: string,
    maxAttempts: number,
    lockoutMinutes: number,
  ): Promise<UserDetailDto> {
    const u = this.usersById.get(userId)!;
    const nextAttempts = u.failedLoginAttempts + 1;
    const shouldLock = nextAttempts >= maxAttempts;
    const updated: UserDetailDto = {
      ...u,
      failedLoginAttempts: nextAttempts,
      accountStatus: shouldLock ? 'locked' : u.accountStatus,
      lockedUntil: shouldLock
        ? new Date(Date.now() + lockoutMinutes * 60_000).toISOString()
        : u.lockedUntil,
      updatedAt: new Date().toISOString(),
    };
    this.usersById.set(userId, updated);
    return updated;
  }

  async recordSuccessfulLogin(userId: string): Promise<UserDetailDto> {
    const u = this.usersById.get(userId)!;
    const updated: UserDetailDto = {
      ...u,
      failedLoginAttempts: 0,
      lockedUntil: null,
      accountStatus: u.accountStatus === 'locked' ? 'active' : u.accountStatus,
      lastLoginAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.usersById.set(userId, updated);
    return updated;
  }

  async clearTemporaryLockout(userId: string): Promise<UserDetailDto> {
    const u = this.usersById.get(userId)!;
    const updated: UserDetailDto = {
      ...u,
      failedLoginAttempts: 0,
      lockedUntil: null,
      accountStatus: u.accountStatus === 'locked' ? 'active' : u.accountStatus,
      updatedAt: new Date().toISOString(),
    };
    this.usersById.set(userId, updated);
    return updated;
  }

  async updateSelfProfile(
    userId: string,
    params: UpdateSelfProfileParams,
  ): Promise<UserDetailDto> {
    const u = this.usersById.get(userId)!;
    const updated: UserDetailDto = {
      ...u,
      fullName: params.fullName ?? u.fullName,
      phone: params.phone !== undefined ? params.phone : u.phone,
      notificationsEnabled:
        params.notificationsEnabled ?? u.notificationsEnabled,
      preferredLanguage: params.preferredLanguage ?? u.preferredLanguage,
      customerProfile: u.customerProfile
        ? {
            ...u.customerProfile,
            dietaryPreferences:
              params.dietaryPreferences ?? u.customerProfile.dietaryPreferences,
            allergies: params.allergies ?? u.customerProfile.allergies,
            defaultSeatingZone:
              params.defaultSeatingZone ?? u.customerProfile.defaultSeatingZone,
            notes: params.notes !== undefined ? params.notes : u.customerProfile.notes,
          }
        : null,
      updatedAt: new Date().toISOString(),
    };
    this.usersById.set(userId, updated);
    return updated;
  }

  async adminUpdateUser(
    userId: string,
    params: AdminUpdateUserParams,
  ): Promise<UserDetailDto> {
    const u = this.usersById.get(userId)!;
    const updated: UserDetailDto = {
      ...u,
      fullName: params.fullName ?? u.fullName,
      phone: params.phone !== undefined ? params.phone : u.phone,
      employeeProfile: u.employeeProfile
        ? {
            ...u.employeeProfile,
            jobTitle: params.jobTitle ?? u.employeeProfile.jobTitle,
            isActive: params.isActive ?? u.employeeProfile.isActive,
          }
        : null,
      updatedAt: new Date().toISOString(),
    };
    this.usersById.set(userId, updated);
    return updated;
  }

  async updateUserRole(
    userId: string,
    newRole: UserRole,
  ): Promise<UserDetailDto> {
    const u = this.usersById.get(userId)!;
    const updated: UserDetailDto = {
      ...u,
      role: newRole,
      roleLabelAr: ROLE_LABELS_AR[newRole],
      capabilities: ROLE_CAPABILITIES[newRole],
      updatedAt: new Date().toISOString(),
    };
    this.usersById.set(userId, updated);
    return updated;
  }

  async updateAccountStatus(
    userId: string,
    status: AccountStatus,
    lockDurationMinutes?: number | null,
  ): Promise<UserDetailDto> {
    const u = this.usersById.get(userId)!;
    const updated: UserDetailDto = {
      ...u,
      accountStatus: status,
      failedLoginAttempts: status === 'active' ? 0 : u.failedLoginAttempts,
      lockedUntil:
        status === 'active'
          ? null
          : status === 'locked' && lockDurationMinutes
            ? new Date(Date.now() + lockDurationMinutes * 60_000).toISOString()
            : null,
      updatedAt: new Date().toISOString(),
    };
    this.usersById.set(userId, updated);
    return updated;
  }
}

describe('Phase 3 — Authentication, RBAC (6 Roles), Lockout & Data Isolation (e2e)', () => {
  let app: INestApplication;
  let harness: InMemoryAuthAndUsersHarness;
  const roleFixtures = {} as Record<
    UserRole,
    { user: UserDetailDto; accessToken: string }
  >;

  beforeAll(async () => {
    harness = new InMemoryAuthAndUsersHarness();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AUTH_GATEWAY)
      .useValue(harness)
      .overrideProvider(USERS_REPOSITORY)
      .useValue(harness)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();

    for (const role of USER_ROLES) {
      roleFixtures[role] = harness.seedRoleAccount(
        role,
        `seed_${role}@restaurant.test`,
        'ValidPass123',
      );
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('1. يسجل الزبون الجديد ويرفض أي محاولة تمرير دور مرفوع (role: owner) في التسجيل', async () => {
    // محاولة تصعيد الصلاحيات أثناء التسجيل
    const escalateRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'hacker@restaurant.test',
        password: 'Password123',
        fullName: 'محاولة اختراق',
        role: 'owner',
      })
      .expect(400);

    expect(escalateRes.body.errorCode).toBe(
      'PRIVILEGED_OR_UNKNOWN_FIELD_REJECTED',
    );

    // تسجيل زبون شرعي
    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'sara.customer@restaurant.test',
        password: 'Password123',
        fullName: 'سارة الشامي',
        phone: '+963944112233',
        defaultSeatingZone: 'outdoor',
        dietaryPreferences: ['نباتي'],
        allergies: ['غلوتين'],
      })
      .expect(201);

    expect(regRes.body.user.role).toBe('customer');
    expect(regRes.body.user.customerProfile.defaultSeatingZone).toBe('outdoor');
    expect(regRes.body.session.accessToken).toBeTruthy();

    // منع تكرار البريد الإلكتروني
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'SARA.CUSTOMER@restaurant.test',
        password: 'Password123',
        fullName: 'سارة مكرر',
      })
      .expect(409);

    expect(dupRes.body.errorCode).toBe('EMAIL_ALREADY_REGISTERED');
  });

  it('2. يتحقق من الدخول والخروج وتجديد الجلسة ورفض التوكن المنتهي أو المسجل خروجه', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'sara.customer@restaurant.test',
        password: 'Password123',
      })
      .expect(200);

    const { accessToken, refreshToken } = loginRes.body.session as {
      accessToken: string;
      refreshToken: string;
    };

    // قراءة الهوية الحالية
    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(meRes.body.email).toBe('sara.customer@restaurant.test');

    // محاكاة توكن منتهي الصلاحية -> 401
    const expiredToken = harness.issueCustomToken({
      authUserId: meRes.body.authUserId,
      email: meRes.body.email,
      expiresInMs: -5_000,
    });
    const expRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);
    expect(expRes.body.errorCode).toBe('INVALID_OR_EXPIRED_TOKEN');

    // تجديد الجلسة بـ refreshToken صالح
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken })
      .expect(200);
    const refreshedAccessToken = refreshRes.body.session.accessToken as string;
    expect(refreshedAccessToken).not.toBe(accessToken);

    // تسجيل الخروج يُبطل التوكن فوراً
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${refreshedAccessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshedAccessToken}`)
      .expect(401);
  });

  it('3. يقفل الحساب بعد 5 محاولات دخول خاطئة ويمنعه من الوصول ثم يعيد تفعيله إدارياً', async () => {
    const target = harness.seedRoleAccount(
      'customer',
      'locktest@restaurant.test',
      'CorrectPass123',
    );

    // 4 محاولات خاطئة تعيد 401
    for (let i = 1; i <= 4; i++) {
      const failRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'locktest@restaurant.test', password: 'WrongPassword9' })
        .expect(401);
      expect(failRes.body.errorCode).toBe('INVALID_CREDENTIALS');
    }

    // المحاولة الخامسة تقفل الحساب بـ 403 ACCOUNT_LOCKED
    const fifthRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'locktest@restaurant.test', password: 'WrongPassword9' })
      .expect(403);
    expect(fifthRes.body.errorCode).toBe('ACCOUNT_LOCKED');
    expect(fifthRes.body.lockedUntil).toBeTruthy();

    // حتى كلمة المرور الصحيحة تُرفض أثناء القفل
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'locktest@restaurant.test', password: 'CorrectPass123' })
      .expect(403);

    // وحتى التوكن القديم الصالح يُرفض عبر الحارس بـ 403 ACCOUNT_LOCKED
    const blockedApiRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${target.accessToken}`)
      .expect(403);
    expect(blockedApiRes.body.errorCode).toBe('ACCOUNT_LOCKED');

    // فك القفل وتفعيل الحساب عبر المدير
    const unlockRes = await request(app.getHttpServer())
      .patch(`/api/v1/users/${target.user.id}/status`)
      .set('Authorization', `Bearer ${roleFixtures.manager.accessToken}`)
      .send({ accountStatus: 'active' })
      .expect(200);
    expect(unlockRes.body.accountStatus).toBe('active');

    // الآن ينجح الدخول مجدداً
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'locktest@restaurant.test', password: 'CorrectPass123' })
      .expect(200);
  });

  it('4. ينفذ استعادة وإعادة تعيين كلمة المرور ويفك القفل المؤقت', async () => {
    const recoverTarget = harness.seedRoleAccount(
      'customer',
      'recover@restaurant.test',
      'OldPassword123',
    );

    const forgotRes = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'recover@restaurant.test' })
      .expect(200);
    expect(forgotRes.body.message).toBeTruthy();

    // رمز استعادة مزيف -> 401
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({
        accessToken: 'invalid-recovery-token-12345',
        newPassword: 'BrandNewPassword99',
      })
      .expect(401);

    // رمز استعادة صالح -> يغير كلمة المرور ويبطل القديمة
    const recoveryToken = harness.issueCustomToken({
      authUserId: recoverTarget.user.authUserId!,
      email: recoverTarget.user.email,
      expiresInMs: 600_000,
    });

    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({
        accessToken: recoveryToken,
        newPassword: 'BrandNewPassword99',
      })
      .expect(200);

    // كلمة المرور القديمة لم تعد تعمل
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'recover@restaurant.test', password: 'OldPassword123' })
      .expect(401);

    // كلمة المرور الجديدة تعمل بنجاح
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'recover@restaurant.test',
        password: 'BrandNewPassword99',
      })
      .expect(200);
  });

  it('5. يتحقق من مصفوفة تفويض الأدوار الستة الكاملة (6 أدوار × 6 مساحات عمل = 36 حالة)', async () => {
    const matrix: Array<{
      endpoint: string;
      allowed: UserRole[];
    }> = [
      { endpoint: '/api/v1/workspaces/customer', allowed: ['customer'] },
      {
        endpoint: '/api/v1/workspaces/front-desk',
        allowed: ['receptionist', 'manager', 'owner'],
      },
      {
        endpoint: '/api/v1/workspaces/kitchen',
        allowed: ['kitchen_staff', 'manager', 'owner'],
      },
      {
        endpoint: '/api/v1/workspaces/inventory',
        allowed: ['inventory_officer', 'manager', 'owner'],
      },
      {
        endpoint: '/api/v1/workspaces/management',
        allowed: ['manager', 'owner'],
      },
      {
        endpoint: '/api/v1/workspaces/executive',
        allowed: ['owner'],
      },
    ];

    // طلب غير مصادق على الإطلاق -> 401
    await request(app.getHttpServer())
      .get('/api/v1/workspaces/customer')
      .expect(401);

    for (const row of matrix) {
      for (const role of USER_ROLES) {
        const expectedStatus = row.allowed.includes(role) ? 200 : 403;
        const res = await request(app.getHttpServer())
          .get(row.endpoint)
          .set('Authorization', `Bearer ${roleFixtures[role].accessToken}`);
        expect(res.status).toBe(expectedStatus);
        if (expectedStatus === 200) {
          expect(res.body.verifiedRole).toBe(role);
        } else {
          expect(res.body.errorCode).toBe('INSUFFICIENT_ROLE');
        }
      }
    }
  });

  it('6. يمنع الوصول المتقاطع بين المستخدمين ويمنع تصعيد الصلاحيات في إدارة الحسابات', async () => {
    const customerA = harness.seedRoleAccount(
      'customer',
      'cust_a@restaurant.test',
      'Password123',
    );
    const customerB = harness.seedRoleAccount(
      'customer',
      'cust_b@restaurant.test',
      'Password123',
    );

    // الزبون A لا يمكنه قراءة ملف الزبون B
    await request(app.getHttpServer())
      .get(`/api/v1/users/${customerB.user.id}`)
      .set('Authorization', `Bearer ${customerA.accessToken}`)
      .expect(403);

    // الزبون A لا يمكنه حقن role أو loyaltyPoints عبر PATCH /users/me
    const tamperRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${customerA.accessToken}`)
      .send({ fullName: 'اسم معدل', role: 'owner', loyaltyPoints: 5000 })
      .expect(400);
    expect(tamperRes.body.errorCode).toBe(
      'PRIVILEGED_OR_UNKNOWN_FIELD_REJECTED',
    );

    // طاقم المطبخ ومسؤول المخزون لا يمكنهما قراءة ملفات الزبائن
    await request(app.getHttpServer())
      .get(`/api/v1/users/${customerA.user.id}`)
      .set('Authorization', `Bearer ${roleFixtures.kitchen_staff.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/users/${customerA.user.id}`)
      .set(
        'Authorization',
        `Bearer ${roleFixtures.inventory_officer.accessToken}`,
      )
      .expect(403);

    // موظف الاستقبال يستطيع قراءة الزبون A، لكن يُمنع من قراءة بيانات الموظفين أو المديرين
    await request(app.getHttpServer())
      .get(`/api/v1/users/${customerA.user.id}`)
      .set('Authorization', `Bearer ${roleFixtures.receptionist.accessToken}`)
      .expect(200);
    const recStaffDenied = await request(app.getHttpServer())
      .get(`/api/v1/users/${roleFixtures.kitchen_staff.user.id}`)
      .set('Authorization', `Bearer ${roleFixtures.receptionist.accessToken}`)
      .expect(403);
    expect(recStaffDenied.body.errorCode).toBe('CROSS_USER_ACCESS_DENIED');

    // المدير ينشئ موظفاً تشغيلياً بنجاح، لكن يُمنع من إنشاء مالك أو مدير أو تعديل الأدوار
    await request(app.getHttpServer())
      .post('/api/v1/users/staff')
      .set('Authorization', `Bearer ${roleFixtures.manager.accessToken}`)
      .send({
        email: 'new.chef@restaurant.test',
        fullName: 'طاهٍ جديد',
        role: 'kitchen_staff',
        provisioningMode: 'password',
        password: 'ChefPassword123',
      })
      .expect(201);

    const mgrCreateOwnerRes = await request(app.getHttpServer())
      .post('/api/v1/users/staff')
      .set('Authorization', `Bearer ${roleFixtures.manager.accessToken}`)
      .send({
        email: 'rogue.owner@restaurant.test',
        fullName: 'مالك غير مصرح',
        role: 'owner',
        provisioningMode: 'password',
        password: 'OwnerPassword123',
      })
      .expect(403);
    expect(mgrCreateOwnerRes.body.errorCode).toBe('ROLE_ESCALATION_FORBIDDEN');

    await request(app.getHttpServer())
      .patch(`/api/v1/users/${customerA.user.id}/role`)
      .set('Authorization', `Bearer ${roleFixtures.manager.accessToken}`)
      .send({ role: 'manager' })
      .expect(403);

    // المالك وحده يستطيع ترقية الدور
    const ownerPromoteRes = await request(app.getHttpServer())
      .patch(`/api/v1/users/${customerB.user.id}/role`)
      .set('Authorization', `Bearer ${roleFixtures.owner.accessToken}`)
      .send({ role: 'receptionist' })
      .expect(200);
    expect(ownerPromoteRes.body.role).toBe('receptionist');
  });
});
