import type { ReactNode } from 'react'
import { arabicCount, formatNumber } from '../../utils/format'

/** يعرض "طاولة 1" مع عزل الرقم كي لا ينقلب داخل سياق RTL. */
export function TableLabel({ label }: { label: string | null | undefined }) {
  if (!label) return null
  const parts: ReactNode[] = []
  label.split(/(\d+)/).forEach((chunk, i) => {
    if (!chunk) return
    parts.push(
      /^\d+$/.test(chunk) ? (
        <span key={i} className="num">
          {chunk}
        </span>
      ) : (
        chunk
      ),
    )
  })
  return <span className="nowrap">{parts}</span>
}

// oxlint-disable-next-line react/only-export-components
export function minutesLabel(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '—'
  if (Math.round(minutes) <= 0) return 'أقل من دقيقة'
  return arabicCount(Math.round(minutes), {
    one: 'دقيقة',
    two: 'دقيقتان',
    few: 'دقائق',
    many: 'دقيقة',
  })
}

// oxlint-disable-next-line react/only-export-components
export function unitsLabel(units: number, items: number): ReactNode {
  return `${formatNumber(units)} ${units === 1 ? 'وحدة' : 'وحدات'} (${arabicCount(
    items,
    { one: 'صنف', two: 'صنفان', few: 'أصناف', many: 'صنفاً' },
  )})`
}
