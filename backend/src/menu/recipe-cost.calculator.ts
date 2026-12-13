import {
  type AdminRecipeComponentDto,
  type CostCompletenessStatus,
  MEASUREMENT_UNIT_LABELS_AR,
  type MeasurementUnit,
  type MissingCostIngredientRef,
} from './menu.types.js';

export interface RawRecipeIngredientRow {
  id: string;
  ingredientId: string;
  ingredientCode: string;
  ingredientNameAr: string;
  ingredientNameEn: string | null;
  ingredientIsActive: boolean;
  unit: MeasurementUnit;
  unitCost: number | null;
  allergenInfo: string | null;
  quantityRequired: number;
  wasteFactorPct: number;
  isOptional: boolean;
}

export interface CalculatedRecipeFinancials {
  sellingPrice: number;
  totalEstimatedCost: number;
  estimatedGrossProfit: number | null;
  estimatedGrossMarginPct: number | null;
  costCompleteness: CostCompletenessStatus;
  isCompleteCostEstimate: boolean;
  missingCostIngredients: MissingCostIngredientRef[];
  inactiveIngredients: MissingCostIngredientRef[];
  components: AdminRecipeComponentDto[];
}

function roundTo3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * يحسب الكمية الفعلية المطلوبة شاملة نسبة الهدر التحضيري بدقة 3 خانات عشرية
 * بما يتطابق حرفياً مع دالة PostgreSQL الذرية (sync_menu_availability_for_ingredients / create_order_atomic).
 */
export function computeEffectiveQuantity(
  quantityRequired: number,
  wasteFactorPct: number,
): number {
  return roundTo3(quantityRequired * (1 + wasteFactorPct / 100));
}

/**
 * محرك حساب تكلفة الوصفة وهامش الربح الإجمالي الحتمي (Deterministic Financial Engine).
 * - لا يعتمد إطلاقاً على أي نموذج ذكاء اصطناعي.
 * - يعالج المكونات ذات التكلفة الصفرية/المفقودة والمكونات غير النشطة بشكل صريح.
 */
export function calculateRecipeFinancials(
  sellingPriceRaw: number,
  rows: readonly RawRecipeIngredientRow[],
): CalculatedRecipeFinancials {
  const sellingPrice = roundTo2(Math.max(0, sellingPriceRaw));

  if (rows.length === 0) {
    return {
      sellingPrice,
      totalEstimatedCost: 0,
      estimatedGrossProfit: null,
      estimatedGrossMarginPct: null,
      costCompleteness: 'empty_recipe',
      isCompleteCostEstimate: false,
      missingCostIngredients: [],
      inactiveIngredients: [],
      components: [],
    };
  }

  const missingCostIngredients: MissingCostIngredientRef[] = [];
  const inactiveIngredients: MissingCostIngredientRef[] = [];
  let totalCostCents = 0;

  const components: AdminRecipeComponentDto[] = rows.map((row) => {
    const qty = roundTo3(row.quantityRequired);
    const waste = roundTo2(row.wasteFactorPct);
    const effectiveQuantity = computeEffectiveQuantity(qty, waste);
    const normalizedUnitCost =
      row.unitCost !== null && Number.isFinite(row.unitCost) && row.unitCost > 0
        ? roundTo2(row.unitCost)
        : 0;
    const hasConfiguredCost = normalizedUnitCost > 0;

    if (!hasConfiguredCost) {
      missingCostIngredients.push({
        ingredientId: row.ingredientId,
        code: row.ingredientCode,
        nameAr: row.ingredientNameAr,
      });
    }

    if (!row.ingredientIsActive) {
      inactiveIngredients.push({
        ingredientId: row.ingredientId,
        code: row.ingredientCode,
        nameAr: row.ingredientNameAr,
      });
    }

    const lineCost = hasConfiguredCost
      ? roundTo2(effectiveQuantity * normalizedUnitCost)
      : 0;
    totalCostCents += Math.round(lineCost * 100);

    const warnings: string[] = [];
    if (!hasConfiguredCost) {
      warnings.push('تكلفة الوحدة غير محددة (0.00)');
    }
    if (!row.ingredientIsActive) {
      warnings.push('المكون غير نشط حالياً في الدليل');
    }

    return {
      id: row.id,
      ingredientId: row.ingredientId,
      ingredientCode: row.ingredientCode,
      ingredientNameAr: row.ingredientNameAr,
      ingredientNameEn: row.ingredientNameEn,
      ingredientIsActive: row.ingredientIsActive,
      unit: row.unit,
      unitLabelAr: MEASUREMENT_UNIT_LABELS_AR[row.unit],
      quantityRequired: qty,
      wasteFactorPct: waste,
      effectiveQuantity,
      isOptional: row.isOptional,
      allergenInfo: row.allergenInfo,
      unitCost: normalizedUnitCost,
      hasConfiguredCost,
      lineCost,
      costWarning: warnings.length > 0 ? warnings.join(' — ') : null,
    };
  });

  const totalEstimatedCost = roundTo2(totalCostCents / 100);
  const costCompleteness: CostCompletenessStatus =
    missingCostIngredients.length > 0
      ? 'incomplete_missing_costs'
      : 'complete';

  const sellingPriceCents = Math.round(sellingPrice * 100);
  const estimatedGrossProfit = roundTo2(
    (sellingPriceCents - totalCostCents) / 100,
  );
  const estimatedGrossMarginPct =
    sellingPriceCents > 0
      ? roundTo2(
          ((sellingPriceCents - totalCostCents) / sellingPriceCents) * 100,
        )
      : null;

  return {
    sellingPrice,
    totalEstimatedCost,
    estimatedGrossProfit,
    estimatedGrossMarginPct,
    costCompleteness,
    isCompleteCostEstimate: costCompleteness === 'complete',
    missingCostIngredients,
    inactiveIngredients,
    components,
  };
}
