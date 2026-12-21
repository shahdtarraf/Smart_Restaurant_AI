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
          ★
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
  const rounded = Math.round(rating)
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
      <span style={{ color: 'var(--gold-500)', letterSpacing: '1px' }}>
        {'★'.repeat(Math.max(0, Math.min(5, rounded)))}
        <span style={{ color: '#d6cfc0' }}>
          {'★'.repeat(Math.max(0, 5 - Math.max(0, Math.min(5, rounded))))}
        </span>
      </span>
      <span>{rating > 0 ? rating.toFixed(1) : 'جديد'}</span>
      {typeof count === 'number' && count > 0 && (
        <span className="muted-text" style={{ fontWeight: 500 }}>
          ({count})
        </span>
      )}
    </span>
  )
}
