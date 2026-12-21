import Joi from 'joi';
import {
  INVENTORY_TX_TYPES,
  type InventoryTxType,
  MEASUREMENT_UNITS,
  type MeasurementUnit,
  OPERATIONAL_MOVEMENT_SUBTYPES,
  type OperationalMovementSubtype,
  STOCK_LEVEL_STATUSES,
  type StockLevelStatus,
  SUGGESTION_STATUSES,
  type SuggestionStatus,
} from './inventory.types.js';

export interface ListStockQueryDto {
  search?: string;
  stockStatus?: StockLevelStatus;
  supplierName?: string;
  isActive?: boolean;
  expiringOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface ListMovementsQueryDto {
  ingredientId?: string;
  transactionType?: InventoryTxType;
  operationalSubtype?: OperationalMovementSubtype;
  supplierName?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  pageSize?: number;
}

export interface HistoricalBalancesQueryDto {
  asOf?: string;
  ingredientId?: string;
  search?: string;
}

export interface ReceiveStockDto {
  ingredientId: string;
  quantity: number;
  unit?: MeasurementUnit;
  unitCost?: number | null;
  updateStandardCost?: boolean;
  isInitialStock?: boolean;
  supplierName?: string | null;
  invoiceReference?: string | null;
  reason?: string | null;
  idempotencyKey?: string;
}

export interface IssueStockDto {
  ingredientId: string;
  quantity: number;
  unit?: MeasurementUnit;
  destinationStation?: string | null;
  reason: string;
  idempotencyKey?: string;
}

export interface WasteOrDamageStockDto {
  ingredientId: string;
  classification: 'waste' | 'damage';
  quantity: number;
  unit?: MeasurementUnit;
  reason: string;
  idempotencyKey?: string;
}

export interface ManualAdjustmentDto {
  ingredientId: string;
  direction: 'increase' | 'decrease';
  quantity: number;
  unit?: MeasurementUnit;
  reason: string;
  idempotencyKey?: string;
}

export interface PhysicalCountDto {
  ingredientId: string;
  countedQty: number;
  unit?: MeasurementUnit;
  reason?: string;
  idempotencyKey?: string;
}

export interface UpdateThresholdsDto {
  minThreshold: number;
  criticalThreshold: number;
  targetParLevel: number;
}

export interface KitchenShortageReportDto {
  ingredientId: string;
  urgency?: 'low_stock' | 'out_of_stock';
  station?: string | null;
  notes: string;
  disableLinkedItems?: boolean;
}

export interface AcknowledgeAlertDto {
  actionNote?: string | null;
}

export interface AssignSupplierDto {
  supplierName: string;
  ingredientIds: string[];
}

export interface ReviewSuggestionDto {
  status: 'approved' | 'ordered' | 'received' | 'rejected';
  reviewNotes?: string | null;
}

export interface ListSuggestionsQueryDto {
  status?: SuggestionStatus;
}

export interface ValuationReportQueryDto {
  periodStart?: string;
  periodEnd?: string;
}

export interface SaveInventoryReportDto {
  titleAr: string;
  periodStart: string;
  periodEnd: string;
  exportFormat?: 'pdf' | 'excel' | 'json';
}

const idempotencyKeySchema = Joi.string()
  .trim()
  .pattern(/^[A-Za-z0-9_:-]{8,128}$/)
  .messages({
    'string.pattern.base':
      'يجب أن يتكون مفتاح منع التكرار (Idempotency Key) من 8 إلى 128 محرفاً (أحرف إنجليزية، أرقام، -، _، :)',
  });

const positiveQtySchema = Joi.number()
  .greater(0)
  .max(1_000_000)
  .precision(3)
  .required();

const isoDateOnlySchema = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);

const isoTimestampStrictSchema = Joi.string()
  .trim()
  .pattern(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/,
  )
  .custom((val: string, helpers) => {
    if (Number.isNaN(Date.parse(val))) {
      return helpers.error('any.invalid');
    }
    return val;
  });

export const listStockQuerySchema = Joi.object<ListStockQueryDto>({
  search: Joi.string().trim().max(120).allow('').optional(),
  stockStatus: Joi.string()
    .valid(...STOCK_LEVEL_STATUSES)
    .optional(),
  supplierName: Joi.string().trim().max(160).allow('').optional(),
  isActive: Joi.boolean().optional(),
  expiringOnly: Joi.boolean().optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(15),
});

export const listMovementsQuerySchema = Joi.object<ListMovementsQueryDto>({
  ingredientId: Joi.string().uuid().optional(),
  transactionType: Joi.string()
    .valid(...INVENTORY_TX_TYPES)
    .optional(),
  operationalSubtype: Joi.string()
    .valid(...OPERATIONAL_MOVEMENT_SUBTYPES)
    .optional(),
  supplierName: Joi.string().trim().max(160).allow('').optional(),
  fromDate: isoDateOnlySchema.optional(),
  toDate: isoDateOnlySchema.optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
});

export const historicalBalancesQuerySchema =
  Joi.object<HistoricalBalancesQueryDto>({
    asOf: Joi.alternatives()
      .try(isoDateOnlySchema, isoTimestampStrictSchema)
      .optional(),
    ingredientId: Joi.string().uuid().optional(),
    search: Joi.string().trim().max(120).allow('').optional(),
  });

export const receiveStockSchema = Joi.object<ReceiveStockDto>({
  ingredientId: Joi.string().uuid().required(),
  quantity: positiveQtySchema,
  unit: Joi.string()
    .valid(...MEASUREMENT_UNITS)
    .optional(),
  unitCost: Joi.number().min(0).max(1_000_000).precision(2).allow(null).optional(),
  updateStandardCost: Joi.boolean().default(true),
  isInitialStock: Joi.boolean().default(false),
  supplierName: Joi.string().trim().max(160).allow(null, '').optional(),
  invoiceReference: Joi.string().trim().max(120).allow(null, '').optional(),
  reason: Joi.string().trim().max(400).allow(null, '').optional(),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const issueStockSchema = Joi.object<IssueStockDto>({
  ingredientId: Joi.string().uuid().required(),
  quantity: positiveQtySchema,
  unit: Joi.string()
    .valid(...MEASUREMENT_UNITS)
    .optional(),
  destinationStation: Joi.string().trim().max(120).allow(null, '').optional(),
  reason: Joi.string().trim().min(2).max(400).required(),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const wasteOrDamageStockSchema = Joi.object<WasteOrDamageStockDto>({
  ingredientId: Joi.string().uuid().required(),
  classification: Joi.string().valid('waste', 'damage').required(),
  quantity: positiveQtySchema,
  unit: Joi.string()
    .valid(...MEASUREMENT_UNITS)
    .optional(),
  reason: Joi.string().trim().min(3).max(400).required(),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const manualAdjustmentSchema = Joi.object<ManualAdjustmentDto>({
  ingredientId: Joi.string().uuid().required(),
  direction: Joi.string().valid('increase', 'decrease').required(),
  quantity: positiveQtySchema,
  unit: Joi.string()
    .valid(...MEASUREMENT_UNITS)
    .optional(),
  reason: Joi.string().trim().min(3).max(400).required(),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const physicalCountSchema = Joi.object<PhysicalCountDto>({
  ingredientId: Joi.string().uuid().required(),
  countedQty: Joi.number().min(0).max(1_000_000).precision(3).required(),
  unit: Joi.string()
    .valid(...MEASUREMENT_UNITS)
    .optional(),
  reason: Joi.string()
    .trim()
    .min(3)
    .max(400)
    .default('جرد فعلي للمستودع ومطابقة الرصيد'),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const updateThresholdsSchema = Joi.object<UpdateThresholdsDto>({
  minThreshold: Joi.number().min(0).max(1_000_000).precision(3).required(),
  criticalThreshold: Joi.number().min(0).max(1_000_000).precision(3).required(),
  targetParLevel: Joi.number().min(0).max(1_000_000).precision(3).required(),
}).custom((val: UpdateThresholdsDto, helpers) => {
  if (val.criticalThreshold > val.minThreshold) {
    return helpers.error('any.custom', {
      message: 'يجب ألا يتجاوز الحد الحرج (Critical) الحد الأدنى للتنبيه (Minimum)',
    });
  }
  if (val.targetParLevel < val.minThreshold) {
    return helpers.error('any.custom', {
      message:
        'يجب أن يكون المستوى المستهدف للتخزين (Target Par Level) مساوياً أو أكبر من الحد الأدنى',
    });
  }
  return val;
});

export const kitchenShortageReportSchema =
  Joi.object<KitchenShortageReportDto>({
    ingredientId: Joi.string().uuid().required(),
    urgency: Joi.string()
      .valid('low_stock', 'out_of_stock')
      .default('low_stock'),
    station: Joi.string().trim().max(100).allow(null, '').optional(),
    notes: Joi.string().trim().min(3).max(400).required(),
    disableLinkedItems: Joi.boolean().optional(),
  });

export const acknowledgeAlertSchema = Joi.object<AcknowledgeAlertDto>({
  actionNote: Joi.string().trim().max(300).allow(null, '').optional(),
});

export const assignSupplierSchema = Joi.object<AssignSupplierDto>({
  supplierName: Joi.string().trim().min(2).max(160).required(),
  ingredientIds: Joi.array()
    .items(Joi.string().uuid())
    .min(1)
    .max(100)
    .unique()
    .required(),
});

export const reviewSuggestionSchema = Joi.object<ReviewSuggestionDto>({
  status: Joi.string()
    .valid('approved', 'ordered', 'received', 'rejected')
    .required(),
  reviewNotes: Joi.string().trim().max(400).allow(null, '').optional(),
});

export const listSuggestionsQuerySchema = Joi.object<ListSuggestionsQueryDto>({
  status: Joi.string()
    .valid(...SUGGESTION_STATUSES)
    .optional(),
});

export const valuationReportQuerySchema = Joi.object<ValuationReportQueryDto>({
  periodStart: isoDateOnlySchema.optional(),
  periodEnd: isoDateOnlySchema.optional(),
});

export const saveInventoryReportSchema = Joi.object<SaveInventoryReportDto>({
  titleAr: Joi.string().trim().min(3).max(180).required(),
  periodStart: isoDateOnlySchema.required(),
  periodEnd: isoDateOnlySchema.required(),
  exportFormat: Joi.string().valid('pdf', 'excel', 'json').default('json'),
}).custom((val: SaveInventoryReportDto, helpers) => {
  if (val.periodEnd < val.periodStart) {
    return helpers.error('any.custom', {
      message: 'تاريخ نهاية التقرير يجب أن يكون مساوياً أو لاحقاً لتاريخ البداية',
    });
  }
  return val;
});
