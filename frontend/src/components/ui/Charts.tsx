import { useId, useState } from 'react'
import { formatNumber } from '../../utils/format'

export interface ChartDatum {
  label: string
  value: number
  secondaryValue?: number
  hint?: string
}

const COLORS = {
  primary: '#176a4f',
  fresh: '#2fa97a',
  accent: '#b9954a',
  grid: '#ece6d8',
  axis: '#66726c',
}

/** أرقام مختصرة للمحور: 1.2K / 3.4M */
function compact(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 1_000_000) return `${formatNumber(n / 1_000_000, { maxFractionDigits: 1 })}M`
  if (abs >= 1_000) return `${formatNumber(n / 1_000, { maxFractionDigits: 1 })}K`
  return formatNumber(n, { maxFractionDigits: 1 })
}

interface BarChartProps {
  data: ChartDatum[]
  height?: number
  barColor?: string
  accentColor?: string
  valueSuffix?: string
  emptyText?: string
}

function EmptyChart({ text }: { text: string }) {
  return (
    <div className="empty-state-box" style={{ padding: '1.5rem' }}>
      <p>{text}</p>
    </div>
  )
}

export function ResponsiveBarChart({
  data,
  height = 240,
  barColor = COLORS.primary,
  accentColor = COLORS.accent,
  valueSuffix = '',
  emptyText = 'لا توجد بيانات متاحة للرسم في هذه الفترة.',
}: BarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  if (data.length === 0) return <EmptyChart text={emptyText} />

  const maxVal = Math.max(1, ...data.map((d) => d.value))
  const width = Math.max(520, data.length * 48)
  const padLeft = 44
  const padRight = 14
  const padTop = 26
  const padBottom = 36
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom
  const barSlot = plotW / data.length
  const barW = Math.max(12, Math.min(32, barSlot * 0.56))
  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null

  return (
    <div className="stack-sm">
      <div className="chart-svg-wrap">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', minWidth: width > 600 ? width : undefined, height: `${height}px`, display: 'block' }}
          role="img"
          aria-label="مخطط بياني عمودي"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio)
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke={COLORS.grid}
                  strokeDasharray={ratio === 0 ? undefined : '3 4'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="10.5"
                  fill={COLORS.axis}
                  style={{ direction: 'ltr' }}
                >
                  {compact(maxVal * ratio)}
                </text>
              </g>
            )
          })}
          {data.map((d, idx) => {
            const h = Math.max(3, (d.value / maxVal) * plotH)
            const x = padLeft + idx * barSlot + (barSlot - barW) / 2
            const y = padTop + plotH - h
            const isPeak = d.value === maxVal && maxVal > 0
            const active = hoveredIdx === idx
            return (
              <g
                key={`${d.label}-${idx}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x={padLeft + idx * barSlot}
                  y={padTop}
                  width={barSlot}
                  height={plotH}
                  fill="transparent"
                />
                <rect
                  className="chart-bar-rect"
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx={6}
                  fill={isPeak ? accentColor : active ? COLORS.fresh : barColor}
                />
                <text
                  x={x + barW / 2}
                  y={height - 13}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill={COLORS.axis}
                >
                  {d.label.length > 10 ? d.label.slice(-5) : d.label}
                </text>
              </g>
            )
          })}
          {hovered && hoveredIdx !== null && (() => {
            const cx = padLeft + hoveredIdx * barSlot + barSlot / 2
            const cy = padTop + plotH - Math.max(3, (hovered.value / maxVal) * plotH)
            const text = `${hovered.label}: ${formatNumber(hovered.value)} ${valueSuffix}`.trim()
            const w = Math.max(96, text.length * 6.4)
            const tx = Math.min(Math.max(cx - w / 2, 4), width - w - 4)
            const ty = Math.max(cy - 38, 2)
            return (
              <g pointerEvents="none">
                <rect x={tx} y={ty} width={w} height={26} rx={7} fill="#121a17" />
                <text
                  x={tx + w / 2}
                  y={ty + 17}
                  textAnchor="middle"
                  fontSize="11.5"
                  fill="#ffffff"
                >
                  {text}
                </text>
              </g>
            )
          })()}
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
  height = 240,
  strokeColor = COLORS.primary,
  valueSuffix = '',
  emptyText = 'لا توجد بيانات اتجاهات متاحة في هذه الفترة.',
}: AreaChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const gradId = useId().replace(/:/g, '')

  if (data.length === 0) return <EmptyChart text={emptyText} />

  const maxVal = Math.max(1, ...data.map((d) => d.value))
  const width = 640
  const padLeft = 44
  const padRight = 18
  const padTop = 22
  const padBottom = 34
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const pts = data.map((d, i) => {
    const x =
      data.length === 1
        ? padLeft + plotW / 2
        : padLeft + (i / (data.length - 1)) * plotW
    const y = padTop + plotH - (d.value / maxVal) * plotH
    return { x, y, d }
  })

  const linePath = pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
  const hovered = hoveredIdx !== null ? pts[hoveredIdx] : null

  return (
    <div className="stack-sm">
      <div className="chart-svg-wrap">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: `${height}px`, display: 'block' }}
          role="img"
          aria-label="مخطط اتجاه"
        >
          <defs>
            <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={COLORS.fresh} stopOpacity="0.28" />
              <stop offset="100%" stopColor={COLORS.fresh} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map((r) => {
            const y = padTop + plotH * (1 - r)
            return (
              <g key={r}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke={COLORS.grid}
                  strokeDasharray={r === 0 ? undefined : '3 4'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="10.5"
                  fill={COLORS.axis}
                  style={{ direction: 'ltr' }}
                >
                  {compact(maxVal * r)}
                </text>
              </g>
            )
          })}
          <path d={areaPath} fill={`url(#${gradId})`} />
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.6"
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
              <circle cx={p.x} cy={p.y} r={14} fill="transparent" />
              <circle
                cx={p.x}
                cy={p.y}
                r={hoveredIdx === idx ? 6 : 3.8}
                fill={hoveredIdx === idx ? COLORS.accent : '#ffffff'}
                stroke={strokeColor}
                strokeWidth="2.2"
              />
              {(data.length <= 8 ||
                idx === 0 ||
                idx === data.length - 1 ||
                idx % Math.ceil(data.length / 6) === 0) && (
                <text
                  x={p.x}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill={COLORS.axis}
                >
                  {p.d.label.slice(-5)}
                </text>
              )}
            </g>
          ))}
          {hovered && (() => {
            const text = `${hovered.d.label}: ${formatNumber(hovered.d.value)} ${valueSuffix}`.trim()
            const w = Math.max(100, text.length * 6.4)
            const tx = Math.min(Math.max(hovered.x - w / 2, 4), width - w - 4)
            const ty = Math.max(hovered.y - 40, 2)
            return (
              <g pointerEvents="none">
                <rect x={tx} y={ty} width={w} height={26} rx={7} fill="#121a17" />
                <text
                  x={tx + w / 2}
                  y={ty + 17}
                  textAnchor="middle"
                  fontSize="11.5"
                  fill="#ffffff"
                >
                  {text}
                </text>
              </g>
            )
          })()}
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
    brand: '#176a4f',
    gold: '#b9954a',
    success: '#1c7a50',
    warning: '#b45309',
    danger: '#c0262d',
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
        <span className="num">{clamped}%</span>
      </div>
      <div
        style={{
          height: '8px',
          borderRadius: '999px',
          background: '#ece6d8',
          overflow: 'hidden',
        }}
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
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
