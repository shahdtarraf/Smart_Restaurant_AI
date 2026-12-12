import fs from 'node:fs';
import path from 'node:path';

export const EXPECTED_PHASE2_MIGRATIONS = [
  '20261212000100_extensions_and_enums.sql',
  '20261212000200_core_tables.sql',
  '20261212000300_indexes_and_triggers.sql',
  '20261212000400_atomic_functions.sql',
  '20261212000500_rls_and_grants.sql',
] as const;

const MIGRATION_FILENAME_REGEX = /^(\d{14})_[a-z0-9_]+\.sql$/;
const MIGRATION_TOKEN_IN_LINE_REGEX = /\b(\d{14}_[a-z0-9_]+\.sql)\b/;

export type DetectedCliFormat =
  | 'json-strings'
  | 'json-objects'
  | 'plain-text'
  | 'unrecognized';

export type OutputStreamSource = 'stdout' | 'stderr' | 'none';

export interface ParsedDryRunOutput {
  detectedFormat: DetectedCliFormat;
  sourceStream: OutputStreamSource;
  dryRunConfirmed: boolean;
  upToDate: boolean | null;
  migrations: string[];
  seeds: string[];
  targetPort: number | null;
  stdoutBytes: number;
  stderrBytes: number;
}

export interface DatabaseReadOnlySnapshot {
  selectOne: number;
  server_version: string;
  database_name: string;
  connected_role: string;
  public_tables: number;
  public_enums: number;
  has_schema_migrations: boolean;
  appliedMigrations: number;
}

export interface ValidatePreflightParams {
  parsedDryRun: ParsedDryRunOutput;
  localMigrations: readonly string[];
  expectedMigrations?: readonly string[];
  expectedProjectRef: string;
  configuredUsername: string;
  configuredHostname: string;
  configuredPort: number;
  preSnapshot: DatabaseReadOnlySnapshot;
  postSnapshot: DatabaseReadOnlySnapshot;
}

/**
 * ينقي أي نص تشخيصي من روابط الاتصال وكلمات المرور وعناوين المضيفين وعناوين IP.
 */
export function scrubSensitiveConnectionText(
  text: string | null | undefined,
  extraSecrets: readonly string[] = [],
): string {
  if (!text) return '';
  let scrubbed = String(text);
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 4) {
      scrubbed = scrubbed.split(secret).join('[REDACTED_SECRET]');
    }
  }
  return scrubbed
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, '[REDACTED_URL]')
    .replace(/:([^:@\s/]+)@/g, ':[REDACTED_PASSWORD]@')
    .replace(/[a-z0-9-]+\.(?:pooler\.supabase\.com|supabase\.co)/gi, '[REDACTED_SUPABASE_HOST]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[REDACTED_IP]');
}

/**
 * يفحص ملفات الترحيل المحلية في supabase/migrations/ ويتحقق من عددها وترتيبها الزمني وتطابقها.
 */
export function discoverAndValidateLocalMigrations(
  migrationsDir: string,
  expectedMigrations: readonly string[] = EXPECTED_PHASE2_MIGRATIONS,
): string[] {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Local migrations directory does not exist: ${migrationsDir}`);
  }

  const entries = fs.readdirSync(migrationsDir, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort();

  if (sqlFiles.length === 0) {
    throw new Error('No SQL migration files found in local supabase/migrations directory');
  }

  assertStrictlyOrderedMigrationFilenames(sqlFiles, 'local supabase/migrations');

  const matchesExpected =
    sqlFiles.length === expectedMigrations.length &&
    expectedMigrations.every((expected, idx) => sqlFiles[idx] === expected);

  if (!matchesExpected) {
    throw new Error(
      `Local migration files mismatch. Expected ${JSON.stringify(expectedMigrations)}, found ${JSON.stringify(sqlFiles)}`,
    );
  }

  return sqlFiles;
}

/**
 * يتحقق من صيغة أسماء ملفات الترحيل وترتيب طوابعها الزمنية تصاعدياً بدون تكرار.
 */
export function assertStrictlyOrderedMigrationFilenames(
  filenames: readonly string[],
  contextLabel: string,
): void {
  if (filenames.length === 0) {
    throw new Error(`Empty migration list is not valid (${contextLabel})`);
  }

  let previousTimestamp = '';
  for (const filename of filenames) {
    const match = MIGRATION_FILENAME_REGEX.exec(filename);
    if (!match) {
      throw new Error(`Invalid migration filename format in ${contextLabel}: "${filename}"`);
    }
    const timestamp = match[1];
    if (previousTimestamp !== '' && timestamp <= previousTimestamp) {
      throw new Error(
        `Migrations in ${contextLabel} are not in strictly ascending timestamp order: "${previousTimestamp}" -> "${timestamp}"`,
      );
    }
    previousTimestamp = timestamp;
  }
}

function normalizeMigrationEntry(entry: unknown): string | null {
  if (typeof entry === 'string') {
    const base = path.posix.basename(entry.replace(/\\/g, '/').trim());
    return MIGRATION_FILENAME_REGEX.test(base) ? base : null;
  }
  if (entry && typeof entry === 'object') {
    const rec = entry as Record<string, unknown>;
    for (const key of ['filename', 'file', 'path', 'name']) {
      const candidate = rec[key];
      if (typeof candidate === 'string') {
        const base = path.posix.basename(candidate.replace(/\\/g, '/').trim());
        if (MIGRATION_FILENAME_REGEX.test(base)) {
          return base;
        }
      }
    }
    if (typeof rec.version === 'string' && typeof rec.name === 'string') {
      const combined = `${rec.version.trim()}_${rec.name.trim().replace(/\.sql$/i, '')}.sql`;
      if (MIGRATION_FILENAME_REGEX.test(combined)) {
        return combined;
      }
    }
  }
  return null;
}

interface JsonParseAttempt {
  format: 'json-strings' | 'json-objects';
  dryRunConfirmed: boolean;
  upToDate: boolean | null;
  migrations: string[];
  seeds: string[];
  targetPort: number | null;
}

function tryExtractJsonDryRun(streamText: string): JsonParseAttempt | null {
  if (!streamText || !streamText.trim()) return null;

  const candidateObjects: Record<string, unknown>[] = [];
  const trimmedWhole = streamText.trim();
  if (trimmedWhole.startsWith('{') && trimmedWhole.endsWith('}')) {
    try {
      const wholeObj = JSON.parse(trimmedWhole) as unknown;
      if (wholeObj && typeof wholeObj === 'object' && !Array.isArray(wholeObj)) {
        candidateObjects.push(wholeObj as Record<string, unknown>);
      }
    } catch {
      // قد يكون NDJSON متعدد الأسطر
    }
  }

  for (const rawLine of streamText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('{') || !line.endsWith('}')) continue;
    try {
      const obj = JSON.parse(line) as unknown;
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        candidateObjects.push(obj as Record<string, unknown>);
      }
    } catch {
      // تجاهل الأسطر غير الصالحة كـ JSON
    }
  }

  for (let i = candidateObjects.length - 1; i >= 0; i -= 1) {
    const obj = candidateObjects[i];
    if (!('migrations' in obj) && !('dryRun' in obj) && !('upToDate' in obj)) {
      continue;
    }

    if (obj.dryRun === false) {
      throw new Error('Safety violation: Supabase CLI output reported dryRun=false');
    }

    const rawMigrations = Array.isArray(obj.migrations) ? obj.migrations : [];
    const hasObjectEntries = rawMigrations.some(
      (item) => item !== null && typeof item === 'object',
    );
    const migrations: string[] = [];
    for (const item of rawMigrations) {
      const normalized = normalizeMigrationEntry(item);
      if (!normalized) {
        throw new Error('Unrecognized migration entry inside Supabase CLI JSON output');
      }
      migrations.push(normalized);
    }

    const rawSeeds = Array.isArray(obj.seeds) ? obj.seeds : [];
    const seeds = rawSeeds.map((s) =>
      typeof s === 'string' ? s : JSON.stringify(s),
    );

    let targetPort: number | null = null;
    if (obj.target && typeof obj.target === 'object') {
      const portVal = (obj.target as Record<string, unknown>).port;
      if (typeof portVal === 'number' && Number.isInteger(portVal)) {
        targetPort = portVal;
      } else if (typeof portVal === 'string' && /^\d+$/.test(portVal)) {
        targetPort = Number(portVal);
      }
    }

    return {
      format: hasObjectEntries ? 'json-objects' : 'json-strings',
      dryRunConfirmed: obj.dryRun === true,
      upToDate: typeof obj.upToDate === 'boolean' ? obj.upToDate : null,
      migrations,
      seeds,
      targetPort,
    };
  }

  return null;
}

interface TextParseAttempt {
  dryRunConfirmed: boolean;
  upToDate: boolean | null;
  migrations: string[];
  seeds: string[];
  targetPort: number | null;
}

function tryExtractPlainTextDryRun(streamText: string): TextParseAttempt | null {
  if (!streamText || !streamText.trim()) return null;

  const lines = streamText.split(/\r?\n/);
  const hasDryRunBanner = /DRY RUN:\s*migrations will \*?not\*? be pushed/i.test(streamText);
  const hasWouldPushHeader = /Would push these migrations:/i.test(streamText);
  const hasUpToDateMsg = /Remote database is up to date/i.test(streamText);

  if (
    !hasDryRunBanner &&
    !hasWouldPushHeader &&
    /Applying migration\s+\d{14}_/i.test(streamText)
  ) {
    throw new Error(
      'Safety violation: CLI output indicates live migration application without DRY RUN banner',
    );
  }

  const migrations: string[] = [];
  const seeds: string[] = [];
  let targetPort: number | null = null;

  const targetPortMatch = /Target:\s*[^\r\n]*:(\d{2,5})\)?/i.exec(streamText);
  if (targetPortMatch) {
    targetPort = Number(targetPortMatch[1]);
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // تجاهل رسائل تخطي الملفات غير المطابقة مثل .gitkeep
    if (/^Skipping migration\b/i.test(line)) {
      continue;
    }

    if (/\b(?:Seeding|Would seed)\b/i.test(line)) {
      seeds.push(line);
      continue;
    }

    // التقط الأسطر النقطية في Supabase CLI v3.6.0 مثل: "• 20261212000100_extensions_and_enums.sql" أو "- ..." أو اسم الملف الصريح
    const bulletOrFileMatch = /^(?:[•*\->]+\s*)?(\d{14}_[a-z0-9_]+\.sql)\s*$/.exec(line);
    if (bulletOrFileMatch) {
      migrations.push(bulletOrFileMatch[1]);
      continue;
    }

    if (/Would push migration/i.test(line)) {
      const tokenMatch = MIGRATION_TOKEN_IN_LINE_REGEX.exec(line);
      if (tokenMatch) {
        migrations.push(tokenMatch[1]);
      }
    }
  }

  if (!hasDryRunBanner && !hasWouldPushHeader && !hasUpToDateMsg && migrations.length === 0) {
    return null;
  }

  return {
    dryRunConfirmed: hasDryRunBanner || hasWouldPushHeader,
    upToDate: hasUpToDateMsg ? true : migrations.length > 0 ? false : null,
    migrations,
    seeds,
    targetPort,
  };
}

/**
 * يحلل مخرجات stdout و stderr المنفصلة لأمر `supabase db push --dry-run` في الإصدار 3.6.0.
 * يدعم:
 * 1) صيغة JSON المهيكلة (--output-format=json أو وضع الوكيل) سواء كانت المصفوفة نصوصاً أو كائنات.
 * 2) صيغة النص القياسية في بيئات CI/GitHub Actions حيث تُطبع قائمة الترحيلات على stderr.
 */
export function parseSupabaseDryRunOutput(input: {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}): ParsedDryRunOutput {
  const stdout = input.stdout ?? '';
  const stderr = input.stderr ?? '';
  const stdoutBytes = Buffer.byteLength(stdout, 'utf8');
  const stderrBytes = Buffer.byteLength(stderr, 'utf8');

  if (input.exitCode !== 0) {
    throw new Error(
      `Supabase CLI dry-run exited with non-zero status (${String(input.exitCode)}): ${scrubSensitiveConnectionText(stderr || stdout)}`,
    );
  }

  // 1. نفحص وجود مخرجات JSON المهيكلة على stdout أولاً ثم stderr، مع دمج رقم المنفذ أو تأكيد DRY RUN من stderr إن وُجد
  const stderrTextAttempt = tryExtractPlainTextDryRun(stderr);

  for (const [sourceStream, content] of [
    ['stdout', stdout],
    ['stderr', stderr],
  ] as const) {
    const jsonAttempt = tryExtractJsonDryRun(content);
    if (jsonAttempt) {
      return {
        detectedFormat: jsonAttempt.format,
        sourceStream,
        dryRunConfirmed:
          jsonAttempt.dryRunConfirmed || Boolean(stderrTextAttempt?.dryRunConfirmed),
        upToDate: jsonAttempt.upToDate,
        migrations: jsonAttempt.migrations,
        seeds:
          jsonAttempt.seeds.length > 0
            ? jsonAttempt.seeds
            : (stderrTextAttempt?.seeds ?? []),
        targetPort: jsonAttempt.targetPort ?? stderrTextAttempt?.targetPort ?? null,
        stdoutBytes,
        stderrBytes,
      };
    }
  }

  // 2. نفحص مخرجات النص البشري على stderr (السلوك الافتراضي في GitHub Actions) ثم stdout
  for (const [sourceStream, attempt] of [
    ['stderr', stderrTextAttempt],
    ['stdout', tryExtractPlainTextDryRun(stdout)],
  ] as const) {
    if (attempt) {
      return {
        detectedFormat: 'plain-text',
        sourceStream,
        dryRunConfirmed: attempt.dryRunConfirmed,
        upToDate: attempt.upToDate,
        migrations: attempt.migrations,
        seeds: attempt.seeds,
        targetPort: attempt.targetPort,
        stdoutBytes,
        stderrBytes,
      };
    }
  }

  return {
    detectedFormat: 'unrecognized',
    sourceStream: 'none',
    dryRunConfirmed: false,
    upToDate: null,
    migrations: [],
    seeds: [],
    targetPort: null,
    stdoutBytes,
    stderrBytes,
  };
}

/**
 * يتحقق بشكل شامل من كافة شروط الفحص التمهيدي قبل النشر ويرفض أي قائمة فارغة أو عدم تطابق.
 */
export function validateDryRunPreflightResult(params: ValidatePreflightParams): void {
  const expected = params.expectedMigrations ?? EXPECTED_PHASE2_MIGRATIONS;
  const { parsedDryRun, localMigrations, preSnapshot, postSnapshot } = params;

  if (params.configuredPort !== 5432) {
    throw new Error(
      `Invalid migration port ${params.configuredPort}; Session Pooler or Direct port 5432 is required`,
    );
  }

  const hostLower = params.configuredHostname.toLowerCase();
  const userLower = params.configuredUsername.toLowerCase();
  const refLower = params.expectedProjectRef.toLowerCase();
  const matchesProjectIdentity =
    userLower === `postgres.${refLower}` ||
    userLower.endsWith(`.${refLower}`) ||
    hostLower === `db.${refLower}.supabase.co`;

  if (!matchesProjectIdentity) {
    throw new Error(
      `Target project identity mismatch: connection endpoint does not target expected project ref "${params.expectedProjectRef}"`,
    );
  }

  if (preSnapshot.database_name !== 'postgres') {
    throw new Error(
      `Unexpected target database name "${preSnapshot.database_name}"; expected "postgres"`,
    );
  }

  // رفض صريح لأي قائمة ترحيلات فارغة (عدم اعتبار [] نجاحاً تحت أي ظرف في الفحص التمهيدي)
  if (parsedDryRun.migrations.length === 0) {
    throw new Error(
      `Dry-run returned zero pending migrations (format=${parsedDryRun.detectedFormat}, stream=${parsedDryRun.sourceStream}). Empty migration list is never treated as success.`,
    );
  }

  if (!parsedDryRun.dryRunConfirmed) {
    throw new Error('Dry-run confirmation flag/banner was not detected in Supabase CLI output');
  }

  if (parsedDryRun.seeds.length > 0) {
    throw new Error(
      `Dry-run unexpectedly queued seed files (${parsedDryRun.seeds.length}); preflight must contain zero seed operations`,
    );
  }

  if (parsedDryRun.targetPort !== null && parsedDryRun.targetPort !== 5432) {
    throw new Error(
      `Supabase CLI reported unexpected target port ${parsedDryRun.targetPort}; expected 5432`,
    );
  }

  assertStrictlyOrderedMigrationFilenames(localMigrations, 'local checkout');
  assertStrictlyOrderedMigrationFilenames(parsedDryRun.migrations, 'Supabase CLI dry-run');

  const matchesLocal =
    parsedDryRun.migrations.length === localMigrations.length &&
    localMigrations.every((name, idx) => parsedDryRun.migrations[idx] === name);

  if (!matchesLocal) {
    throw new Error(
      `Dry-run migrations do not match local supabase/migrations files. Local=${JSON.stringify(localMigrations)}, DryRun=${JSON.stringify(parsedDryRun.migrations)}`,
    );
  }

  const matchesExpected =
    parsedDryRun.migrations.length === expected.length &&
    expected.every((name, idx) => parsedDryRun.migrations[idx] === name);

  if (!matchesExpected) {
    throw new Error(
      `Dry-run migrations do not match expected Phase 2 migrations. Expected=${JSON.stringify(expected)}, DryRun=${JSON.stringify(parsedDryRun.migrations)}`,
    );
  }

  if (
    postSnapshot.public_tables !== preSnapshot.public_tables ||
    postSnapshot.public_enums !== preSnapshot.public_enums ||
    postSnapshot.has_schema_migrations !== preSnapshot.has_schema_migrations ||
    postSnapshot.appliedMigrations !== preSnapshot.appliedMigrations
  ) {
    throw new Error(
      'Remote database immutability check failed: pre-dry-run and post-dry-run snapshots differ',
    );
  }
}
