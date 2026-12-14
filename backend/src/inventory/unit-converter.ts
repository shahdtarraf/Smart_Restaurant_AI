import { BadRequestException } from '@nestjs/common';
import {
  MEASUREMENT_UNIT_LABELS_AR,
  type MeasurementUnit,
} from '../menu/menu.types.js';

type DimensionFamily = 'mass' | 'volume' | 'discrete_piece' | 'discrete_portion' | 'discrete_pack';

interface UnitSpec {
  family: DimensionFamily;
  toBaseFactor: number; // mass base = g, volume base = ml
}

const UNIT_SPECS: Record<MeasurementUnit, UnitSpec> = {
  kg: { family: 'mass', toBaseFactor: 1000 },
  g: { family: 'mass', toBaseFactor: 1 },
  liter: { family: 'volume', toBaseFactor: 1000 },
  ml: { family: 'volume', toBaseFactor: 1 },
  piece: { family: 'discrete_piece', toBaseFactor: 1 },
  portion: { family: 'discrete_portion', toBaseFactor: 1 },
  pack: { family: 'discrete_pack', toBaseFactor: 1 },
};

function roundTo3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface ConvertedInventoryQuantity {
  normalizedQuantity: number;
  conversionFactor: number;
  normalizedUnitCost: number | null;
}

/**
 * محرك تحويل الوحدات الحتمي للمخزون:
 * - يدعم التحويل الدقيق ضمن عائلة الكتلة (kg <-> g) وعائلة الحجم (liter <-> ml).
 * - يمنع التحويل بين عائلات فيزيائية غير متوافقة (مثل kg -> liter أو g -> piece).
 * - يضبط تكلفة الوحدة تناسبياً عند إدخال تكلفة بوحدة فرعية أو مضاعفة.
 */
export function convertQuantityToIngredientUnit(params: {
  quantity: number;
  fromUnit: MeasurementUnit;
  targetIngredientUnit: MeasurementUnit;
  unitCostPerFromUnit?: number | null;
}): ConvertedInventoryQuantity {
  const { quantity, fromUnit, targetIngredientUnit, unitCostPerFromUnit } =
    params;

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'INVALID_MOVEMENT_QUANTITY',
      message: 'يجب أن تكون كمية الحركة المخزنية رقماً موجباً أكبر من الصفر',
    });
  }

  const fromSpec = UNIT_SPECS[fromUnit];
  const targetSpec = UNIT_SPECS[targetIngredientUnit];

  if (!fromSpec || !targetSpec || fromSpec.family !== targetSpec.family) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'INCOMPATIBLE_MEASUREMENT_UNITS',
      fromUnit,
      targetIngredientUnit,
      message: `لا يمكن تحويل الكمية من وحدة (${MEASUREMENT_UNIT_LABELS_AR[fromUnit]}) إلى وحدة المكون الأساسية (${MEASUREMENT_UNIT_LABELS_AR[targetIngredientUnit]}) لاختلاف نوع القياس`,
    });
  }

  const conversionFactor = fromSpec.toBaseFactor / targetSpec.toBaseFactor;
  const normalizedQuantity = roundTo3(quantity * conversionFactor);

  if (normalizedQuantity <= 0) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'CONVERTED_QUANTITY_TOO_SMALL',
      message:
        'الكمية المدخلة صغيرة جداً وتؤول إلى 0.000 بعد التحويل لوحدة المكون الأساسية (أقل دقة مسموحة 0.001)',
    });
  }

  let normalizedUnitCost: number | null = null;
  if (
    unitCostPerFromUnit !== undefined &&
    unitCostPerFromUnit !== null &&
    Number.isFinite(unitCostPerFromUnit)
  ) {
    // إذا كان سعر 1 غرام = 0.05، فإن سعر 1 كيلوغرام = 0.05 / (1/1000) = 50.00
    normalizedUnitCost = roundTo2(unitCostPerFromUnit / conversionFactor);
  }

  return {
    normalizedQuantity,
    conversionFactor,
    normalizedUnitCost,
  };
}
