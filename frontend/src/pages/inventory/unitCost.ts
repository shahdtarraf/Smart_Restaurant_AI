import type { MeasurementUnit } from '../../types/inventory'

/** معامل التحويل إلى الوحدة الأساسية (g لعائلة الكتلة، ml لعائلة الحجم). */
const BASE_FACTOR: Record<string, { family: string; factor: number }> = {
  kg: { family: 'mass', factor: 1000 },
  g: { family: 'mass', factor: 1 },
  liter: { family: 'volume', factor: 1000 },
  ml: { family: 'volume', factor: 1 },
  piece: { family: 'piece', factor: 1 },
  portion: { family: 'portion', factor: 1 },
  pack: { family: 'pack', factor: 1 },
}

/** مطابق لـ conversionFactor في الخادم: fromUnit -> وحدة المكون. */
export function getConversionFactor(
  fromUnit: MeasurementUnit,
  ingredientUnit: MeasurementUnit,
): number | null {
  const from = BASE_FACTOR[fromUnit]
  const target = BASE_FACTOR[ingredientUnit]
  if (!from || !target || from.family !== target.family) return null
  return from.factor / target.factor
}

function roundTo(value: number, digits: number): number {
  const p = 10 ** digits
  return Math.round((value + Number.EPSILON) * p) / p
}

/** تكلفة المعيارية (لكل وحدة المكون) معبّراً عنها لكل وحدة إدخال، حتى 4 خانات. */
export function standardCostPerInputUnit(
  standardCost: number,
  inputUnit: MeasurementUnit,
  ingredientUnit: MeasurementUnit,
): number | null {
  const factor = getConversionFactor(inputUnit, ingredientUnit)
  if (factor === null || !Number.isFinite(standardCost)) return null
  return roundTo(standardCost * factor, 4)
}

/** التكلفة المخزّنة فعلياً لكل وحدة المكون كما يحسبها الخادم (تقريب خانتين). */
export function normalizedCostPerIngredientUnit(
  costPerInputUnit: number,
  inputUnit: MeasurementUnit,
  ingredientUnit: MeasurementUnit,
): number | null {
  const factor = getConversionFactor(inputUnit, ingredientUnit)
  if (factor === null || !Number.isFinite(costPerInputUnit)) return null
  return roundTo(costPerInputUnit / factor, 2)
}

/** هل تختلف التكلفة الجديدة عن المعيارية بأكثر من 10 أضعاف (احتمال خطأ وحدة)؟ */
export function isSuspiciousCostChange(
  normalizedCost: number,
  standardCost: number | null,
  ratio = 10,
): boolean {
  if (standardCost === null || standardCost <= 0 || normalizedCost <= 0) {
    return false
  }
  const r = normalizedCost / standardCost
  return r > ratio || r < 1 / ratio
}
