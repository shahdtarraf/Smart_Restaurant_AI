import Joi from 'joi';
import { MEASUREMENT_UNITS, type MeasurementUnit } from './menu.types.js';

export interface CreateCategoryDto {
  slug?: string;
  nameAr: string;
  nameEn?: string | null;
  descriptionAr?: string | null;
  displayOrder?: number;
  isActive?: boolean;
}

export interface UpdateCategoryDto {
  slug?: string;
  nameAr?: string;
  nameEn?: string | null;
  descriptionAr?: string | null;
  displayOrder?: number;
  isActive?: boolean;
}

export interface ListCategoriesQueryDto {
  search?: string;
  isActive?: boolean;
}

export interface DeleteCategoryQueryDto {
  reassignToCategoryId?: string;
}

export interface CreateMenuItemDto {
  categoryId: string;
  sku?: string;
  nameAr: string;
  nameEn?: string | null;
  descriptionAr?: string | null;
  price: number;
  prepTimeMinutes: number;
  calories?: number | null;
  imageUrl?: string | null;
  tags?: string[];
  isAvailable?: boolean;
  isFeatured?: boolean;
}

export interface UpdateMenuItemDto {
  categoryId?: string;
  sku?: string;
  nameAr?: string;
  nameEn?: string | null;
  descriptionAr?: string | null;
  price?: number;
  prepTimeMinutes?: number;
  calories?: number | null;
  imageUrl?: string | null;
  tags?: string[];
  isAvailable?: boolean;
  isFeatured?: boolean;
  autoDisabledReason?: string | null;
}

export interface ToggleItemAvailabilityDto {
  isAvailable: boolean;
  reason?: string | null;
}

export interface ListMenuItemsQueryDto {
  search?: string;
  categoryId?: string;
  isAvailable?: boolean;
  isFeatured?: boolean;
  page?: number;
  pageSize?: number;
}

export interface PublicMenuQueryDto {
  search?: string;
  categoryId?: string;
  featuredOnly?: boolean;
  maxPrice?: number;
  page?: number;
  pageSize?: number;
}

export interface CreateIngredientDto {
  code?: string;
  nameAr: string;
  nameEn?: string | null;
  unit: MeasurementUnit;
  unitCost?: number;
  storageCategory?: string;
  allergenInfo?: string | null;
  isPerishable?: boolean;
  shelfLifeDays?: number | null;
  supplierName?: string | null;
  isActive?: boolean;
}

export interface UpdateIngredientDto {
  code?: string;
  nameAr?: string;
  nameEn?: string | null;
  unit?: MeasurementUnit;
  unitCost?: number;
  storageCategory?: string;
  allergenInfo?: string | null;
  isPerishable?: boolean;
  shelfLifeDays?: number | null;
  supplierName?: string | null;
  isActive?: boolean;
}

export interface ListIngredientsQueryDto {
  search?: string;
  unit?: MeasurementUnit;
  isActive?: boolean;
  isPerishable?: boolean;
  page?: number;
  pageSize?: number;
}

export interface RecipeComponentInputDto {
  ingredientId: string;
  quantityRequired: number;
  wasteFactorPct?: number;
  isOptional?: boolean;
}

export interface ReplaceRecipeDto {
  components: RecipeComponentInputDto[];
}

export interface UpdateRecipeComponentDto {
  quantityRequired?: number;
  wasteFactorPct?: number;
  isOptional?: boolean;
}

const slugSchema = Joi.string()
  .trim()
  .lowercase()
  .min(2)
  .max(64)
  .pattern(/^[a-z0-9_-]+$/)
  .messages({
    'string.pattern.base':
      'يجب أن يتكون المعرّف النصي (slug) من أحرف إنجليزية صغيرة أو أرقام أو شرطة فقط',
  });

const skuSchema = Joi.string()
  .trim()
  .uppercase()
  .min(2)
  .max(32)
  .pattern(/^[A-Z0-9_-]+$/);

const priceSchema = Joi.number()
  .min(0)
  .max(100_000)
  .precision(2)
  .strict(false)
  .messages({
    'number.min': 'لا يجوز أن يكون سعر البيع سالباً',
    'number.max': 'سعر البيع يتجاوز السقف المسموح به',
  });

const imageUrlSchema = Joi.string()
  .trim()
  .uri({ scheme: ['https', 'http'] })
  .max(2048)
  .allow(null, '');

export const createCategorySchema = Joi.object<CreateCategoryDto>({
  slug: slugSchema.optional(),
  nameAr: Joi.string().trim().min(2).max(120).required(),
  nameEn: Joi.string().trim().min(2).max(120).allow(null, '').optional(),
  descriptionAr: Joi.string().trim().max(600).allow(null, '').optional(),
  displayOrder: Joi.number().integer().min(0).max(10_000).default(0),
  isActive: Joi.boolean().default(true),
});

export const updateCategorySchema = Joi.object<UpdateCategoryDto>({
  slug: slugSchema.optional(),
  nameAr: Joi.string().trim().min(2).max(120).optional(),
  nameEn: Joi.string().trim().min(2).max(120).allow(null, '').optional(),
  descriptionAr: Joi.string().trim().max(600).allow(null, '').optional(),
  displayOrder: Joi.number().integer().min(0).max(10_000).optional(),
  isActive: Joi.boolean().optional(),
}).min(1);

export const listCategoriesQuerySchema = Joi.object<ListCategoriesQueryDto>({
  search: Joi.string().trim().max(120).allow('').optional(),
  isActive: Joi.boolean().optional(),
});

export const deleteCategoryQuerySchema = Joi.object<DeleteCategoryQueryDto>({
  reassignToCategoryId: Joi.string().uuid().optional(),
});

export const createMenuItemSchema = Joi.object<CreateMenuItemDto>({
  categoryId: Joi.string().uuid().required(),
  sku: skuSchema.optional(),
  nameAr: Joi.string().trim().min(2).max(140).required(),
  nameEn: Joi.string().trim().min(2).max(140).allow(null, '').optional(),
  descriptionAr: Joi.string().trim().max(1000).allow(null, '').optional(),
  price: priceSchema.required(),
  prepTimeMinutes: Joi.number().integer().min(1).max(240).required(),
  calories: Joi.number().integer().min(0).max(10_000).allow(null).optional(),
  imageUrl: imageUrlSchema.optional(),
  tags: Joi.array()
    .items(Joi.string().trim().min(1).max(48))
    .max(20)
    .default([]),
  isAvailable: Joi.boolean().default(true),
  isFeatured: Joi.boolean().default(false),
});

export const updateMenuItemSchema = Joi.object<UpdateMenuItemDto>({
  categoryId: Joi.string().uuid().optional(),
  sku: skuSchema.optional(),
  nameAr: Joi.string().trim().min(2).max(140).optional(),
  nameEn: Joi.string().trim().min(2).max(140).allow(null, '').optional(),
  descriptionAr: Joi.string().trim().max(1000).allow(null, '').optional(),
  price: priceSchema.optional(),
  prepTimeMinutes: Joi.number().integer().min(1).max(240).optional(),
  calories: Joi.number().integer().min(0).max(10_000).allow(null).optional(),
  imageUrl: imageUrlSchema.optional(),
  tags: Joi.array()
    .items(Joi.string().trim().min(1).max(48))
    .max(20)
    .optional(),
  isAvailable: Joi.boolean().optional(),
  isFeatured: Joi.boolean().optional(),
  autoDisabledReason: Joi.string().trim().max(300).allow(null, '').optional(),
}).min(1);

export const toggleItemAvailabilitySchema =
  Joi.object<ToggleItemAvailabilityDto>({
    isAvailable: Joi.boolean().required(),
    reason: Joi.string().trim().max(300).allow(null, '').optional(),
  });

export const listMenuItemsQuerySchema = Joi.object<ListMenuItemsQueryDto>({
  search: Joi.string().trim().max(120).allow('').optional(),
  categoryId: Joi.string().uuid().optional(),
  isAvailable: Joi.boolean().optional(),
  isFeatured: Joi.boolean().optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(12),
});

export const publicMenuQuerySchema = Joi.object<PublicMenuQueryDto>({
  search: Joi.string().trim().max(120).allow('').optional(),
  categoryId: Joi.string().uuid().optional(),
  featuredOnly: Joi.boolean().optional(),
  maxPrice: Joi.number().greater(0).max(100_000).optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(12),
});

export const createIngredientSchema = Joi.object<CreateIngredientDto>({
  code: skuSchema.optional(),
  nameAr: Joi.string().trim().min(2).max(140).required(),
  nameEn: Joi.string().trim().min(2).max(140).allow(null, '').optional(),
  unit: Joi.string()
    .valid(...MEASUREMENT_UNITS)
    .required(),
  unitCost: Joi.number().min(0).max(1_000_000).precision(2).default(0),
  storageCategory: Joi.string().trim().min(2).max(48).default('dry'),
  allergenInfo: Joi.string().trim().max(300).allow(null, '').optional(),
  isPerishable: Joi.boolean().default(true),
  shelfLifeDays: Joi.number()
    .integer()
    .min(1)
    .max(3650)
    .allow(null)
    .optional(),
  supplierName: Joi.string().trim().max(160).allow(null, '').optional(),
  isActive: Joi.boolean().default(true),
});

export const updateIngredientSchema = Joi.object<UpdateIngredientDto>({
  code: skuSchema.optional(),
  nameAr: Joi.string().trim().min(2).max(140).optional(),
  nameEn: Joi.string().trim().min(2).max(140).allow(null, '').optional(),
  unit: Joi.string()
    .valid(...MEASUREMENT_UNITS)
    .optional(),
  unitCost: Joi.number().min(0).max(1_000_000).precision(2).optional(),
  storageCategory: Joi.string().trim().min(2).max(48).optional(),
  allergenInfo: Joi.string().trim().max(300).allow(null, '').optional(),
  isPerishable: Joi.boolean().optional(),
  shelfLifeDays: Joi.number()
    .integer()
    .min(1)
    .max(3650)
    .allow(null)
    .optional(),
  supplierName: Joi.string().trim().max(160).allow(null, '').optional(),
  isActive: Joi.boolean().optional(),
}).min(1);

export const listIngredientsQuerySchema = Joi.object<ListIngredientsQueryDto>({
  search: Joi.string().trim().max(120).allow('').optional(),
  unit: Joi.string()
    .valid(...MEASUREMENT_UNITS)
    .optional(),
  isActive: Joi.boolean().optional(),
  isPerishable: Joi.boolean().optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(15),
});

export const recipeComponentInputSchema =
  Joi.object<RecipeComponentInputDto>({
    ingredientId: Joi.string().uuid().required(),
    quantityRequired: Joi.number()
      .greater(0)
      .max(100_000)
      .precision(3)
      .required(),
    wasteFactorPct: Joi.number().min(0).less(100).precision(2).default(0),
    isOptional: Joi.boolean().default(false),
  });

export const replaceRecipeSchema = Joi.object<ReplaceRecipeDto>({
  components: Joi.array()
    .items(recipeComponentInputSchema)
    .max(60)
    .required(),
}).custom((value: ReplaceRecipeDto, helpers) => {
  const seen = new Set<string>();
  for (const comp of value.components) {
    const key = comp.ingredientId.toLowerCase();
    if (seen.has(key)) {
      return helpers.error('any.custom', {
        message: 'لا يجوز تكرار نفس المكون أكثر من مرة في الوصفة الواحدة',
      });
    }
    seen.add(key);
  }
  return value;
});

export const updateRecipeComponentSchema =
  Joi.object<UpdateRecipeComponentDto>({
    quantityRequired: Joi.number()
      .greater(0)
      .max(100_000)
      .precision(3)
      .optional(),
    wasteFactorPct: Joi.number().min(0).less(100).precision(2).optional(),
    isOptional: Joi.boolean().optional(),
  }).min(1);
