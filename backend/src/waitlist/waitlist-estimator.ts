import { ConflictException } from '@nestjs/common';
import {
  WAITLIST_STATUS_LABELS_AR,
  type WaitlistDbStatus,
} from './waitlist.types.js';

export const ESTIMATED_WAIT_DISCLAIMER_AR =
  'وقت انتظار تقديري (غير مضمون) يُحسب ديناميكياً استناداً لعدد المجموعات وتوفر الطاولات ومتوسط مدة الإشغال.';

const ALLOWED_WAITLIST_TRANSITIONS: Record<
  WaitlistDbStatus,
  readonly WaitlistDbStatus[]
> = {
  waiting: ['notified', 'seated', 'cancelled', 'expired'],
  notified: ['seated', 'cancelled', 'expired'],
  seated: [],
  cancelled: [],
  expired: [],
};

export function canTransitionWaitlistStatus(
  from: WaitlistDbStatus,
  to: WaitlistDbStatus,
): boolean {
  return ALLOWED_WAITLIST_TRANSITIONS[from].includes(to);
}

export function assertValidWaitlistTransition(
  from: WaitlistDbStatus,
  to: WaitlistDbStatus,
): void {
  if (!canTransitionWaitlistStatus(from, to)) {
    throw new ConflictException({
      statusCode: 409,
      errorCode: 'INVALID_WAITLIST_TRANSITION',
      message: `لا يمكن نقل سجل الانتظار من حالة "${WAITLIST_STATUS_LABELS_AR[from]}" إلى "${WAITLIST_STATUS_LABELS_AR[to]}"`,
    });
  }
}

export interface WaitlistStoredMeta {
  isGuest: boolean;
  name?: string | null;
  phone?: string | null;
  preferredArea?: string | null;
  priorityLevel: 0 | 1;
  priorityReason?: string | null;
  outcome?: 'no_show' | 'expired' | null;
  estimationBasisAr?: string | null;
}

const WAITLIST_META_PREFIX = '[[WAITLIST_META:';
const WAITLIST_META_REGEX = /\n?\[\[WAITLIST_META:(\{.*?\})\]\]\s*$/;

export function parseWaitlistNotesMetadata(raw: string | null | undefined): {
  notes: string | null;
  meta: WaitlistStoredMeta;
} {
  const defaultMeta: WaitlistStoredMeta = {
    isGuest: false,
    priorityLevel: 0,
  };
  if (!raw || raw.trim() === '') {
    return { notes: null, meta: defaultMeta };
  }
  const match = WAITLIST_META_REGEX.exec(raw);
  if (!match) {
    return { notes: raw.trim(), meta: defaultMeta };
  }
  const cleanNotes = raw.slice(0, match.index).trim();
  try {
    const parsed = JSON.parse(match[1]) as Partial<WaitlistStoredMeta>;
    return {
      notes: cleanNotes !== '' ? cleanNotes : null,
      meta: {
        isGuest: Boolean(parsed.isGuest),
        name:
          typeof parsed.name === 'string' && parsed.name.trim() !== ''
            ? parsed.name.trim()
            : null,
        phone:
          typeof parsed.phone === 'string' && parsed.phone.trim() !== ''
            ? parsed.phone.trim()
            : null,
        preferredArea:
          typeof parsed.preferredArea === 'string' &&
          parsed.preferredArea.trim() !== ''
            ? parsed.preferredArea.trim()
            : null,
        priorityLevel: parsed.priorityLevel === 1 ? 1 : 0,
        priorityReason:
          typeof parsed.priorityReason === 'string' &&
          parsed.priorityReason.trim() !== ''
            ? parsed.priorityReason.trim()
            : null,
        outcome:
          parsed.outcome === 'no_show' || parsed.outcome === 'expired'
            ? parsed.outcome
            : null,
        estimationBasisAr:
          typeof parsed.estimationBasisAr === 'string' &&
          parsed.estimationBasisAr.trim() !== ''
            ? parsed.estimationBasisAr.trim()
            : null,
      },
    };
  } catch {
    return { notes: cleanNotes !== '' ? cleanNotes : null, meta: defaultMeta };
  }
}

export function serializeWaitlistNotesMetadata(params: {
  notes?: string | null;
  meta: WaitlistStoredMeta;
}): string | null {
  const cleanNotes =
    params.notes && params.notes.trim() !== '' ? params.notes.trim() : '';
  const compact: Record<string, unknown> = {
    isGuest: params.meta.isGuest,
    priorityLevel: params.meta.priorityLevel,
  };
  if (params.meta.name) compact.name = params.meta.name.trim();
  if (params.meta.phone) compact.phone = params.meta.phone.trim();
  if (params.meta.preferredArea) {
    compact.preferredArea = params.meta.preferredArea.trim();
  }
  if (params.meta.priorityReason) {
    compact.priorityReason = params.meta.priorityReason.trim();
  }
  if (params.meta.outcome) compact.outcome = params.meta.outcome;
  if (params.meta.estimationBasisAr) {
    compact.estimationBasisAr = params.meta.estimationBasisAr;
  }

  const tag = `${WAITLIST_META_PREFIX}${JSON.stringify(compact)}]]`;
  return cleanNotes ? `${cleanNotes}\n${tag}` : tag;
}

export interface EstimateWaitTimeInput {
  partiesAhead: number;
  partySize: number;
  matchingAvailableTables: number;
  matchingCleaningTables: number;
  totalMatchingActiveTables: number;
  historicalAvgTurnMinutes: number;
}

export interface EstimateWaitTimeResult {
  estimatedWaitMinutes: number;
  estimationBasisAr: string;
}

/**
 * يحسب وقت الانتظار التقديري حتمياً بالاعتماد على:
 * - عدد المجموعات المتقدمة في الدور لنفس السعة المطلوبة.
 * - عدد الطاولات المتاحة أو قيد التنظيف أو الإجمالي الفعال الذي يستوعب عدد الضيوف.
 * - متوسط مدة إشغال الطاولات التاريخية (مع حدود واقعية بين 25 و120 دقيقة).
 */
export function estimateWaitlistWaitTime(
  input: EstimateWaitTimeInput,
): EstimateWaitTimeResult {
  const avgTurn = Math.max(
    25,
    Math.min(120, Math.round(input.historicalAvgTurnMinutes || 45)),
  );
  const ahead = Math.max(0, input.partiesAhead);
  const available = Math.max(0, input.matchingAvailableTables);
  const cleaning = Math.max(0, input.matchingCleaningTables);
  const totalMatching = Math.max(0, input.totalMatchingActiveTables);

  if (totalMatching === 0) {
    const fallback = Math.min(180, (ahead + 1) * avgTurn);
    return {
      estimatedWaitMinutes: fallback,
      estimationBasisAr: `تقدير احتياطي (${ahead} مجموعات أمامك، لا توجد طاولة مفردة بسعة ${input.partySize}+ متاحة حالياً، متوسط الدور ${avgTurn} دقيقة)`,
    };
  }

  if (available > ahead) {
    return {
      estimatedWaitMinutes: 5,
      estimationBasisAr: `توجد ${available} طاولات متاحة حالياً تستوعب ${input.partySize} ضيوف`,
    };
  }

  if (available + cleaning > ahead) {
    return {
      estimatedWaitMinutes: 10,
      estimationBasisAr: `توجد طاولة قيد التنظيف مناسبة لـ ${input.partySize} ضيوف (متوسط تجهيز 10 دقائق)`,
    };
  }

  const remainingAhead = ahead - available + 1;
  const waves = Math.ceil(remainingAhead / totalMatching);
  const largePartyFactor = input.partySize >= 6 ? 1.15 : 1.0;
  const estimated = Math.max(
    10,
    Math.min(180, Math.round(waves * (avgTurn * 0.65) * largePartyFactor)),
  );

  return {
    estimatedWaitMinutes: estimated,
    estimationBasisAr: `تقدير مبني على ${ahead} مجموعات متقدمة، و${totalMatching} طاولة بسعة كافية، ومتوسط إشغال تاريخي ${avgTurn} دقيقة`,
  };
}
