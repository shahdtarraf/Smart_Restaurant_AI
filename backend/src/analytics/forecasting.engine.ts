import type {
  DataSufficiencyLevel,
  ForecastBacktestMetricsDto,
  ForecastPointDto,
} from './analytics.types.js';

export const ARABIC_DAY_NAMES: readonly string[] = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

export const MIN_DAYS_FOR_BASIC_FORECAST = 7;
export const MIN_DAYS_FOR_SEASONAL_FORECAST = 14;

export interface DailySeriesObservation {
  date: string; // YYYY-MM-DD
  value: number;
}

export interface StatisticalForecastOutput {
  dataSufficiency: DataSufficiencyLevel;
  forecastAvailable: boolean;
  modelUsed: string;
  modelLabelAr: string;
  explanationAr: string;
  totalForecastValue: number | null;
  dailyAverageForecast: number | null;
  errorMetrics: ForecastBacktestMetricsDto | null;
  points: ForecastPointDto[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseUtcDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addUtcDays(dateStr: string, days: number): string {
  const d = parseUtcDate(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return formatUtcDate(d);
}

/**
 * يبني سلسلة يومية متصلة من أول تاريخ مسجّل حتى تاريخ المرجع (مع ملء الأيام بلا مبيعات بصفر ضمن النطاق).
 */
export function buildContinuousDailySeries(
  observations: DailySeriesObservation[],
  endDateStr: string,
): DailySeriesObservation[] {
  if (observations.length === 0) return [];
  const sorted = [...observations].sort((a, b) => a.date.localeCompare(b.date));
  const map = new Map<string, number>();
  for (const obs of sorted) {
    map.set(obs.date, (map.get(obs.date) ?? 0) + obs.value);
  }
  const startStr = sorted[0].date;
  const lastStr =
    sorted[sorted.length - 1].date > endDateStr
      ? sorted[sorted.length - 1].date
      : endDateStr;

  const series: DailySeriesObservation[] = [];
  let cursor = startStr;
  let guard = 0;
  while (cursor <= lastStr && guard < 400) {
    series.push({ date: cursor, value: round2(map.get(cursor) ?? 0) });
    cursor = addUtcDays(cursor, 1);
    guard += 1;
  }
  return series;
}

/**
 * محرك تنبؤ إحصائي حتمي وشفاف (Zero Fabricated Metrics):
 * - أقل من 7 أيام تحتوي بيانات فعلية -> insufficient (لا يُنتج أرقاماً تنبؤية مضللة).
 * - من 7 إلى 13 يوماً -> Simple Exponential Smoothing (alpha = 0.35) مع حساب خطأ التحقق الخلفي الحقيقي (MAE / RMSE / WAPE).
 * - 14 يوماً فأكثر -> Seasonality-Adjusted Exponential Smoothing (مؤشرات أيام الأسبوع × مستوى SES) مع خطأ التحقق الخلفي الحقيقي.
 */
export function runStatisticalTimeSeriesForecast(params: {
  observations: DailySeriesObservation[];
  horizonDays: number;
  referenceEndDate: string;
  roundToInteger?: boolean;
}): StatisticalForecastOutput {
  const nonZeroDays = params.observations.filter((o) => o.value > 0).length;

  if (nonZeroDays < MIN_DAYS_FOR_BASIC_FORECAST) {
    return {
      dataSufficiency: 'insufficient',
      forecastAvailable: false,
      modelUsed: 'insufficient_data',
      modelLabelAr: 'البيانات التاريخية غير كافية للتنبؤ',
      explanationAr: `تتوفر بيانات فعلية لـ ${nonZeroDays} يوم فقط، بينما يتطلب النموذج الإحصائي وجود ${MIN_DAYS_FOR_BASIC_FORECAST} أيام فعلية على الأقل لإنتاج توقع موثوق دون تخمين. يتم عرض التحليل الوصفي المتاح فقط.`,
      totalForecastValue: null,
      dailyAverageForecast: null,
      errorMetrics: null,
      points: [],
    };
  }

  const continuous = buildContinuousDailySeries(
    params.observations,
    params.referenceEndDate,
  );
  const n = continuous.length;
  const useSeasonality =
    n >= MIN_DAYS_FOR_SEASONAL_FORECAST &&
    nonZeroDays >= MIN_DAYS_FOR_SEASONAL_FORECAST;
  const alpha = 0.35;

  // حساب مؤشرات الموسمية لأيام الأسبوع (مقيّدة في [0.5, 1.8] لمنع التضخم مع بيانات محدودة)
  const overallMean =
    continuous.reduce((acc, p) => acc + p.value, 0) / Math.max(1, n);
  const dowFactors = Array.from({ length: 7 }, () => 1);

  if (useSeasonality && overallMean > 0) {
    const sums = Array.from({ length: 7 }, () => 0);
    const counts = Array.from({ length: 7 }, () => 0);
    for (const pt of continuous) {
      const dow = parseUtcDate(pt.date).getUTCDay();
      sums[dow] += pt.value;
      counts[dow] += 1;
    }
    for (let d = 0; d < 7; d++) {
      if (counts[d] >= 2) {
        const rawFactor = sums[d] / counts[d] / overallMean;
        dowFactors[d] = Math.min(1.8, Math.max(0.5, rawFactor));
      }
    }
    // تطبيع المؤشرات بحيث يكون متوسطها = 1
    const avgFactor = dowFactors.reduce((a, b) => a + b, 0) / 7;
    if (avgFactor > 0) {
      for (let d = 0; d < 7; d++) {
        dowFactors[d] = dowFactors[d] / avgFactor;
      }
    }
  }

  // التمهيد الأسي البسيط (SES) مع تقييم خطأ الخطوة الواحدة الحقيقي (Walk-Forward Backtest)
  const deseasonalized = continuous.map((pt) => {
    const dow = parseUtcDate(pt.date).getUTCDay();
    const factor = useSeasonality ? dowFactors[dow] : 1;
    return factor > 0 ? pt.value / factor : pt.value;
  });

  let level = deseasonalized[0];
  const residuals: number[] = [];
  const actualsForWape: number[] = [];

  for (let i = 1; i < n; i++) {
    const dow = parseUtcDate(continuous[i].date).getUTCDay();
    const factor = useSeasonality ? dowFactors[dow] : 1;
    const predicted = Math.max(0, level * factor);
    const actual = continuous[i].value;

    // نبدأ احتساب أخطاء التقييم بعد فترة تهيئة أولية (3 أيام)
    if (i >= 3) {
      residuals.push(actual - predicted);
      actualsForWape.push(actual);
    }

    level = alpha * deseasonalized[i] + (1 - alpha) * level;
  }

  let errorMetrics: ForecastBacktestMetricsDto | null = null;
  let residualStdDev = 0;

  if (residuals.length > 0) {
    const absSum = residuals.reduce((acc, r) => acc + Math.abs(r), 0);
    const sqSum = residuals.reduce((acc, r) => acc + r * r, 0);
    const actualSum = actualsForWape.reduce((acc, a) => acc + Math.abs(a), 0);
    const mae = absSum / residuals.length;
    const rmse = Math.sqrt(sqSum / residuals.length);
    const wapePct = actualSum > 0 ? (absSum / actualSum) * 100 : null;
    residualStdDev = rmse;

    errorMetrics = {
      holdoutSampleSize: residuals.length,
      mae: round2(mae),
      rmse: round2(rmse),
      wapePct: wapePct === null ? null : round2(wapePct),
    };
  }

  const points: ForecastPointDto[] = [];
  const lastObservedDate = continuous[n - 1].date;
  let totalForecast = 0;

  for (let h = 1; h <= params.horizonDays; h++) {
    const forecastDate = addUtcDays(lastObservedDate, h);
    const dow = parseUtcDate(forecastDate).getUTCDay();
    const factor = useSeasonality ? dowFactors[dow] : 1;
    const rawForecast = Math.max(0, level * factor);

    // اتساع هامش التباين التدريجي مع أفق التنبؤ (sqrt(1 + (h-1)*alpha^2)) عند 90% (z=1.645)
    const horizonScale = Math.sqrt(1 + (h - 1) * alpha * alpha);
    const margin = 1.645 * residualStdDev * horizonScale;

    const val = params.roundToInteger
      ? Math.round(rawForecast)
      : round2(rawForecast);
    const lower = params.roundToInteger
      ? Math.max(0, Math.floor(rawForecast - margin))
      : round2(Math.max(0, rawForecast - margin));
    const upper = params.roundToInteger
      ? Math.ceil(rawForecast + margin)
      : round2(rawForecast + margin);

    totalForecast += val;
    points.push({
      date: forecastDate,
      dayOfWeek: dow,
      dayLabelAr: ARABIC_DAY_NAMES[dow],
      forecastValue: val,
      lowerBound: lower,
      upperBound: upper,
    });
  }

  const totalRounded = params.roundToInteger
    ? Math.round(totalForecast)
    : round2(totalForecast);
  const dailyAvg = round2(totalRounded / Math.max(1, params.horizonDays));

  return {
    dataSufficiency: useSeasonality ? 'sufficient' : 'limited',
    forecastAvailable: true,
    modelUsed: useSeasonality
      ? 'seasonal_exponential_smoothing'
      : 'simple_exponential_smoothing',
    modelLabelAr: useSeasonality
      ? 'التمهيد الأسي المعدّل بموسمية أيام الأسبوع (Seasonal SES)'
      : 'التمهيد الأسي البسيط (Simple Exponential Smoothing)',
    explanationAr: useSeasonality
      ? `تم بناء التوقع بالاعتماد على ${n} يوماً متصلاً (${nonZeroDays} يوماً بمبيعات فعلية) باستخدام التمهيد الأسي (α=0.35) مع معاملات موسمية حقيقية لأيام الأسبوع، وتقدير نطاق التباين من أخطاء الاختبار الخلفي الحقيقية (RMSE=${errorMetrics?.rmse ?? 0}).`
      : `تتوفر بيانات محدودة (${nonZeroDays} أيام فعلية؛ أقل من 14 يوماً للموسمية الأسبوعية)، لذا استُخدم التمهيد الأسي البسيط (α=0.35) مع احتساب خطأ التوقع الحقيقي من البيانات التاريخية (MAE=${errorMetrics?.mae ?? 0}).`,
    totalForecastValue: totalRounded,
    dailyAverageForecast: dailyAvg,
    errorMetrics,
    points,
  };
}
