import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type AuthenticatedUser,
  OPERATIONAL_STAFF_ROLES,
  type OperationalStaffRole,
  ROLE_DEFAULT_DEPARTMENT,
  ROLE_LABELS_AR,
  type UserDetailDto,
} from '../auth/auth.types.js';
import {
  AUTH_GATEWAY,
  type SupabaseAuthGatewayInterface,
} from '../auth/supabase-auth.gateway.js';
import type { AppConfig } from '../config/configuration.js';
import {
  USERS_REPOSITORY,
  type UsersRepository,
} from './users.repository.js';
import type {
  AdminUpdateUserDto,
  CreateStaffDto,
  ListUsersQueryDto,
  UpdateAccountStatusDto,
  UpdateSelfProfileDto,
  UpdateUserRoleDto,
} from './users.schemas.js';

function isOperationalStaffRole(role: string): role is OperationalStaffRole {
  return (OPERATIONAL_STAFF_ROLES as readonly string[]).includes(role);
}

@Injectable()
export class UsersService {
  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    @Inject(USERS_REPOSITORY)
    private readonly usersRepository: UsersRepository,
    @Inject(AUTH_GATEWAY)
    private readonly authGateway: SupabaseAuthGatewayInterface,
  ) {}

  async getSelfProfile(actor: AuthenticatedUser): Promise<UserDetailDto> {
    const user = await this.usersRepository.findById(actor.id);
    if (!user) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'USER_NOT_FOUND',
        message: 'لم يتم العثور على ملف المستخدم الحالي',
      });
    }
    return user;
  }

  async updateSelfProfile(
    actor: AuthenticatedUser,
    dto: UpdateSelfProfileDto,
  ): Promise<UserDetailDto> {
    const hasCustomerOnlyFields =
      dto.dietaryPreferences !== undefined ||
      dto.allergies !== undefined ||
      dto.defaultSeatingZone !== undefined ||
      dto.notes !== undefined;

    if (actor.role !== 'customer' && hasCustomerOnlyFields) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'CUSTOMER_ONLY_PREFERENCES',
        message: 'تفضيلات الجلوس والحساسية الغذائية مخصصة لحسابات الزبائن فقط',
      });
    }

    const normalizedPhone =
      dto.phone === undefined
        ? undefined
        : dto.phone && dto.phone.trim() !== ''
          ? dto.phone.trim()
          : null;

    const normalizedNotes =
      dto.notes === undefined
        ? undefined
        : dto.notes && dto.notes.trim() !== ''
          ? dto.notes.trim()
          : null;

    return this.usersRepository.updateSelfProfile(actor.id, {
      fullName: dto.fullName,
      phone: normalizedPhone,
      notificationsEnabled: dto.notificationsEnabled,
      preferredLanguage: dto.preferredLanguage,
      dietaryPreferences: dto.dietaryPreferences,
      allergies: dto.allergies,
      defaultSeatingZone: dto.defaultSeatingZone,
      notes: normalizedNotes,
    });
  }

  async listCustomers(): Promise<UserDetailDto[]> {
    return this.usersRepository.listUsers({ role: 'customer' });
  }

  async listUsers(query: ListUsersQueryDto): Promise<UserDetailDto[]> {
    return this.usersRepository.listUsers({
      role: query.role,
      accountStatus: query.accountStatus,
    });
  }

  async getUserById(
    actor: AuthenticatedUser,
    targetUserId: string,
  ): Promise<UserDetailDto> {
    const target = await this.usersRepository.findById(targetUserId);
    if (!target) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'USER_NOT_FOUND',
        message: 'لم يتم العثور على المستخدم المطلوب',
      });
    }

    // موظف الاستقبال مخول بقراءة ملفات الزبائن فقط بما يتطابق مع سياسة RLS في قاعدة البيانات
    if (actor.role === 'receptionist' && target.role !== 'customer') {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'CROSS_USER_ACCESS_DENIED',
        message: 'يُسمح لموظف الاستقبال بعرض حسابات الزبائن فقط',
      });
    }

    return target;
  }

  async createStaff(
    actor: AuthenticatedUser,
    dto: CreateStaffDto,
  ): Promise<UserDetailDto> {
    if (actor.role === 'manager' && !isOperationalStaffRole(dto.role)) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'ROLE_ESCALATION_FORBIDDEN',
        message:
          'لا يملك المدير صلاحية إنشاء حسابات بدور مدير أو مالك؛ هذه الصلاحية محصورة بالمالك فقط',
      });
    }

    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.usersRepository.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'EMAIL_ALREADY_REGISTERED',
        message: 'البريد الإلكتروني مسجل مسبقاً في النظام',
      });
    }

    const provisioningMode = dto.provisioningMode ?? 'password';
    const corsOrigin = this.config.get('corsOrigin', { infer: true });
    const redirectTo = `${corsOrigin.replace(/\/$/, '')}/reset-password`;

    const authUser =
      provisioningMode === 'invite'
        ? await this.authGateway.inviteAuthUser({
            email: normalizedEmail,
            fullName: dto.fullName.trim(),
            redirectTo,
          })
        : await this.authGateway.createConfirmedAuthUser({
            email: normalizedEmail,
            password: dto.password!,
            fullName: dto.fullName.trim(),
          });

    const employeeCode =
      dto.employeeCode?.trim() ||
      `EMP-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;

    try {
      return await this.usersRepository.createStaffWithEmployeeProfile({
        authUserId: authUser.authUserId,
        email: normalizedEmail,
        fullName: dto.fullName.trim(),
        phone:
          dto.phone && dto.phone.trim() !== '' ? dto.phone.trim() : null,
        role: dto.role,
        employeeCode,
        jobTitle: dto.jobTitle?.trim() || ROLE_LABELS_AR[dto.role],
        department: dto.department ?? ROLE_DEFAULT_DEPARTMENT[dto.role],
        kitchenStation:
          dto.kitchenStation && dto.kitchenStation.trim() !== ''
            ? dto.kitchenStation.trim()
            : null,
        employmentType: dto.employmentType ?? 'full_time',
        salaryMonthly: dto.salaryMonthly ?? 0,
        hourlyRate: dto.hourlyRate ?? 0,
        maxWeeklyHours: dto.maxWeeklyHours ?? 48,
        skills: dto.skills ?? [],
      });
    } catch (error) {
      await this.authGateway.deleteAuthUser(authUser.authUserId);
      throw error;
    }
  }

  async adminUpdateUser(
    actor: AuthenticatedUser,
    targetUserId: string,
    dto: AdminUpdateUserDto,
  ): Promise<UserDetailDto> {
    const target = await this.usersRepository.findById(targetUserId);
    if (!target) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'USER_NOT_FOUND',
        message: 'لم يتم العثور على المستخدم المطلوب',
      });
    }

    if (
      actor.role === 'manager' &&
      (target.role === 'manager' || target.role === 'owner')
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'INSUFFICIENT_HIERARCHY_PRIVILEGE',
        message: 'لا يملك المدير صلاحية تعديل بيانات مدير آخر أو مالك المطعم',
      });
    }

    const normalizedPhone =
      dto.phone === undefined
        ? undefined
        : dto.phone && dto.phone.trim() !== ''
          ? dto.phone.trim()
          : null;

    const normalizedStation =
      dto.kitchenStation === undefined
        ? undefined
        : dto.kitchenStation && dto.kitchenStation.trim() !== ''
          ? dto.kitchenStation.trim()
          : null;

    return this.usersRepository.adminUpdateUser(targetUserId, {
      fullName: dto.fullName,
      phone: normalizedPhone,
      notificationsEnabled: dto.notificationsEnabled,
      preferredLanguage: dto.preferredLanguage,
      jobTitle: dto.jobTitle,
      department: dto.department,
      kitchenStation: normalizedStation,
      employmentType: dto.employmentType,
      salaryMonthly: dto.salaryMonthly,
      hourlyRate: dto.hourlyRate,
      maxWeeklyHours: dto.maxWeeklyHours,
      skills: dto.skills,
      isActive: dto.isActive,
    });
  }

  async updateUserRole(
    actor: AuthenticatedUser,
    targetUserId: string,
    dto: UpdateUserRoleDto,
  ): Promise<UserDetailDto> {
    if (actor.role !== 'owner') {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'ROLE_ESCALATION_FORBIDDEN',
        message: 'تعيين وتعديل الأدوار الوظيفية محصور بمالك المطعم فقط',
      });
    }

    if (actor.id === targetUserId && dto.role !== 'owner') {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'SELF_ROLE_DEMOTION_FORBIDDEN',
        message: 'لا يمكن لمالك المطعم تخفيض دوره الشخصي لمنع فقدان الإدارة العليا',
      });
    }

    const target = await this.usersRepository.findById(targetUserId);
    if (!target) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'USER_NOT_FOUND',
        message: 'لم يتم العثور على المستخدم المطلوب',
      });
    }

    return this.usersRepository.updateUserRole(targetUserId, dto.role, {
      employeeCode: dto.employeeCode,
      jobTitle: dto.jobTitle,
      department: dto.department,
    });
  }

  async updateAccountStatus(
    actor: AuthenticatedUser,
    targetUserId: string,
    dto: UpdateAccountStatusDto,
  ): Promise<UserDetailDto> {
    if (actor.id === targetUserId && dto.accountStatus !== 'active') {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'SELF_LOCKOUT_FORBIDDEN',
        message: 'لا يمكنك قفل أو تعطيل حسابك الشخصي أثناء الجلسة الحالية',
      });
    }

    const target = await this.usersRepository.findById(targetUserId);
    if (!target) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'USER_NOT_FOUND',
        message: 'لم يتم العثور على المستخدم المطلوب',
      });
    }

    if (
      actor.role === 'manager' &&
      (target.role === 'manager' || target.role === 'owner')
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'INSUFFICIENT_HIERARCHY_PRIVILEGE',
        message: 'لا يملك المدير صلاحية قفل أو إيقاف حساب مدير أو مالك المطعم',
      });
    }

    return this.usersRepository.updateAccountStatus(
      targetUserId,
      dto.accountStatus,
      dto.lockDurationMinutes,
    );
  }
}
