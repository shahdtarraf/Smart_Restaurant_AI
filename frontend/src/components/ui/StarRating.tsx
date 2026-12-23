import { Star } from 'lucide-react'
import { formatNumber } from '../../utils/format'

export function StarRatingInput({
  value,
  onChange,
  disabled = false,
  ariaLabel = 'التقييم بالنجوم',
}: {
  value: number
  onChange: (next: number) => void
  disabled?: boolean
  ariaLabel?: string
}) {
  return (
    <div className="star-rating-row" role="radiogroup" aria-label={ariaLabel}>
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          className={`star-btn ${star <= value ? 'filled' : ''}`}
          onClick={() => onChange(star)}
          disabled={disabled}
          aria-label={`${star} من 5 نجوم`}
          aria-checked={value === star}
          role="radio"
        >
          <Star
            size={20}
            strokeWidth={1.75}
            fill={star <= value ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </button>
      ))}
    </div>
  )
}

export function StarRatingDisplay({
  rating,
  count,
}: {
  rating: number
  count?: number
}) {
  const rounded = Math.max(0, Math.min(5, Math.round(rating)))
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.28rem',
        fontSize: '0.85rem',
        fontWeight: 700,
      }}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.1rem',
          color: 'var(--gold-500)',
        }}
        aria-hidden="true"
      >
        {[1, 2, 3, 4, 5].map((idx) => (
          <Star
            key={idx}
            size={14}
            strokeWidth={1.75}
            fill={idx <= rounded ? 'currentColor' : 'none'}
            color={idx <= rounded ? 'var(--gold-500)' : '#d6cfc0'}
          />
        ))}
      </span>
      <span className="num">
        {rating > 0
          ? formatNumber(rating, { minFractionDigits: 1, maxFractionDigits: 1 })
          : 'جديد'}
      </span>
      {typeof count === 'number' && count > 0 && (
        <span className="muted-text num" style={{ fontWeight: 500 }}>
          ({formatNumber(count)})
        </span>
      )}
    </span>
  )
}
