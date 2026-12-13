import {
  BadGatewayException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppConfig } from '../config/configuration.js';
import type { AuthSessionDto } from './auth.types.js';

export const AUTH_GATEWAY = Symbol('AUTH_GATEWAY');

export interface VerifiedSupabaseTokenUser {
  authUserId: string;
  email: string;
}

export interface SupabaseSignInResult {
  authUser: VerifiedSupabaseTokenUser;
  session: AuthSessionDto;
}

export interface SupabaseAuthGatewayInterface {
  verifyAccessToken(accessToken: string): Promise<VerifiedSupabaseTokenUser | null>;
  createConfirmedAuthUser(params: {
    email: string;
    password: string;
    fullName: string;
  }): Promise<VerifiedSupabaseTokenUser>;
  inviteAuthUser(params: {
    email: string;
    fullName: string;
    redirectTo?: string;
  }): Promise<VerifiedSupabaseTokenUser>;
  signInWithPassword(params: {
    email: string;
    password: string;
  }): Promise<SupabaseSignInResult | null>;
  refreshSession(refreshToken: string): Promise<SupabaseSignInResult | null>;
  sendPasswordResetEmail(params: {
    email: string;
    redirectTo: string;
  }): Promise<void>;
  updateUserPassword(authUserId: string, newPassword: string): Promise<void>;
  signOutAccessToken(accessToken: string): Promise<void>;
  deleteAuthUser(authUserId: string): Promise<void>;
}

/**
 * بوابة التكامل الرسمي مع Supabase Auth.
 * - تستخدم عميلاً عديم الحالة (Stateless) بالمفتاح العام لكل عملية دخول/تحديث جلسة
 *   حتى لا تتلوث ترويسة عميل الـ service_role المشترك في الخادم.
 * - تستخدم عميل الـ service_role السري حصراً للتحقق الإداري وإنشاء/دعوة/حذف المستخدمين.
 */
@Injectable()
export class SupabaseAuthGateway implements SupabaseAuthGatewayInterface {
  private readonly supabaseUrl: string | null;
  private readonly publishableKey: string | null;
  private readonly secretKey: string | null;
  private readonly adminClient: SupabaseClient | null;

  constructor(private readonly config: ConfigService<AppConfig, true>) {
    this.supabaseUrl = this.config.get('supabase.url', { infer: true });
    this.publishableKey = this.config.get('supabase.publishableKey', {
      infer: true,
    });
    this.secretKey = this.config.get('supabase.secretKey', { infer: true });

    this.adminClient =
      this.supabaseUrl && this.secretKey
        ? createClient(this.supabaseUrl, this.secretKey, {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
              detectSessionInUrl: false,
            },
          })
        : null;
  }

  private requireAdminClient(): SupabaseClient {
    if (!this.adminClient) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        errorCode: 'SUPABASE_AUTH_NOT_CONFIGURED',
        message: 'خدمة المصادقة السحابية غير مهيأة في متغيرات بيئة الخادم',
      });
    }
    return this.adminClient;
  }

  private createEphemeralPublicClient(): SupabaseClient {
    const key = this.publishableKey ?? this.secretKey;
    if (!this.supabaseUrl || !key) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        errorCode: 'SUPABASE_AUTH_NOT_CONFIGURED',
        message: 'خدمة المصادقة السحابية غير مهيأة في متغيرات بيئة الخادم',
      });
    }
    return createClient(this.supabaseUrl, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }

  async verifyAccessToken(
    accessToken: string,
  ): Promise<VerifiedSupabaseTokenUser | null> {
    const client = this.requireAdminClient();
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user || !data.user.email) {
      return null;
    }
    return {
      authUserId: data.user.id,
      email: data.user.email.toLowerCase(),
    };
  }

  async createConfirmedAuthUser(params: {
    email: string;
    password: string;
    fullName: string;
  }): Promise<VerifiedSupabaseTokenUser> {
    const admin = this.requireAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email: params.email,
      password: params.password,
      email_confirm: true,
      user_metadata: { full_name: params.fullName },
    });

    if (error || !data.user) {
      const msg = error?.message?.toLowerCase() ?? '';
      if (
        msg.includes('already') ||
        msg.includes('registered') ||
        msg.includes('exists')
      ) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'EMAIL_ALREADY_REGISTERED',
          message: 'البريد الإلكتروني مسجل مسبقاً في النظام',
        });
      }
      throw new BadGatewayException({
        statusCode: 502,
        errorCode: 'AUTH_PROVIDER_CREATE_FAILED',
        message: 'تعذر إنشاء حساب المصادقة، يرجى المحاولة لاحقاً',
      });
    }

    return {
      authUserId: data.user.id,
      email: (data.user.email ?? params.email).toLowerCase(),
    };
  }

  async inviteAuthUser(params: {
    email: string;
    fullName: string;
    redirectTo?: string;
  }): Promise<VerifiedSupabaseTokenUser> {
    const admin = this.requireAdminClient();
    const { data, error } = await admin.auth.admin.inviteUserByEmail(
      params.email,
      {
        data: { full_name: params.fullName },
        redirectTo: params.redirectTo,
      },
    );

    if (error || !data.user) {
      const msg = error?.message?.toLowerCase() ?? '';
      if (
        msg.includes('already') ||
        msg.includes('registered') ||
        msg.includes('exists')
      ) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'EMAIL_ALREADY_REGISTERED',
          message: 'البريد الإلكتروني مسجل مسبقاً في النظام',
        });
      }
      throw new BadGatewayException({
        statusCode: 502,
        errorCode: 'AUTH_PROVIDER_INVITE_FAILED',
        message: 'تعذر إرسال دعوة الموظف عبر مزود المصادقة',
      });
    }

    return {
      authUserId: data.user.id,
      email: (data.user.email ?? params.email).toLowerCase(),
    };
  }

  async signInWithPassword(params: {
    email: string;
    password: string;
  }): Promise<SupabaseSignInResult | null> {
    const client = this.createEphemeralPublicClient();
    const { data, error } = await client.auth.signInWithPassword({
      email: params.email,
      password: params.password,
    });

    if (error || !data.session || !data.user) {
      return null;
    }

    return {
      authUser: {
        authUserId: data.user.id,
        email: (data.user.email ?? params.email).toLowerCase(),
      },
      session: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresIn: data.session.expires_in,
        expiresAt: data.session.expires_at ?? null,
        tokenType: data.session.token_type ?? 'bearer',
      },
    };
  }

  async refreshSession(
    refreshToken: string,
  ): Promise<SupabaseSignInResult | null> {
    const client = this.createEphemeralPublicClient();
    const { data, error } = await client.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (error || !data.session || !data.user) {
      return null;
    }

    return {
      authUser: {
        authUserId: data.user.id,
        email: (data.user.email ?? '').toLowerCase(),
      },
      session: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresIn: data.session.expires_in,
        expiresAt: data.session.expires_at ?? null,
        tokenType: data.session.token_type ?? 'bearer',
      },
    };
  }

  async sendPasswordResetEmail(params: {
    email: string;
    redirectTo: string;
  }): Promise<void> {
    const client = this.createEphemeralPublicClient();
    // نتجاهل أخطاء عدم وجود البريد عمداً لمنع كشف الحسابات المسجلة (Email Enumeration)
    await client.auth
      .resetPasswordForEmail(params.email, {
        redirectTo: params.redirectTo,
      })
      .catch(() => undefined);
  }

  async updateUserPassword(
    authUserId: string,
    newPassword: string,
  ): Promise<void> {
    const admin = this.requireAdminClient();
    const { error } = await admin.auth.admin.updateUserById(authUserId, {
      password: newPassword,
    });
    if (error) {
      throw new UnauthorizedException({
        statusCode: 401,
        errorCode: 'PASSWORD_RESET_FAILED',
        message: 'تعذر تحديث كلمة المرور، قد يكون رمز الاستعادة منتهي الصلاحية',
      });
    }
  }

  async signOutAccessToken(accessToken: string): Promise<void> {
    const admin = this.requireAdminClient();
    await admin.auth.admin.signOut(accessToken, 'local').catch(() => undefined);
  }

  async deleteAuthUser(authUserId: string): Promise<void> {
    if (!this.adminClient) return;
    await this.adminClient.auth.admin.deleteUser(authUserId).catch(() => undefined);
  }
}
