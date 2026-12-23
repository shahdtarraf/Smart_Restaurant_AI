/**
 * أدوات التنسيق الموحدة للأرقام والمبالغ والكميات والتواريخ (RTL / BiDi آمنة).
 *
 * - جميع الأرقام لاتينية (0-9) لتوحيد العرض في الجداول والفواتير.
 * - الرقم والوحدة/العملة يُعزلان داخل مقطع اتجاه واحد (LRI…PDI) لمنع انقلاب
 *   "0.5 kg" أو "2 / 3" أو "ل.س" داخل فقرة عربية RTL.
 * - يُستخدم فاصل غير قابل للكسر (NBSP) بين الرقم والوحدة لمنع التفاف العملة عن المبلغ.
 */

const LRI = '\u2066'
const PDI = '\u2069'
const NBSP = '\u00A0'

export const CURRENCY_SYMBOL_AR = 'ل.س'

const CURRENCY_LABELS: Record<string, string> = {
  SYP: CURRENCY_SYMBOL_AR,
  SYR: CURRENCY_SYMBOL_AR,
  SP: CURRENCY_SYMBOL_AR,
  SAR: CURRENCY_SYMBOL_AR,
}

/** يعزل نصاً (رقم/معرّف) داخل مقطع LTR كي لا ينقلب داخل سياق عربي. */
export function isolateLtr(text: string): string {
  return `${LRI}${text}${PDI}`
}

function toFiniteNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

/** يحذف الأصفار الزائدة بعد الفاصلة العشرية مع احترام حد أدنى/أعلى للخانات. */
export function formatNumber(
  value: number | string | null | undefined,
  options: { minFractionDigits?: number; maxFractionDigits?: number } = {},
): string {
  const n = toFiniteNumber(value)
  if (n === null) return '—'
  const { minFractionDigits = 0, maxFractionDigits = 2 } = options
  return n.toLocaleString('en-US', {
    minimumFractionDigits: minFractionDigits,
    maximumFractionDigits: Math.max(minFractionDigits, maxFractionDigits),
  })
}

/** مبلغ مالي بالليرة السورية: "2,000.00 ل.س" (دائماً خانتان عشريتان). */
export function formatMoney(
  value: number | string | null | undefined,
  currencyCode: string = 'SYP',
): string {
  const n = toFiniteNumber(value)
  if (n === null) return '—'
  const label =
    CURRENCY_LABELS[currencyCode.toUpperCase()] ?? currencyCode.toUpperCase()
  const num = n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return `${isolateLtr(num)}${NBSP}${label}`
}

/** كمية مع وحدة: "0.5 kg" كوحدة بصرية واحدة. */
export function formatQty(
  value: number | string | null | undefined,
  unit?: string | null,
  maxFractionDigits = 3,
): string {
  const n = toFiniteNumber(value)
  if (n === null) return '—'
  const num = formatNumber(n, { maxFractionDigits })
  return isolateLtr(unit ? `${num}${NBSP}${unit}` : num)
}

/** كسر "2 / 3" بترتيب صحيح داخل RTL. */
export function formatFraction(
  current: number | string,
  total: number | string,
): string {
  return isolateLtr(`${current}${NBSP}/${NBSP}${total}`)
}

/** نسبة مئوية: "12.5%" */
export function formatPercent(
  value: number | string | null | undefined,
  maxFractionDigits = 1,
): string {
  const n = toFiniteNumber(value)
  if (n === null) return '—'
  return isolateLtr(`${formatNumber(n, { maxFractionDigits })}%`)
}

/** معرّف (ORD-… / INV-… / UUID مختصر) كمقطع LTR غير قابل للالتفاف. */
export function formatRef(ref: string | null | undefined): string {
  const clean = (ref ?? '').trim()
  return clean ? isolateLtr(clean) : '—'
}

const DATE_LOCALE = 'ar-SY-u-nu-latn'

export function formatDate(iso: string | Date | null | undefined): string {
  if (!iso) return '—'
  const d = typeof iso === 'string' ? new Date(iso) : iso
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(DATE_LOCALE, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—'
  const d = typeof iso === 'string' ? new Date(iso) : iso
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(DATE_LOCALE, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function formatTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—'
  const d = typeof iso === 'string' ? new Date(iso) : iso
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleTimeString(DATE_LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

/**
 * المفرد والمثنى والجمع العربي الصحيح مع العدد.
 * مثال: arabicCount(1,{one:'طلب',two:'طلبان',few:'طلبات',many:'طلباً'}) → "طلب واحد".
 */
export function arabicCount(
  count: number,
  forms: { one: string; two: string; few: string; many: string },
): string {
  const n = Math.abs(Math.trunc(count))
  if (n === 0) return `لا ${forms.many}`
  if (n === 1) return `${forms.one} واحد`
  if (n === 2) return forms.two
  if (n >= 3 && n <= 10) return `${formatNumber(n)} ${forms.few}`
  return `${formatNumber(n)} ${forms.many}`
}
