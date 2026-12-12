import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assertCleanPreDeploymentSnapshot,
  assertDeploymentConfirmationInput,
  buildDeploymentSummaryMarkdown,
  type DatabaseReadOnlySnapshot,
  discoverAndValidateLocalMigrations,
  EXPECTED_MIGRATION_VERSIONS,
  EXPECTED_PHASE2_MIGRATIONS,
  EXPECTED_PUBLIC_FUNCTIONS,
  EXPECTED_PUBLIC_TABLES,
  parseSupabaseDryRunOutput,
  type PostDeploymentCatalogAudit,
  scrubSensitiveConnectionText,
  validateDryRunPreflightResult,
  validatePostDeploymentCatalogAudit,
} from './migration-preflight-parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_MIGRATIONS_DIR = path.resolve(
  __dirname,
  '../../../supabase/migrations',
);

const EMPTY_REMOTE_SNAPSHOT: DatabaseReadOnlySnapshot = {
  selectOne: 1,
  server_version: '17.12',
  database_name: 'postgres',
  connected_role: 'postgres',
  public_tables: 0,
  public_enums: 0,
  has_schema_migrations: false,
  appliedMigrations: 0,
};

const REPRESENTATIVE_CLI_360_STDERR = [
  'Target: custom Postgres (aws-0-region.pooler.supabase.com:5432)',
  'DRY RUN: migrations will *not* be pushed to the database.',
  'Skipping migration .gitkeep... (file name must match pattern "<timestamp>_name.sql")',
  'Would push these migrations:',
  ' • 20261212000100_extensions_and_enums.sql',
  ' • 20261212000200_core_tables.sql',
  ' • 20261212000300_indexes_and_triggers.sql',
  ' • 20261212000400_atomic_functions.sql',
  ' • 20261212000500_rls_and_grants.sql',
  '',
].join('\n');

describe('Supabase CLI 3.6.0 migration preflight output parser', () => {
  it('يستخرج ملفات الترحيل الخمسة من stderr في الوضع النصي الافتراضي لـ GitHub Actions (حيث يحوي stdout رسالة الانتهاء فقط)', () => {
    const parsed = parseSupabaseDryRunOutput({
      stdout: 'Finished supabase db push.\n',
      stderr: REPRESENTATIVE_CLI_360_STDERR,
      exitCode: 0,
    });

    expect(parsed.detectedFormat).toBe('plain-text');
    expect(parsed.sourceStream).toBe('stderr');
    expect(parsed.dryRunConfirmed).toBe(true);
    expect(parsed.targetPort).toBe(5432);
    expect(parsed.seeds).toEqual([]);
    expect(parsed.migrations).toEqual([...EXPECTED_PHASE2_MIGRATIONS]);
  });

  it('يستخرج ملفات الترحيل الخمسة من صيغة JSON المهيكلة (--output-format=json) مع مصفوفة أسماء ملفات', () => {
    const stdoutJson =
      JSON.stringify({
        upToDate: false,
        dryRun: true,
        migrations: [...EXPECTED_PHASE2_MIGRATIONS],
        seeds: [],
        roles: [],
        message: 'Finished supabase db push.',
        target: {
          kind: 'db-url',
          host: 'aws-0-region.pooler.supabase.com',
          port: 5432,
        },
      }) + '\n';

    const parsed = parseSupabaseDryRunOutput({
      stdout: stdoutJson,
      stderr: REPRESENTATIVE_CLI_360_STDERR,
      exitCode: 0,
    });

    expect(parsed.detectedFormat).toBe('json-strings');
    expect(parsed.sourceStream).toBe('stdout');
    expect(parsed.dryRunConfirmed).toBe(true);
    expect(parsed.targetPort).toBe(5432);
    expect(parsed.seeds).toEqual([]);
    expect(parsed.migrations).toEqual([...EXPECTED_PHASE2_MIGRATIONS]);
  });

  it('يدعم صيغة JSON التي تحتوي على كائنات ترحيل (migration objects)', () => {
    const stdoutJsonObjects = JSON.stringify({
      upToDate: false,
      dryRun: true,
      migrations: [
        { filename: '20261212000100_extensions_and_enums.sql' },
        { path: 'supabase/migrations/20261212000200_core_tables.sql' },
        { version: '20261212000300', name: 'indexes_and_triggers' },
        { name: '20261212000400_atomic_functions.sql' },
        { file: '20261212000500_rls_and_grants.sql' },
      ],
      seeds: [],
      target: { kind: 'db-url', port: 5432 },
    });

    const parsed = parseSupabaseDryRunOutput({
      stdout: stdoutJsonObjects,
      stderr: '',
      exitCode: 0,
    });

    expect(parsed.detectedFormat).toBe('json-objects');
    expect(parsed.migrations).toEqual([...EXPECTED_PHASE2_MIGRATIONS]);
  });

  it('يرفض بشكل صارم اعتبار قائمة الترحيلات الفارغة [] نجاحاً في الفحص التمهيدي', () => {
    const emptyParsed = parseSupabaseDryRunOutput({
      stdout: 'Finished supabase db push.\n',
      stderr: '',
      exitCode: 0,
    });

    expect(emptyParsed.migrations).toEqual([]);
    expect(() =>
      validateDryRunPreflightResult({
        parsedDryRun: emptyParsed,
        localMigrations: EXPECTED_PHASE2_MIGRATIONS,
        expectedProjectRef: 'lhhcjkkjsbqvtzgekcay',
        configuredUsername: 'postgres.lhhcjkkjsbqvtzgekcay',
        configuredHostname: 'aws-0-eu-west-1.pooler.supabase.com',
        configuredPort: 5432,
        preSnapshot: EMPTY_REMOTE_SNAPSHOT,
        postSnapshot: EMPTY_REMOTE_SNAPSHOT,
      }),
    ).toThrow(/Empty migration list is never treated as success/);
  });

  it('يتحقق من ملفات الترحيل المحلية الخمسة الفعلية في supabase/migrations/ ويقبل نتيجة الفحص الكاملة السليمة', () => {
    const localMigrations =
      discoverAndValidateLocalMigrations(REPO_MIGRATIONS_DIR);
    expect(localMigrations).toEqual([...EXPECTED_PHASE2_MIGRATIONS]);

    const parsed = parseSupabaseDryRunOutput({
      stdout: 'Finished supabase db push.\n',
      stderr: REPRESENTATIVE_CLI_360_STDERR,
      exitCode: 0,
    });

    expect(() =>
      validateDryRunPreflightResult({
        parsedDryRun: parsed,
        localMigrations,
        expectedProjectRef: 'lhhcjkkjsbqvtzgekcay',
        configuredUsername: 'postgres.lhhcjkkjsbqvtzgekcay',
        configuredHostname: 'aws-0-eu-west-1.pooler.supabase.com',
        configuredPort: 5432,
        preSnapshot: EMPTY_REMOTE_SNAPSHOT,
        postSnapshot: EMPTY_REMOTE_SNAPSHOT,
      }),
    ).not.toThrow();
  });

  it('يرفض أي محاولة تمرير بذور (seeds) أو منفذ 6543 أو عدم تطابق المشروع أو تغيّر لقطة القاعدة', () => {
    const parsedWithSeed = parseSupabaseDryRunOutput({
      stdout: JSON.stringify({
        dryRun: true,
        migrations: [...EXPECTED_PHASE2_MIGRATIONS],
        seeds: ['01_synthetic_60day_restaurant_seed.sql'],
        target: { port: 5432 },
      }),
      stderr: '',
      exitCode: 0,
    });

    expect(() =>
      validateDryRunPreflightResult({
        parsedDryRun: parsedWithSeed,
        localMigrations: EXPECTED_PHASE2_MIGRATIONS,
        expectedProjectRef: 'lhhcjkkjsbqvtzgekcay',
        configuredUsername: 'postgres.lhhcjkkjsbqvtzgekcay',
        configuredHostname: 'aws-0-eu-west-1.pooler.supabase.com',
        configuredPort: 5432,
        preSnapshot: EMPTY_REMOTE_SNAPSHOT,
        postSnapshot: EMPTY_REMOTE_SNAPSHOT,
      }),
    ).toThrow(/seed/);

    const validParsed = parseSupabaseDryRunOutput({
      stdout: 'Finished supabase db push.\n',
      stderr: REPRESENTATIVE_CLI_360_STDERR,
      exitCode: 0,
    });

    expect(() =>
      validateDryRunPreflightResult({
        parsedDryRun: validParsed,
        localMigrations: EXPECTED_PHASE2_MIGRATIONS,
        expectedProjectRef: 'lhhcjkkjsbqvtzgekcay',
        configuredUsername: 'postgres.wrongprojectref',
        configuredHostname: 'aws-0-eu-west-1.pooler.supabase.com',
        configuredPort: 5432,
        preSnapshot: EMPTY_REMOTE_SNAPSHOT,
        postSnapshot: EMPTY_REMOTE_SNAPSHOT,
      }),
    ).toThrow(/Target project identity mismatch/);

    expect(() =>
      validateDryRunPreflightResult({
        parsedDryRun: validParsed,
        localMigrations: EXPECTED_PHASE2_MIGRATIONS,
        expectedProjectRef: 'lhhcjkkjsbqvtzgekcay',
        configuredUsername: 'postgres.lhhcjkkjsbqvtzgekcay',
        configuredHostname: 'aws-0-eu-west-1.pooler.supabase.com',
        configuredPort: 5432,
        preSnapshot: EMPTY_REMOTE_SNAPSHOT,
        postSnapshot: { ...EMPTY_REMOTE_SNAPSHOT, public_tables: 1 },
      }),
    ).toThrow(/immutability check failed/);
  });

  it('ينقي النصوص التشخيصية من روابط الاتصال وكلمات المرور وعناوين المضيفين وعناوين IP', () => {
    const dirty =
      'Error connecting to postgresql://postgres.ref:MyS3cr3t%40Pass@aws-0-eu-west-1.pooler.supabase.com:5432/postgres (34.241.16.247) raw=MyS3cr3t@Pass';
    const clean = scrubSensitiveConnectionText(dirty, [
      'MyS3cr3t%40Pass',
      'MyS3cr3t@Pass',
    ]);
    expect(clean).not.toContain('MyS3cr3t');
    expect(clean).not.toContain('pooler.supabase.com');
    expect(clean).not.toContain('34.241.16.247');
  });

  it('يتحقق من مدخل التأكيد الصريح confirm_project_ref ونظافة القاعدة قبل النشر', () => {
    expect(() =>
      assertDeploymentConfirmationInput('lhhcjkkjsbqvtzgekcay', 'lhhcjkkjsbqvtzgekcay'),
    ).not.toThrow();

    expect(() =>
      assertDeploymentConfirmationInput('wrong-ref', 'lhhcjkkjsbqvtzgekcay'),
    ).toThrow(/Explicit confirmation mismatch/);

    expect(() =>
      assertCleanPreDeploymentSnapshot({
        ...EMPTY_REMOTE_SNAPSHOT,
        public_functions: 0,
        public_policies: 0,
      }),
    ).not.toThrow();

    expect(() =>
      assertCleanPreDeploymentSnapshot({
        ...EMPTY_REMOTE_SNAPSHOT,
        public_tables: 2,
      }),
    ).toThrow(/Aborting deployment/);
  });

  it('يتحقق من مطابقة كائنات المخطط بعد النشر (27 جدولاً، 33 ENUM، 61 سياسة، 5 ترحيلات، 0 صفوف بذر) ويبني ملخص Markdown', () => {
    const validAudit: PostDeploymentCatalogAudit = {
      serverVersion: '17.12',
      databaseName: 'postgres',
      tableNames: [...EXPECTED_PUBLIC_TABLES],
      rlsEnabledTableCount: 27,
      enumCount: 33,
      rlsPolicyCount: 61,
      migrationVersions: [...EXPECTED_MIGRATION_VERSIONS],
      functionNames: [...EXPECTED_PUBLIC_FUNCTIONS],
      mutableSearchPathFunctionCount: 0,
      explicitOperationalIndexCount: 40,
      totalPublicIndexCount: 83,
      gistExclusionConstraintNames: [
        'excl_reservations_no_table_overlap',
        'excl_shifts_no_employee_overlap',
      ],
      foreignKeyCount: 57,
      extensionsInExtensionsSchema: ['btree_gist', 'pgcrypto'],
      extensionsInPublicCount: 0,
      totalRowsAcrossAllPublicTables: 0,
    };

    expect(() => validatePostDeploymentCatalogAudit(validAudit)).not.toThrow();

    expect(() =>
      validatePostDeploymentCatalogAudit({
        ...validAudit,
        enumCount: 32,
      }),
    ).toThrow(/ENUM count mismatch/);

    expect(() =>
      validatePostDeploymentCatalogAudit({
        ...validAudit,
        totalRowsAcrossAllPublicTables: 10,
      }),
    ).toThrow(/unexpected seed data/);

    const summaryMd = buildDeploymentSummaryMarkdown({
      projectRef: 'lhhcjkkjsbqvtzgekcay',
      cliVersion: '3.6.0',
      audit: validAudit,
    });
    expect(summaryMd).toContain('33');
    expect(summaryMd).toContain('61');
    expect(summaryMd).toContain('27/27');
  });
});
