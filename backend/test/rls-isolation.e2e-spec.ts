import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DatabaseSslMode } from '../src/config/configuration.js';
import {
  DatabaseService,
  resolvePgConnection,
} from '../src/database/database.module.js';
import { PgUsersRepository } from '../src/users/users.repository.js';

function readEnvFileVar(key: string): string | null {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), 'backend/.env'),
    path.resolve(process.cwd(), '../.env'),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      if (k === key) {
        const val = trimmed
          .slice(eq + 1)
          .trim()
          .replace(/^['"]|['"]$/g, '');
        if (val.length > 0) return val;
      }
    }
  }
  return null;
}

const liveDatabaseUrl =
  (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) ||
  readEnvFileVar('DATABASE_URL');

const liveSslMode = ((process.env.DATABASE_SSL &&
  process.env.DATABASE_SSL.trim()) ||
  readEnvFileVar('DATABASE_SSL') ||
  'auto') as DatabaseSslMode;

describe.skipIf(!liveDatabaseUrl)(
  'Live PostgreSQL / Supabase RLS & Cross-User Data Isolation (Transaction Rollback)',
  () => {
    let pool: pg.Pool;

    beforeAll(() => {
      const resolved = resolvePgConnection(liveDatabaseUrl!, liveSslMode);
      pool = new pg.Pool({
        connectionString: resolved.connectionString,
        ssl: resolved.ssl,
        max: 2,
        connectionTimeoutMillis: 15_000,
      });
    });

    afterAll(async () => {
      if (pool) {
        await pool.end();
      }
    });

    it('يفرض عزل البيانات بين المستخدمين ومنع تصعيد الصلاحيات عبر سياسات RLS للأدوار الستة كافة', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const ids = {
          customerA: randomUUID(),
          customerB: randomUUID(),
          lockedCustomer: randomUUID(),
          receptionist: randomUUID(),
          kitchen: randomUUID(),
          inventory: randomUUID(),
          manager: randomUUID(),
          owner: randomUUID(),
          ingredient: randomUUID(),
        };

        // إنشاء الحسابات التجريبية المؤقتة داخل المعاملة فقط (تُتراجع بالكامل عبر ROLLBACK)
        await client.query(
          `
            INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status)
            VALUES
              ($1, $1, 'rls_cust_a@test.local', 'زبون أ', 'customer', 'active'),
              ($2, $2, 'rls_cust_b@test.local', 'زبون ب', 'customer', 'active'),
              ($3, $3, 'rls_locked@test.local', 'زبون مقفول', 'customer', 'locked'),
              ($4, $4, 'rls_rec@test.local', 'موظف استقبال', 'receptionist', 'active'),
              ($5, $5, 'rls_kit@test.local', 'طاقم مطبخ', 'kitchen_staff', 'active'),
              ($6, $6, 'rls_inv@test.local', 'مسؤول مخزون', 'inventory_officer', 'active'),
              ($7, $7, 'rls_mgr@test.local', 'مدير مطعم', 'manager', 'active'),
              ($8, $8, 'rls_own@test.local', 'مالك مطعم', 'owner', 'active')
          `,
          [
            ids.customerA,
            ids.customerB,
            ids.lockedCustomer,
            ids.receptionist,
            ids.kitchen,
            ids.inventory,
            ids.manager,
            ids.owner,
          ],
        );

        await client.query(
          `
            INSERT INTO public.customer_profiles (user_id, loyalty_points)
            VALUES ($1, 120), ($2, 350)
          `,
          [ids.customerA, ids.customerB],
        );

        await client.query(
          `
            INSERT INTO public.employees (user_id, employee_code, job_title, department)
            VALUES
              ($1, $5, 'استقبال', 'front_desk'),
              ($2, $6, 'طاهٍ', 'kitchen'),
              ($3, $7, 'أمين مستودع', 'inventory'),
              ($4, $8, 'مدير', 'management')
          `,
          [
            ids.receptionist,
            ids.kitchen,
            ids.inventory,
            ids.manager,
            `RLS-REC-${ids.receptionist.slice(0, 6)}`,
            `RLS-KIT-${ids.kitchen.slice(0, 6)}`,
            `RLS-INV-${ids.inventory.slice(0, 6)}`,
            `RLS-MGR-${ids.manager.slice(0, 6)}`,
          ],
        );

        await client.query(
          `
            INSERT INTO public.ingredients (id, code, name_ar, unit)
            VALUES ($1, $2, 'مكون اختبار RLS', 'kg')
          `,
          [ids.ingredient, `ING-RLS-${ids.ingredient.slice(0, 6)}`],
        );

        await client.query(
          `
            INSERT INTO public.inventory_stock (ingredient_id, on_hand_qty, reserved_qty, min_threshold, critical_threshold, target_par_level)
            VALUES ($1, 25, 0, 5, 2, 30)
          `,
          [ids.ingredient],
        );

        const switchJwtActor = async (subUuid: string) => {
          await client.query('SET LOCAL ROLE authenticated');
          await client.query(
            `SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated')::text, true)`,
            [subUuid],
          );
          await client.query(
            `SELECT set_config('request.jwt.claim.sub', $1::text, true)`,
            [subUuid],
          );
        };

        const allTestUserIds = [
          ids.customerA,
          ids.customerB,
          ids.lockedCustomer,
          ids.receptionist,
          ids.kitchen,
          ids.inventory,
          ids.manager,
          ids.owner,
        ];

        // 1) الزبون A يرى صفه فقط في users و customer_profiles، ولا يرى الزبون B أو الموظفين أو المخزون
        await switchJwtActor(ids.customerA);

        const custAUsers = await client.query<{ id: string }>(
          `SELECT id FROM public.users WHERE id = ANY($1::uuid[])`,
          [allTestUserIds],
        );
        expect(custAUsers.rows.map((r) => r.id)).toEqual([ids.customerA]);

        const custAProfiles = await client.query<{ user_id: string }>(
          `SELECT user_id FROM public.customer_profiles WHERE user_id = ANY($1::uuid[])`,
          [[ids.customerA, ids.customerB]],
        );
        expect(custAProfiles.rows.map((r) => r.user_id)).toEqual([
          ids.customerA,
        ]);

        const custAStock = await client.query(
          `SELECT ingredient_id FROM public.inventory_stock WHERE ingredient_id = $1`,
          [ids.ingredient],
        );
        expect(custAStock.rowCount).toBe(0);

        const custAEmployees = await client.query(
          `SELECT user_id FROM public.employees WHERE user_id = ANY($1::uuid[])`,
          [allTestUserIds],
        );
        expect(custAEmployees.rowCount).toBe(0);

        // 2) منع تصعيد الصلاحيات الذاتي على مستوى PostgreSQL Trigger / RLS
        await client.query('SAVEPOINT sp_role_escalate');
        await expect(
          client.query(`UPDATE public.users SET role = 'owner' WHERE id = $1`, [
            ids.customerA,
          ]),
        ).rejects.toThrow(/PRIVILEGE_ESCALATION_BLOCKED|row-level security/i);
        await client.query('ROLLBACK TO SAVEPOINT sp_role_escalate');

        await client.query('SAVEPOINT sp_loyalty_escalate');
        await expect(
          client.query(
            `UPDATE public.customer_profiles SET loyalty_points = 99999 WHERE user_id = $1`,
            [ids.customerA],
          ),
        ).rejects.toThrow(/PRIVILEGE_ESCALATION_BLOCKED/i);
        await client.query('ROLLBACK TO SAVEPOINT sp_loyalty_escalate');

        // 3) الحساب المقفول لا يرى حتى بياناته المحمية عبر current_app_user_id()
        await switchJwtActor(ids.lockedCustomer);
        const lockedVisible = await client.query(
          `SELECT id FROM public.users WHERE id = $1`,
          [ids.lockedCustomer],
        );
        expect(lockedVisible.rowCount).toBe(0);

        // 4) موظف الاستقبال يرى الزبائن ونفسه في users، لكن لا يرى سجلات الموظفين الآخرين ولا المخزون
        await switchJwtActor(ids.receptionist);
        const recVisibleUsers = await client.query<{
          id: string;
          role: string;
        }>(`SELECT id, role FROM public.users WHERE id = ANY($1::uuid[])`, [
          allTestUserIds,
        ]);
        const recRoles = new Set(recVisibleUsers.rows.map((r) => r.role));
        expect(recRoles.has('customer')).toBe(true);
        expect(recRoles.has('owner')).toBe(false);
        expect(recRoles.has('kitchen_staff')).toBe(false);

        const recEmployees = await client.query<{ user_id: string }>(
          `SELECT user_id FROM public.employees WHERE user_id = ANY($1::uuid[])`,
          [allTestUserIds],
        );
        expect(recEmployees.rows.map((r) => r.user_id)).toEqual([
          ids.receptionist,
        ]);

        // 5) طاقم المطبخ ومسؤول المخزون يملكان قراءة inventory_stock دون كشف ملفات الزبائن
        for (const staffId of [ids.kitchen, ids.inventory]) {
          await switchJwtActor(staffId);
          const stockRes = await client.query(
            `SELECT ingredient_id FROM public.inventory_stock WHERE ingredient_id = $1`,
            [ids.ingredient],
          );
          expect(stockRes.rowCount).toBe(1);

          const custProfilesVisible = await client.query(
            `SELECT user_id FROM public.customer_profiles WHERE user_id = ANY($1::uuid[])`,
            [[ids.customerA, ids.customerB]],
          );
          expect(custProfilesVisible.rowCount).toBe(0);
        }

        // 6) المدير والمالك يملكان رؤية شاملة للحسابات الـ 8
        for (const adminId of [ids.manager, ids.owner]) {
          await switchJwtActor(adminId);
          const adminVisible = await client.query(
            `SELECT id FROM public.users WHERE id = ANY($1::uuid[])`,
            [allTestUserIds],
          );
          expect(adminVisible.rowCount).toBe(allTestUserIds.length);
        }
      } finally {
        await client.query('ROLLBACK').catch(() => undefined);
        client.release();
      }
    }, 30_000);

    it('يتحقق حياً من تكامل Supabase Auth السحابي (إنشاء حساب، مصادقة JWT، تحديث جلسة، وتنظيف فوري)', async () => {
      const supabaseUrl =
        (process.env.SUPABASE_URL && process.env.SUPABASE_URL.trim()) ||
        readEnvFileVar('SUPABASE_URL');
      const publishableKey =
        (process.env.SUPABASE_PUBLISHABLE_KEY &&
          process.env.SUPABASE_PUBLISHABLE_KEY.trim()) ||
        readEnvFileVar('SUPABASE_PUBLISHABLE_KEY');
      const secretKey =
        (process.env.SUPABASE_SECRET_KEY &&
          process.env.SUPABASE_SECRET_KEY.trim()) ||
        readEnvFileVar('SUPABASE_SECRET_KEY');

      if (!supabaseUrl || !publishableKey || !secretKey) {
        return;
      }

      const adminClient = createClient(supabaseUrl, secretKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
      const publicClient = createClient(supabaseUrl, publishableKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });

      const dbService = new DatabaseService(pool, adminClient);
      const repo = new PgUsersRepository(dbService);
      const uniqueTag = randomUUID().slice(0, 10);
      const testEmail = `e2e.phase3.${uniqueTag}@example.com`;
      const testPassword = `SafePass_${uniqueTag}9A`;

      let createdAuthUserId: string | null = null;
      let createdDbUserId: string | null = null;

      try {
        const { data: createdAuth, error: createErr } =
          await adminClient.auth.admin.createUser({
            email: testEmail,
            password: testPassword,
            email_confirm: true,
            user_metadata: { full_name: 'اختبار مصادقة سحابي' },
          });
        expect(createErr).toBeNull();
        expect(createdAuth.user?.id).toBeTruthy();
        createdAuthUserId = createdAuth.user!.id;

        const dbCustomer = await repo.createCustomerWithProfile({
          authUserId: createdAuthUserId,
          email: testEmail,
          fullName: 'اختبار مصادقة سحابي',
          phone: null,
          preferredLanguage: 'ar',
          defaultSeatingZone: 'indoor',
          dietaryPreferences: ['مشاوي'],
          allergies: [],
        });
        createdDbUserId = dbCustomer.id;
        expect(dbCustomer.role).toBe('customer');

        // تسجيل الدخول الفعلي واستلام JWT حقيقي من Supabase Auth
        const { data: signInData, error: signInErr } =
          await publicClient.auth.signInWithPassword({
            email: testEmail,
            password: testPassword,
          });
        expect(signInErr).toBeNull();
        expect(signInData.session?.access_token).toBeTruthy();

        // التحقق الخادمي من صحة توكن JWT الحقيقي
        const { data: verifiedData, error: verifyErr } =
          await adminClient.auth.getUser(signInData.session!.access_token);
        expect(verifyErr).toBeNull();
        expect(verifiedData.user?.id).toBe(createdAuthUserId);

        // تجديد الجلسة عبر refresh_token حقيقي
        const { data: refreshedData, error: refreshErr } =
          await publicClient.auth.refreshSession({
            refresh_token: signInData.session!.refresh_token,
          });
        expect(refreshErr).toBeNull();
        expect(refreshedData.session?.access_token).toBeTruthy();

        // التحقق من قفل الحساب في PostgreSQL بعد 5 محاولات خاطئة
        for (let attempt = 1; attempt <= 5; attempt++) {
          const afterFail = await repo.recordFailedLoginAttempt(
            createdDbUserId,
            5,
            15,
          );
          if (attempt < 5) {
            expect(afterFail.accountStatus).toBe('active');
          } else {
            expect(afterFail.accountStatus).toBe('locked');
            expect(afterFail.lockedUntil).toBeTruthy();
          }
        }

        const unlocked = await repo.clearTemporaryLockout(createdDbUserId);
        expect(unlocked.accountStatus).toBe('active');
        expect(unlocked.failedLoginAttempts).toBe(0);
      } finally {
        if (createdDbUserId) {
          await pool
            .query(`DELETE FROM public.users WHERE id = $1`, [createdDbUserId])
            .catch(() => undefined);
        }
        if (createdAuthUserId) {
          await adminClient.auth.admin
            .deleteUser(createdAuthUserId)
            .catch(() => undefined);
        }
      }
    }, 45_000);
  },
);
