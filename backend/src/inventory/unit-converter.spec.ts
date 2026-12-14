import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { convertQuantityToIngredientUnit } from './unit-converter.js';

describe('Inventory Deterministic Unit Converter', () => {
  it('يحوّل وحدات الكتلة (kg <-> g) بدقة عشرية ثلاثية ويضبط تكلفة الوحدة تناسبياً', () => {
    // 2500 غرام لمكون وحدته الأساسية كيلوغرام = 2.500 كغ
    // إذا كانت تكلفة الغرام الواحد 0.01 ل.س فإن تكلفة الكيلوغرام = 10.00 ل.س
    const gToKg = convertQuantityToIngredientUnit({
      quantity: 2500,
      fromUnit: 'g',
      targetIngredientUnit: 'kg',
      unitCostPerFromUnit: 0.01,
    });
    expect(gToKg.normalizedQuantity).toBe(2.5);
    expect(gToKg.conversionFactor).toBe(0.001);
    expect(gToKg.normalizedUnitCost).toBe(10);

    // 1.75 كيلوغرام لمكون وحدته الأساسية غرام = 1750 غرام
    const kgToG = convertQuantityToIngredientUnit({
      quantity: 1.75,
      fromUnit: 'kg',
      targetIngredientUnit: 'g',
      unitCostPerFromUnit: 20,
    });
    expect(kgToG.normalizedQuantity).toBe(1750);
    expect(kgToG.conversionFactor).toBe(1000);
    expect(kgToG.normalizedUnitCost).toBe(0.02);
  });

  it('يحوّل وحدات الحجم (liter <-> ml) بدقة ويقبل تطابق الوحدات المنفصلة (piece, portion, pack)', () => {
    const mlToLiter = convertQuantityToIngredientUnit({
      quantity: 750,
      fromUnit: 'ml',
      targetIngredientUnit: 'liter',
      unitCostPerFromUnit: 0.04,
    });
    expect(mlToLiter.normalizedQuantity).toBe(0.75);
    expect(mlToLiter.normalizedUnitCost).toBe(40);

    const literToMl = convertQuantityToIngredientUnit({
      quantity: 2.25,
      fromUnit: 'liter',
      targetIngredientUnit: 'ml',
    });
    expect(literToMl.normalizedQuantity).toBe(2250);
    expect(literToMl.normalizedUnitCost).toBeNull();

    const samePiece = convertQuantityToIngredientUnit({
      quantity: 24,
      fromUnit: 'piece',
      targetIngredientUnit: 'piece',
      unitCostPerFromUnit: 1.5,
    });
    expect(samePiece.normalizedQuantity).toBe(24);
    expect(samePiece.normalizedUnitCost).toBe(1.5);
  });

  it('يرفض التحويل بين عائلات قياس غير متوافقة فيزيائياً (مثل kg -> liter أو piece -> pack)', () => {
    expect(() =>
      convertQuantityToIngredientUnit({
        quantity: 5,
        fromUnit: 'kg',
        targetIngredientUnit: 'liter',
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      convertQuantityToIngredientUnit({
        quantity: 10,
        fromUnit: 'piece',
        targetIngredientUnit: 'pack',
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      convertQuantityToIngredientUnit({
        quantity: 100,
        fromUnit: 'g',
        targetIngredientUnit: 'portion',
      }),
    ).toThrow(BadRequestException);
  });

  it('يرفض الكميات الصفرية أو السالبة والكميات الضئيلة التي تؤول إلى 0.000 بعد التقريب', () => {
    expect(() =>
      convertQuantityToIngredientUnit({
        quantity: 0,
        fromUnit: 'kg',
        targetIngredientUnit: 'kg',
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      convertQuantityToIngredientUnit({
        quantity: -3,
        fromUnit: 'kg',
        targetIngredientUnit: 'kg',
      }),
    ).toThrow(BadRequestException);

    // 0.2 غرام = 0.0002 كغ -> تؤول إلى 0.000 بعد التقريب لـ 3 خانات عشرية
    expect(() =>
      convertQuantityToIngredientUnit({
        quantity: 0.2,
        fromUnit: 'g',
        targetIngredientUnit: 'kg',
      }),
    ).toThrow(BadRequestException);
  });
});
