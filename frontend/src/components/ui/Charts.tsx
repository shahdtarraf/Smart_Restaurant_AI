import { useState } from 'react'

export interface ChartDatum {
  label: string
  value: number
  secondaryValue?: number
  hint?: string
}

interface BarChartProps {
  data: ChartDatum[]
  height?: number
  barColor?: string
  accentColor?: string
  valueSuffix?: string
  emptyText?: string
}

export function ResponsiveBarChart({
  data,
  height = 220,
  barColor = '#16382c',
  accentColor = '#c69c4b',
  valueSuffix = '',
  emptyText = 'لا توجد بيانات متاحة للرسم في هذه الفترة.',
}: BarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  if (data.length === 0) {
    return (
      <div className="empty-state-box" style={{ padding: '1.5rem' }}>
        <p>{emptyText}</p>
      </div>
    )
  }

  const maxVal = Math.max(1, ...data.map((d) => d.value))
  const width = Math.max(480, data.length * 46)
  const padLeft = 18
  const padRight = 18
  const padTop = 24
  const padBottom = 38
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom
  const barSlot = plotW / data.length
  const barW = Math.max(12, Math.min(34, barSlot * 0.58))

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null

  return (
    <div className="stack-sm">
      <div
        style={{
          minHeight: '1.35rem',
          fontSize: '0.82rem',
          color: 'var(--text-muted)',
          display: 'flex',
          justifyContent: 'space-between',
        }}
      >
        {hovered ? (
          <span>
            <strong style={{ color: 'var(--forest-900)' }}>{hovered.label}:</strong>{' '}
            {hovered.value.toLocaleString('en-US')} {valueSuffix}
            {hovered.hint ? ` — ${hovered.hint}` : ''}
          </span>
        ) : (
          <span>مرّر المؤشر فوق الأعمدة لعرض القيم التفصيلية</span>
        )}
      </div>
      <div className="chart-svg-wrap">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: `${height}px`, display: 'block' }}
          role="img"
          aria-label="مخطط بياني عمودي"
        >
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio)
            return (
              <line
                key={ratio}
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="#ebe4d6"
                strokeDasharray="3 4"
              />
            )
          })}
          {data.map((d, idx) => {
            const h = Math.max(3, (d.value / maxVal) * plotH)
            const x = padLeft + idx * barSlot + (barSlot - barW) / 2
            const y = padTop + plotH - h
            const isPeak = d.value === maxVal && maxVal > 0
            return (
              <g
                key={`${d.label}-${idx}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  className="chart-bar-rect"
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={6}
                  fill={isPeak ? accentColor : barColor}
                >
                  <title>
                    {d.label}: {d.value} {valueSuffix}
                  </title>
                </rect>
                <text
                  x={x + barW / 2}
                  y={height - 14}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#5a6761"
                >
                  {d.label.length > 10 ? d.label.slice(-5) : d.label}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

interface AreaChartProps {
  data: ChartDatum[]
  height?: number
  strokeColor?: string
  valueSuffix?: string
  emptyText?: string
}

export function ResponsiveAreaChart({
  data,
  height = 220,
  strokeColor = '#16382c',
  valueSuffix = '',
  emptyText = 'لا توجد بيانات اتجاهات متاحة في هذه الفترة.',
}: AreaChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  if (data.length === 0) {
    return (
      <div className="empty-state-box" style={{ padding: '1.5rem' }}>
        <p>{emptyText}</p>
      </div>
    )
  }

  const maxVal = Math.max(1, ...data.map((d) => d.value))
  const width = 620
  const padX = 24
  const padTop = 20
  const padBottom = 34
  const plotW = width - padX * 2
  const plotH = height - padTop - padBottom

  const pts = data.map((d, i) => {
    const x =
      data.length === 1
        ? padX + plotW / 2
        : padX + (i / (data.length - 1)) * plotW
    const y = padTop + plotH - (d.value / maxVal) * plotH
    return { x, y, d }
  })

  const linePath = pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null

  return (
    <div className="stack-sm">
      <div style={{ minHeight: '1.35rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
        {hovered ? (
          <span>
            <strong style={{ color: 'var(--forest-900)' }}>{hovered.label}:</strong>{' '}
            {hovered.value.toLocaleString('en-US')} {valueSuffix}
            {hovered.hint ? ` (${hovered.hint})` : ''}
          </span>
        ) : (
          <span>اتجاه المبيعات عبر الفترة المختارة</span>
        )}
      </div>
      <div className="chart-svg-wrap">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: `${height}px`, display: 'block' }}
          role="img"
          aria-label="مخطط اتجاه الإيرادات"
        >
          <defs>
            <linearGradient id="forestAreaGrad" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#16382c" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#16382c" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75, 1].map((r) => {
            const y = padTop + plotH * (1 - r)
            return (
              <line
                key={r}
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="#ebe4d6"
                strokeDasharray="3 4"
              />
            )
          })}
          <path d={areaPath} fill="url(#forestAreaGrad)" />
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {pts.map((p, idx) => (
            <g
              key={`${p.d.label}-${idx}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{ cursor: 'pointer' }}
            >
              <circle
                cx={p.x}
                cy={p.y}
                r={hoveredIdx === idx ? 6 : 4}
                fill={hoveredIdx === idx ? '#c69c4b' : '#ffffff'}
                stroke={strokeColor}
                strokeWidth="2.2"
              >
                <title>
                  {p.d.label}: {p.d.value} {valueSuffix}
                </title>
              </circle>
              {(data.length <= 8 ||
                idx === 0 ||
                idx === data.length - 1 ||
                idx % Math.ceil(data.length / 6) === 0) && (
                <text
                  x={p.x}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#5a6761"
                >
                  {p.d.label.slice(-5)}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>
    </div>
  )
}

export function ProgressGauge({
  percent,
  label,
  tone = 'brand',
}: {
  percent: number
  label: string
  tone?: 'brand' | 'gold' | 'success' | 'warning' | 'danger'
}) {
  const clamped = Math.max(0, Math.min(100, percent))
  const colorMap = {
    brand: '#16382c',
    gold: '#c69c4b',
    success: '#1f6f4a',
    warning: '#a86411',
    danger: '#b92b2b',
  }
  return (
    <div className="stack-sm" style={{ gap: '0.3rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '0.84rem',
          fontWeight: 600,
        }}
      >
        <span>{label}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{clamped}%</span>
      </div>
      <div
        style={{
          height: '9px',
          borderRadius: '999px',
          background: '#ebe4d6',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${clamped}%`,
            height: '100%',
            background: colorMap[tone],
            borderRadius: '999px',
            transition: 'width 0.3s ease',
          }}
        />
      </div>
    </div>
  )
}
