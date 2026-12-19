/**
 * أدوات تحويل التواريخ والأوقات وفق المنطقة الزمنية المضبوطة للمطعم (مثل Asia/Damascus).
 * تعتمد على Intl.DateTimeFormat القياسية في Node.js دون افتراض توقيت جهاز المستخدم،
 * وتدعم الحجوزات العابرة لمنتصف الليل بدقة كاملة وتخزين UTC موحّد في PostgreSQL.
 */

export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

function getFormatterParts(date: Date, timeZone: string): LocalDateTimeParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes): number => {
    const val = parts.find((p) => p.type === type)?.value;
    return val ? Number(val) : 0;
  };
  return {
    year: lookup('year'),
    month: lookup('month'),
    day: lookup('day'),
    hour: lookup('hour') === 24 ? 0 : lookup('hour'),
    minute: lookup('minute'),
    second: lookup('second'),
  };
}

/**
 * يحسب إزاحة المنطقة الزمنية عن UTC بالدقائق (موجبة شرق غرينتش، مثل +180 لـ Asia/Damascus).
 */
export function getTimeZoneOffsetMinutes(date: Date, timeZone: string): number {
  const p = getFormatterParts(date, timeZone);
  const asUtcMs = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  const inputSecondsMs = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((asUtcMs - inputSecondsMs) / 60_000);
}

/**
 * يحول تاريخاً ووقتاً محليين في المنطقة الزمنية للمطعم (YYYY-MM-DD + HH:mm)
 * إلى كائن Date موحّد بتوقيت UTC مع دقة التحقق من الانتقالات الزمنية.
 */
export function restaurantLocalToUtcDate(
  dateStr: string,
  timeStr: string,
  timeZone: string,
): Date {
  const dateMatch = DATE_PATTERN.exec(dateStr.trim());
  const timeMatch = TIME_PATTERN.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) {
    throw new Error(`Invalid date or time format: ${dateStr} ${timeStr}`);
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = timeMatch[3] ? Number(timeMatch[3]) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    throw new Error(`Out-of-range date/time components: ${dateStr} ${timeStr}`);
  }

  const probeUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const checkCalendar = new Date(probeUtc);
  if (
    checkCalendar.getUTCFullYear() !== year ||
    checkCalendar.getUTCMonth() + 1 !== month ||
    checkCalendar.getUTCDate() !== day
  ) {
    throw new Error(`Non-existent calendar date: ${dateStr}`);
  }

  // تكراران لتثبيت الإزاحة بدقة حتى عند حدود التوقيت الصيفي (DST)
  let offsetMin = getTimeZoneOffsetMinutes(new Date(probeUtc), timeZone);
  let utcMs = probeUtc - offsetMin * 60_000;
  const refinedOffsetMin = getTimeZoneOffsetMinutes(new Date(utcMs), timeZone);
  if (refinedOffsetMin !== offsetMin) {
    offsetMin = refinedOffsetMin;
    utcMs = probeUtc - offsetMin * 60_000;
  }

  return new Date(utcMs);
}

/**
 * يعيد حدود اليوم (البداية الشاملة والنهاية الحصرية [start, nextDayStart))
 * بتوقيت UTC الموافق لليوم المحلي (YYYY-MM-DD) في المنطقة الزمنية للمطعم.
 */
export function getRestaurantDayBoundsUtc(
  dateStr: string,
  timeZone: string,
): { startIso: string; endExclusiveIso: string } {
  const start = restaurantLocalToUtcDate(dateStr, '00:00:00', timeZone);
  const dateMatch = DATE_PATTERN.exec(dateStr.trim());
  if (!dateMatch) {
    throw new Error(`Invalid date string: ${dateStr}`);
  }
  const nextDayProbe = new Date(
    Date.UTC(
      Number(dateMatch[1]),
      Number(dateMatch[2]) - 1,
      Number(dateMatch[3]) + 1,
    ),
  );
  const nextDateStr = nextDayProbe.toISOString().slice(0, 10);
  const endExclusive = restaurantLocalToUtcDate(
    nextDateStr,
    '00:00:00',
    timeZone,
  );
  return {
    startIso: start.toISOString(),
    endExclusiveIso: endExclusive.toISOString(),
  };
}

/**
 * يعيد تاريخ اليوم الحالي (YYYY-MM-DD) حسب المنطقة الزمنية للمطعم.
 */
export function getRestaurantDateString(
  date: Date = new Date(),
  timeZone = 'Asia/Damascus',
): string {
  const p = getFormatterParts(date, timeZone);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * يعيد الوقت المحلي (HH:mm) حسب المنطقة الزمنية للمطعم.
 */
export function getRestaurantTimeString(
  date: Date,
  timeZone = 'Asia/Damascus',
): string {
  const p = getFormatterParts(date, timeZone);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/**
 * يحسب نافذة الحجز (reservedFrom / reservedUntil) سواء أُرسلت كطوابع ISO
 * أو كتاريخ محلي + وقت بداية + مدة، مع دعم العبور عبر منتصف الليل.
 */
export function resolveReservationTimeWindow(params: {
  reservedFrom?: string;
  reservedUntil?: string;
  reservationDate?: string;
  startTime?: string;
  durationMinutes?: number;
  defaultDurationMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  timeZone: string;
}): {
  reservedFromIso: string;
  reservedUntilIso: string;
  durationMinutes: number;
  localDate: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
} {
  let startDate: Date;
  if (params.reservedFrom) {
    startDate = new Date(params.reservedFrom);
    if (Number.isNaN(startDate.getTime())) {
      throw new Error('INVALID_RESERVED_FROM');
    }
  } else if (params.reservationDate && params.startTime) {
    startDate = restaurantLocalToUtcDate(
      params.reservationDate,
      params.startTime,
      params.timeZone,
    );
  } else {
    throw new Error('MISSING_RESERVATION_START');
  }

  let endDate: Date;
  if (params.reservedUntil) {
    endDate = new Date(params.reservedUntil);
    if (Number.isNaN(endDate.getTime())) {
      throw new Error('INVALID_RESERVED_UNTIL');
    }
  } else {
    const dur = params.durationMinutes ?? params.defaultDurationMinutes;
    endDate = new Date(startDate.getTime() + dur * 60_000);
  }

  const durationMinutes = Math.round(
    (endDate.getTime() - startDate.getTime()) / 60_000,
  );
  if (
    durationMinutes <= 0 ||
    durationMinutes < params.minDurationMinutes ||
    durationMinutes > params.maxDurationMinutes
  ) {
    throw new Error(
      `INVALID_DURATION:${durationMinutes}:${params.minDurationMinutes}:${params.maxDurationMinutes}`,
    );
  }

  const localDate = getRestaurantDateString(startDate, params.timeZone);
  const localEndDate = getRestaurantDateString(endDate, params.timeZone);

  return {
    reservedFromIso: startDate.toISOString(),
    reservedUntilIso: endDate.toISOString(),
    durationMinutes,
    localDate,
    localStartTime: getRestaurantTimeString(startDate, params.timeZone),
    localEndTime: getRestaurantTimeString(endDate, params.timeZone),
    crossesMidnight: localEndDate !== localDate,
  };
}
