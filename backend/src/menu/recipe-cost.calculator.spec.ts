import { describe, expect, it } from 'vitest';
import {
  calculateRecipeFinancials,
  computeEffectiveQuantity,
} from './recipe-cost.calculator.js';

describe('Recipe BOM Deterministic Financial Calculator', () => {
  it('يحسب الكمية الفعلية شاملة الهدر والتكلفة والربح الإجمالي وهامش الربح بدقة حتمية', () => {
    expect(computeEffectiveQuantity(0.25, 10)).toBe(0.275);

    const summary = calculateRecipeFinancials(60, [
      {
        id: 'r1',
        ingredientId: 'ing-1',
        ingredientCode: 'ING-LAMB',
        ingredientNameAr: 'لحم غنم',
        ingredientNameEn: 'Lamb',
        ingredientIsActive: true,
        unit: 'kg',
        unitCost: 48,
        allergenInfo: null,
        quantityRequired: 0.25, // 0.25 * 1.10 = 0.275 kg * 48 = 13.20
        wasteFactorPct: 10,
        isOptional: false,
      },
      {
        id: 'r2',
        ingredientId: 'ing-2',
        ingredientCode: 'ING-BREAD',
        ingredientNameAr: 'خبز عربي',
        ingredientNameEn: 'Pita Bread',
        ingredientIsActive: true,
        unit: 'piece',
        unitCost: 0.9,
        allergenInfo: 'غلوتين',
        quantityRequired: 2, // 2 * 0.90 = 1.80
        wasteFactorPct: 0,
        isOptional: false,
      },
    ]);

    expect(summary.costCompleteness).toBe('complete');
    expect(summary.isCompleteCostEstimate).toBe(true);
    expect(summary.totalEstimatedCost).toBe(15);
    expect(summary.estimatedGrossProfit).toBe(45);
    expect(summary.estimatedGrossMarginPct).toBe(75);
    expect(summary.missingCostIngredients).toHaveLength(0);
  });

  it('يكشف صراحةً المكونات ذات التكلفة غير المحددة (0.00) والمكونات غير النشطة', () => {
    const summary = calculateRecipeFinancials(40, [
      {
        id: 'r1',
        ingredientId: 'ing-paid',
        ingredientCode: 'ING-CHICKEN',
        ingredientNameAr: 'صدور دجاج',
        ingredientNameEn: null,
        ingredientIsActive: true,
        unit: 'kg',
        unitCost: 24,
        allergenInfo: null,
        quantityRequired: 0.25, // 6.00
        wasteFactorPct: 0,
        isOptional: false,
      },
      {
        id: 'r2',
        ingredientId: 'ing-zero',
        ingredientCode: 'ING-SPICE',
        ingredientNameAr: 'خلطة توابل خاصة',
        ingredientNameEn: null,
        ingredientIsActive: false,
        unit: 'g',
        unitCost: 0,
        allergenInfo: null,
        quantityRequired: 15,
        wasteFactorPct: 0,
        isOptional: true,
      },
    ]);

    expect(summary.costCompleteness).toBe('incomplete_missing_costs');
    expect(summary.isCompleteCostEstimate).toBe(false);
    expect(summary.totalEstimatedCost).toBe(6);
    expect(summary.estimatedGrossProfit).toBe(34);
    expect(summary.estimatedGrossMarginPct).toBe(85);
    expect(summary.missingCostIngredients).toEqual([
      {
        ingredientId: 'ing-zero',
        code: 'ING-SPICE',
        nameAr: 'خلطة توابل خاصة',
      },
    ]);
    expect(summary.inactiveIngredients).toHaveLength(1);
    expect(summary.components[1].costWarning).toContain(
      'تكلفة الوحدة غير محددة',
    );
  });

  it('يعالج الوصفة الفارغة وسعر البيع الصفري بأمان دون قسمة على صفر', () => {
    const empty = calculateRecipeFinancials(35, []);
    expect(empty.costCompleteness).toBe('empty_recipe');
    expect(empty.totalEstimatedCost).toBe(0);
    expect(empty.estimatedGrossProfit).toBeNull();
    expect(empty.estimatedGrossMarginPct).toBeNull();

    const complimentary = calculateRecipeFinancials(0, [
      {
        id: 'r1',
        ingredientId: 'ing-1',
        ingredientCode: 'ING-WATER',
        ingredientNameAr: 'مياه ضيافة',
        ingredientNameEn: null,
        ingredientIsActive: true,
        unit: 'piece',
        unitCost: 1.5,
        allergenInfo: null,
        quantityRequired: 1,
        wasteFactorPct: 0,
        isOptional: false,
      },
    ]);
    expect(complimentary.totalEstimatedCost).toBe(1.5);
    expect(complimentary.estimatedGrossProfit).toBe(-1.5);
    expect(complimentary.estimatedGrossMarginPct).toBeNull();
  });
});
