import { randomUUID } from 'node:crypto';
import type { Content } from '@google/genai';
import {
  BadGatewayException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AnalyticsService } from '../analytics/analytics.service.js';
import type { AnalyticsGranularity } from '../analytics/analytics.types.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { getRestaurantDateString } from '../common/timezone.helper.js';
import type { AppConfig } from '../config/configuration.js';
import { DatabaseService } from '../database/database.module.js';
import type { AiChatRequestDto, AiHistoryQueryDto } from './ai.schemas.js';
import {
  ALLOWED_AI_TOOL_NAMES,
  GEMINI_ANALYTICS_TOOL_DECLARATIONS,
  buildRestaurantSystemInstruction,
  detectForbiddenAiPrompt,
  type AllowedAiToolName,
} from './ai.tools.js';
import {
  AI_SUGGESTED_QUESTIONS,
  type AiAssistantStatusDto,
  type AiChatResponseDto,
  type AiConversationHistoryDto,
  type AiConversationTurnDto,
  type AiToolExecutionSummaryDto,
} from './ai.types.js';
import {
  GEMINI_CLIENT_GATEWAY,
  type GeminiClientGateway,
  type GeminiTurnResult,
} from './gemini.gateway.js';

const MAX_TOOL_ROUNDS = 4;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeDateArg(raw: unknown): string | undefined {
  if (typeof raw === 'string' && DATE_REGEX.test(raw.trim())) {
    return raw.trim();
  }
  return undefined;
}

function sanitizeGranularityArg(raw: unknown): AnalyticsGranularity {
  if (raw === 'day' || raw === 'week' || raw === 'month') {
    return raw;
  }
  return 'day';
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

@Injectable()
export class AiAssistantService {
  private readonly logger = new Logger(AiAssistantService.name);
  private readonly userMinuteHits = new Map<string, number[]>();

  constructor(
    @Inject(GEMINI_CLIENT_GATEWAY)
    private readonly gemini: GeminiClientGateway,
    private readonly analytics: AnalyticsService,
    private readonly database: DatabaseService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  private assertAuthorizedRole(actor: AuthenticatedUser): void {
    if (actor.role !== 'manager' && actor.role !== 'owner') {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'AI_ASSISTANT_ROLE_FORBIDDEN',
        message: 'المساعد الذكي متاح فقط لمدير المطعم والمالك',
      });
    }
  }

  private getAiConfig() {
    return {
      model: this.config.get('gemini.model', { infer: true }),
      requestTimeoutMs: this.config.get('gemini.requestTimeoutMs', {
        infer: true,
      }),
      maxOutputTokens: this.config.get('gemini.maxOutputTokens', {
        infer: true,
      }),
      dailyRequestLimit: this.config.get('gemini.dailyRequestLimit', {
        infer: true,
      }),
      perUserMinuteLimit: this.config.get('gemini.perUserMinuteLimit', {
        infer: true,
      }),
      restaurantNameAr: this.config.get('restaurant.nameAr', { infer: true }),
      timeZone: this.config.get('restaurant.timezone', { infer: true }),
      currencyCode: this.config.get('billing.currencyCode', { infer: true }),
    };
  }

  private checkPerUserMinuteRateLimit(userId: string, limit: number): void {
    const now = Date.now();
    const cutoff = now - 60_000;
    const recent = (this.userMinuteHits.get(userId) ?? []).filter(
      (ts) => ts > cutoff,
    );
    if (recent.length >= limit) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          errorCode: 'AI_RATE_LIMIT_EXCEEDED',
          message: `تجاوزت الحد الأقصى للطلبات (${limit} طلب/دقيقة). يرجى الانتظار قليلاً ثم المحاولة مجدداً.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    recent.push(now);
    this.userMinuteHits.set(userId, recent);
  }

  private async countDailyAiRequests(): Promise<number> {
    if (!this.database.pool) return 0;
    const res = await this.database.query<{ cnt: number }>(`
      SELECT COUNT(*)::int AS cnt
      FROM public.ai_workflow_logs
      WHERE feature_key = 'gemini_assistant'
        AND decision_source = 'gemini'
        AND created_at >= date_trunc('day', now())
    `);
    return Number(res.rows[0]?.cnt ?? 0);
  }

  private async logAiAudit(params: {
    sessionId: string;
    actorId: string;
    modelName: string | null;
    questionAr: string;
    answerAr: string | null;
    toolsUsed: AiToolExecutionSummaryDto[];
    promptTokens?: number | null;
    completionTokens?: number | null;
    latencyMs: number;
    succeeded: boolean;
    errorMessage?: string | null;
    featureKey?: 'gemini_assistant' | 'gemini_session_cleared';
  }): Promise<string> {
    if (!this.database.pool) return randomUUID();
    const res = await this.database.query<{ id: string }>(
      `
        INSERT INTO public.ai_workflow_logs (
          workflow_name,
          feature_key,
          decision_source,
          model_name,
          fallback_used,
          input_summary,
          output_payload,
          prompt_tokens,
          completion_tokens,
          latency_ms,
          succeeded,
          error_message,
          triggered_by
        ) VALUES (
          'smart_restaurant_ai_assistant',
          $1,
          'gemini',
          $2,
          false,
          $3::jsonb,
          $4::jsonb,
          $5,
          $6,
          $7,
          $8,
          $9,
          $10
        )
        RETURNING id
      `,
      [
        params.featureKey ?? 'gemini_assistant',
        params.modelName,
        JSON.stringify({
          sessionId: params.sessionId,
          questionAr: params.questionAr.slice(0, 1200),
          toolsUsed: params.toolsUsed,
        }),
        JSON.stringify({
          answerAr: params.answerAr ? params.answerAr.slice(0, 8000) : null,
        }),
        params.promptTokens ?? null,
        params.completionTokens ?? null,
        params.latencyMs,
        params.succeeded,
        params.errorMessage ?? null,
        params.actorId,
      ],
    );
    return res.rows[0]?.id ?? randomUUID();
  }

  private async getStaffAggregateSummary() {
    if (!this.database.pool) {
      return { available: false, messageAr: 'قاعدة البيانات غير مهيأة' };
    }
    const [empRes, schedRes, shiftRes, swapRes] = await Promise.all([
      this.database.query<{
        department: string;
        active_cnt: number;
        inactive_cnt: number;
      }>(`
        SELECT
          department::text AS department,
          COUNT(*) FILTER (WHERE is_active = true)::int AS active_cnt,
          COUNT(*) FILTER (WHERE is_active = false)::int AS inactive_cnt
        FROM public.employees
        GROUP BY department
      `),
      this.database.query<{
        draft_cnt: number;
        published_cnt: number;
      }>(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'draft')::int AS draft_cnt,
          COUNT(*) FILTER (WHERE status = 'published')::int AS published_cnt
        FROM public.staff_schedules
      `),
      this.database.query<{
        upcoming_7d_shifts: number;
        scheduled_hours_7d: string | number;
      }>(`
        SELECT
          COUNT(*)::int AS upcoming_7d_shifts,
          COALESCE(SUM(EXTRACT(EPOCH FROM (end_at - start_at)) / 3600.0), 0)::numeric(10,2) AS scheduled_hours_7d
        FROM public.shifts
        WHERE status IN ('scheduled', 'confirmed', 'in_progress')
          AND start_at >= now()
          AND start_at < now() + interval '7 days'
      `),
      this.database.query<{
        pending_peer: number;
        pending_manager: number;
      }>(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'pending_peer')::int AS pending_peer,
          COUNT(*) FILTER (WHERE status = 'pending_manager')::int AS pending_manager
        FROM public.shift_swap_requests
      `),
    ]);

    return {
      byDepartment: empRes.rows.map((r) => ({
        department: r.department,
        activeCount: Number(r.active_cnt),
        inactiveCount: Number(r.inactive_cnt),
      })),
      schedules: {
        draftCount: Number(schedRes.rows[0]?.draft_cnt ?? 0),
        publishedCount: Number(schedRes.rows[0]?.published_cnt ?? 0),
      },
      upcomingNext7Days: {
        shiftsCount: Number(shiftRes.rows[0]?.upcoming_7d_shifts ?? 0),
        scheduledHours: Number(shiftRes.rows[0]?.scheduled_hours_7d ?? 0),
      },
      pendingSwaps: {
        pendingPeerApproval: Number(swapRes.rows[0]?.pending_peer ?? 0),
        pendingManagerApproval: Number(swapRes.rows[0]?.pending_manager ?? 0),
      },
    };
  }

  private async executeReadOnlyTool(
    actor: AuthenticatedUser,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<{ ok: boolean; data: unknown }> {
    this.assertAuthorizedRole(actor);

    if (!(ALLOWED_AI_TOOL_NAMES as readonly string[]).includes(toolName)) {
      return {
        ok: false,
        data: { error: `Tool "${toolName}" is not in the read-only allowlist.` },
      };
    }

    const typed = toolName as AllowedAiToolName;
    try {
      switch (typed) {
        case 'get_sales_summary':
          return {
            ok: true,
            data: await this.analytics.getSalesAnalytics({
              startDate: sanitizeDateArg(args.startDate),
              endDate: sanitizeDateArg(args.endDate),
              granularity: sanitizeGranularityArg(args.granularity),
            }),
          };
        case 'get_menu_performance':
          return {
            ok: true,
            data: await this.analytics.getMenuPerformance({
              startDate: sanitizeDateArg(args.startDate),
              endDate: sanitizeDateArg(args.endDate),
              granularity: 'day',
            }),
          };
        case 'get_inventory_analytics':
          return {
            ok: true,
            data: await this.analytics.getInventoryAnalytics({
              startDate: sanitizeDateArg(args.startDate),
              endDate: sanitizeDateArg(args.endDate),
              granularity: 'day',
            }),
          };
        case 'get_reservations_analytics':
          return {
            ok: true,
            data: await this.analytics.getReservationsAnalytics({
              startDate: sanitizeDateArg(args.startDate),
              endDate: sanitizeDateArg(args.endDate),
              granularity: 'day',
            }),
          };
        case 'get_billing_analytics':
          return {
            ok: true,
            data: await this.analytics.getBillingAnalytics({
              startDate: sanitizeDateArg(args.startDate),
              endDate: sanitizeDateArg(args.endDate),
              granularity: 'day',
            }),
          };
        case 'get_demand_forecast':
          return {
            ok: true,
            data: await this.analytics.getDemandForecast(actor, {
              horizonDays: clampInt(args.horizonDays, 1, 30, 7),
              lookbackDays: clampInt(args.lookbackDays, 7, 180, 60),
            }),
          };
        case 'get_ingredient_demand_forecast':
          return {
            ok: true,
            data: await this.analytics.getIngredientDemandForecast(actor, {
              horizonDays: clampInt(args.horizonDays, 1, 30, 7),
              lookbackDays: clampInt(args.lookbackDays, 7, 180, 60),
            }),
          };
        case 'get_staff_summary':
          return {
            ok: true,
            data: await this.getStaffAggregateSummary(),
          };
      }
    } catch (err) {
      return {
        ok: false,
        data: { error: (err as Error).message },
      };
    }
  }

  private async loadRecentSessionContext(
    actorId: string,
    sessionId: string,
  ): Promise<Content[]> {
    if (!this.database.pool) return [];
    const clearedRes = await this.database.query<{ cleared_at: Date | string }>(
      `
        SELECT MAX(created_at) AS cleared_at
        FROM public.ai_workflow_logs
        WHERE feature_key = 'gemini_session_cleared'
          AND triggered_by = $1
          AND input_summary ->> 'sessionId' = $2
      `,
      [actorId, sessionId],
    );
    const clearedAt = clearedRes.rows[0]?.cleared_at ?? null;

    const turnsRes = await this.database.query<{
      input_summary: { questionAr?: string } | null;
      output_payload: { answerAr?: string } | null;
    }>(
      `
        SELECT input_summary, output_payload
        FROM public.ai_workflow_logs
        WHERE feature_key = 'gemini_assistant'
          AND triggered_by = $1
          AND succeeded = true
          AND input_summary ->> 'sessionId' = $2
          AND ($3::timestamptz IS NULL OR created_at > $3::timestamptz)
        ORDER BY created_at DESC
        LIMIT 6
      `,
      [actorId, sessionId, clearedAt],
    );

    const contents: Content[] = [];
    for (const row of [...turnsRes.rows].reverse()) {
      const q = row.input_summary?.questionAr;
      const a = row.output_payload?.answerAr;
      if (q && a) {
        contents.push({ role: 'user', parts: [{ text: q }] });
        contents.push({ role: 'model', parts: [{ text: a }] });
      }
    }
    return contents;
  }

  private async invokeGeminiWithSingleRetry(
    params: Parameters<GeminiClientGateway['generateTurn']>[0],
  ): Promise<GeminiTurnResult> {
    try {
      return await this.gemini.generateTurn(params);
    } catch (firstErr) {
      const msg = (firstErr as Error).message || '';
      const status = (firstErr as { status?: number }).status;
      const isTransient =
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        /ECONNRESET|ETIMEDOUT|fetch failed|unavailable/i.test(msg);

      if (!isTransient) {
        throw firstErr;
      }
      await new Promise((resolve) => setTimeout(resolve, 600));
      return this.gemini.generateTurn(params);
    }
  }

  private translateGeminiError(error: unknown): HttpException {
    const errObj = error as { message?: string; status?: number; name?: string };
    const msg = errObj?.message ?? 'Unknown Gemini error';
    const status = errObj?.status;

    if (msg === 'GEMINI_NOT_CONFIGURED') {
      return new ServiceUnavailableException({
        statusCode: 503,
        errorCode: 'GEMINI_NOT_CONFIGURED',
        message:
          'خدمة المساعد الذكي غير مفعّلة حالياً لأن مفتاح GEMINI_API_KEY غير مضبوط في بيئة الخادم. جميع العمليات التشغيلية الأخرى تعمل بشكل طبيعي.',
      });
    }

    if (
      errObj?.name === 'AbortError' ||
      /abort|timeout/i.test(msg)
    ) {
      return new HttpException(
        {
          statusCode: HttpStatus.GATEWAY_TIMEOUT,
          errorCode: 'GEMINI_TIMEOUT',
          message:
            'انتهت المهلة الزمنية للاتصال بخدمة Google Gemini. يرجى المحاولة مرة أخرى.',
        },
        HttpStatus.GATEWAY_TIMEOUT,
      );
    }

    if (
      status === 401 ||
      status === 403 ||
      /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)
    ) {
      return new ServiceUnavailableException({
        statusCode: 503,
        errorCode: 'GEMINI_INVALID_API_KEY',
        message:
          'تعذّر التحقق من مفتاح Google Gemini API في إعدادات الخادم. يرجى التحقق من صحة GEMINI_API_KEY.',
      });
    }

    if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
      return new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          errorCode: 'GEMINI_PROVIDER_QUOTA_EXCEEDED',
          message:
            'تم بلوغ حد الاستخدام المؤقت لخدمة Google Gemini API. يرجى المحاولة بعد قليل.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return new BadGatewayException({
      statusCode: 502,
      errorCode: 'GEMINI_UPSTREAM_ERROR',
      message:
        'تعذّر الحصول على استجابة صالحة من خدمة Google Gemini حالياً. تبقى بقية وحدات النظام تعمل بصورة طبيعية.',
    });
  }

  async getStatus(actor: AuthenticatedUser): Promise<AiAssistantStatusDto> {
    this.assertAuthorizedRole(actor);
    const cfg = this.getAiConfig();
    const dailyUsed = await this.countDailyAiRequests();
    return {
      configured: this.gemini.isConfigured(),
      model: cfg.model,
      requestTimeoutMs: cfg.requestTimeoutMs,
      maxOutputTokens: cfg.maxOutputTokens,
      dailyLimit: cfg.dailyRequestLimit,
      dailyUsed,
      remainingToday: Math.max(0, cfg.dailyRequestLimit - dailyUsed),
      perUserMinuteLimit: cfg.perUserMinuteLimit,
      suggestedQuestions: [...AI_SUGGESTED_QUESTIONS],
    };
  }

  async chat(
    actor: AuthenticatedUser,
    dto: AiChatRequestDto,
  ): Promise<AiChatResponseDto> {
    this.assertAuthorizedRole(actor);
    const startedAt = Date.now();
    const sessionId = dto.sessionId || randomUUID();
    const cfg = this.getAiConfig();

    // 1. فحص حقن التعليمات ومحاولات التعديل أو كشف الأسرار قبل استهلاك أي حصة خارجية
    const securityCheck = detectForbiddenAiPrompt(dto.message);
    if (securityCheck.blocked && securityCheck.refusalAr) {
      const latencyMs = Date.now() - startedAt;
      const logId = await this.logAiAudit({
        sessionId,
        actorId: actor.id,
        modelName: cfg.model,
        questionAr: dto.message,
        answerAr: securityCheck.refusalAr,
        toolsUsed: [],
        latencyMs,
        succeeded: true,
        errorMessage: securityCheck.reasonCode,
      });
      return {
        id: logId,
        sessionId,
        questionAr: dto.message,
        answerAr: securityCheck.refusalAr,
        modelUsed: cfg.model,
        decisionSource: 'gemini',
        toolsUsed: [],
        dataPeriodNoteAr: 'تم تطبيق سياسة أمان المساعد الذكي (Read-Only / RBAC).',
        promptTokens: 0,
        completionTokens: 0,
        latencyMs,
        createdAt: new Date().toISOString(),
      };
    }

    // 2. التحقق من جاهزية Gemini (لا نختلق إجابة بديلة أبداً عند غياب المفتاح)
    if (!this.gemini.isConfigured()) {
      throw this.translateGeminiError(new Error('GEMINI_NOT_CONFIGURED'));
    }

    // 3. تطبيق حدود المعدل للدقيقة ولليوم
    this.checkPerUserMinuteRateLimit(actor.id, cfg.perUserMinuteLimit);
    const dailyUsed = await this.countDailyAiRequests();
    if (dailyUsed >= cfg.dailyRequestLimit) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          errorCode: 'AI_DAILY_LIMIT_EXCEEDED',
          message: `تم بلوغ الحد اليومي لطلبات المساعد الذكي (${cfg.dailyRequestLimit} طلب/يوم).`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const todayDate = getRestaurantDateString(new Date(), cfg.timeZone);
    const systemInstruction = buildRestaurantSystemInstruction({
      restaurantNameAr: cfg.restaurantNameAr,
      todayDate,
      timeZone: cfg.timeZone,
      currencyCode: cfg.currencyCode,
      actorRole: actor.role,
    });

    const historyContents = await this.loadRecentSessionContext(
      actor.id,
      sessionId,
    );
    const contents: Content[] = [
      ...historyContents,
      { role: 'user', parts: [{ text: dto.message }] },
    ];

    const toolsUsed: AiToolExecutionSummaryDto[] = [];
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let finalAnswer: string | null = null;

    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const turn = await this.invokeGeminiWithSingleRetry({
          model: cfg.model,
          systemInstruction,
          contents,
          functionDeclarations: GEMINI_ANALYTICS_TOOL_DECLARATIONS,
          maxOutputTokens: cfg.maxOutputTokens,
          timeoutMs: cfg.requestTimeoutMs,
        });

        totalPromptTokens += turn.promptTokens ?? 0;
        totalCompletionTokens += turn.completionTokens ?? 0;

        if (turn.functionCalls.length === 0) {
          finalAnswer = turn.text;
          break;
        }

        // إضافة استدعاءات الدوال من النموذج ثم تنفيذها عبر Backend Read-Only Services
        contents.push(
          turn.rawModelContent ?? {
            role: 'model',
            parts: turn.functionCalls.map((fc) => ({
              functionCall: {
                id: fc.id,
                name: fc.name,
                args: fc.args,
              },
            })),
          },
        );

        const responseParts = [];
        for (const fc of turn.functionCalls) {
          const exec = await this.executeReadOnlyTool(actor, fc.name, fc.args);
          toolsUsed.push({
            toolName: fc.name,
            args: fc.args,
            succeeded: exec.ok,
          });
          responseParts.push({
            functionResponse: {
              id: fc.id,
              name: fc.name,
              response: exec.ok
                ? { result: exec.data }
                : { error: exec.data },
            },
          });
        }

        contents.push({
          role: 'user',
          parts: responseParts,
        });
      }

      if (!finalAnswer || finalAnswer.trim() === '') {
        throw new Error('EMPTY_GEMINI_RESPONSE');
      }

      const latencyMs = Date.now() - startedAt;
      const logId = await this.logAiAudit({
        sessionId,
        actorId: actor.id,
        modelName: cfg.model,
        questionAr: dto.message,
        answerAr: finalAnswer,
        toolsUsed,
        promptTokens: totalPromptTokens || null,
        completionTokens: totalCompletionTokens || null,
        latencyMs,
        succeeded: true,
      });

      return {
        id: logId,
        sessionId,
        questionAr: dto.message,
        answerAr: finalAnswer,
        modelUsed: cfg.model,
        decisionSource: 'gemini',
        toolsUsed,
        dataPeriodNoteAr:
          toolsUsed.length > 0
            ? `إجابة مستندة إلى ${toolsUsed.length} استعلام تحليلي حقيقي من خادم المطعم بتاريخ ${todayDate}.`
            : `استجابة بتاريخ ${todayDate} دون استدعاء أدوات رقمية إضافية.`,
        promptTokens: totalPromptTokens || null,
        completionTokens: totalCompletionTokens || null,
        latencyMs,
        createdAt: new Date().toISOString(),
      };
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const errMsg = (err as Error).message ?? 'Gemini invocation failed';
      this.logger.warn(`Gemini chat error (isolated): ${errMsg}`);
      await this.logAiAudit({
        sessionId,
        actorId: actor.id,
        modelName: cfg.model,
        questionAr: dto.message,
        answerAr: null,
        toolsUsed,
        promptTokens: totalPromptTokens || null,
        completionTokens: totalCompletionTokens || null,
        latencyMs,
        succeeded: false,
        errorMessage: errMsg.slice(0, 400),
      }).catch(() => undefined);

      throw this.translateGeminiError(err);
    }
  }

  async getHistory(
    actor: AuthenticatedUser,
    query: AiHistoryQueryDto,
  ): Promise<AiConversationHistoryDto> {
    this.assertAuthorizedRole(actor);
    if (!this.database.pool) {
      return { sessionId: query.sessionId ?? null, sessions: [], turns: [] };
    }

    const sessionsRes = await this.database.query<{
      session_id: string;
      last_question: string;
      turns_cnt: number;
      last_activity: Date | string;
    }>(
      `
        WITH cleared AS (
          SELECT
            input_summary ->> 'sessionId' AS session_id,
            MAX(created_at) AS cleared_at
          FROM public.ai_workflow_logs
          WHERE feature_key = 'gemini_session_cleared'
            AND triggered_by = $1
          GROUP BY 1
        ),
        active_turns AS (
          SELECT
            l.input_summary ->> 'sessionId' AS session_id,
            l.input_summary ->> 'questionAr' AS question_ar,
            l.created_at
          FROM public.ai_workflow_logs l
          LEFT JOIN cleared c ON c.session_id = l.input_summary ->> 'sessionId'
          WHERE l.feature_key = 'gemini_assistant'
            AND l.triggered_by = $1
            AND l.input_summary ->> 'sessionId' IS NOT NULL
            AND (c.cleared_at IS NULL OR l.created_at > c.cleared_at)
        )
        SELECT
          session_id,
          (ARRAY_AGG(question_ar ORDER BY created_at DESC))[1] AS last_question,
          COUNT(*)::int AS turns_cnt,
          MAX(created_at) AS last_activity
        FROM active_turns
        GROUP BY session_id
        ORDER BY last_activity DESC
        LIMIT 15
      `,
      [actor.id],
    );

    const activeSessionId =
      query.sessionId ?? sessionsRes.rows[0]?.session_id ?? null;

    let turns: AiConversationTurnDto[] = [];
    if (activeSessionId) {
      const turnsRes = await this.database.query<{
        id: string;
        model_name: string | null;
        input_summary: {
          sessionId?: string;
          questionAr?: string;
          toolsUsed?: AiToolExecutionSummaryDto[];
        } | null;
        output_payload: { answerAr?: string | null } | null;
        succeeded: boolean;
        error_message: string | null;
        created_at: Date | string;
      }>(
        `
          WITH cleared AS (
            SELECT MAX(created_at) AS cleared_at
            FROM public.ai_workflow_logs
            WHERE feature_key = 'gemini_session_cleared'
              AND triggered_by = $1
              AND input_summary ->> 'sessionId' = $2
          )
          SELECT
            l.id,
            l.model_name,
            l.input_summary,
            l.output_payload,
            l.succeeded,
            l.error_message,
            l.created_at
          FROM public.ai_workflow_logs l, cleared c
          WHERE l.feature_key = 'gemini_assistant'
            AND l.triggered_by = $1
            AND l.input_summary ->> 'sessionId' = $2
            AND (c.cleared_at IS NULL OR l.created_at > c.cleared_at)
          ORDER BY l.created_at ASC
          LIMIT $3
        `,
        [actor.id, activeSessionId, query.limit ?? 20],
      );

      turns = turnsRes.rows.map((r) => ({
        id: r.id,
        sessionId: r.input_summary?.sessionId ?? activeSessionId,
        questionAr: r.input_summary?.questionAr ?? '',
        answerAr: r.output_payload?.answerAr ?? '',
        modelUsed: r.model_name,
        toolsUsed: r.input_summary?.toolsUsed ?? [],
        succeeded: Boolean(r.succeeded),
        errorMessage: r.error_message,
        createdAt:
          r.created_at instanceof Date
            ? r.created_at.toISOString()
            : new Date(r.created_at).toISOString(),
      }));
    }

    return {
      sessionId: activeSessionId,
      sessions: sessionsRes.rows.map((s) => ({
        sessionId: s.session_id,
        lastQuestionAr: s.last_question ?? '',
        turnsCount: Number(s.turns_cnt),
        lastActivityAt:
          s.last_activity instanceof Date
            ? s.last_activity.toISOString()
            : new Date(s.last_activity).toISOString(),
      })),
      turns,
    };
  }

  async clearSession(
    actor: AuthenticatedUser,
    sessionId: string,
  ): Promise<{ cleared: true; sessionId: string }> {
    this.assertAuthorizedRole(actor);
    await this.logAiAudit({
      sessionId,
      actorId: actor.id,
      modelName: null,
      questionAr: 'CLEAR_SESSION',
      answerAr: null,
      toolsUsed: [],
      latencyMs: 0,
      succeeded: true,
      featureKey: 'gemini_session_cleared',
    });
    return { cleared: true, sessionId };
  }
}
