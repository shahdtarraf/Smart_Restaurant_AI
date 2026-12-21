export const MEASUREMENT_UNITS = [
  'kg',
  'g',
  'liter',
  'ml',
  'piece',
  'portion',
  'pack',
] as const;

export type MeasurementUnit = (typeof MEASUREMENT_UNITS)[number];

export const MEASUREMENT_UNIT_LABELS_AR: Record<MeasurementUnit, string> = {
  kg: 'كيلوغرام (kg)',
  g: 'غرام (g)',
  liter: 'لتر (L)',
  ml: 'ملليلتر (ml)',
  piece: 'قطعة (piece)',
  portion: 'حصة (portion)',
  pack: 'عبوة (pack)',
};

export const STORAGE_CATEGORIES = [
  'dry',
  'chilled',
  'frozen',
  'produce',
  'beverage',
  'spices',
] as const;

export type StorageCategory = (typeof STORAGE_CATEGORIES)[number];

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface MenuCategoryDto {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string | null;
  displayOrder: number;
  isActive: boolean;
  itemsCount: number;
  activeItemsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicMenuCategoryDto {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string | null;
  displayOrder: number;
  availableItemsCount: number;
}

export interface PublicMenuIngredientDto {
  id: string;
  nameAr: string;
  nameEn: string | null;
  isOptional: boolean;
  allergenInfo: string | null;
}

/**
 * نموذج الصنف العام الموجه للزبون:
 * لا يتضمن مطلقاً أي تكاليف داخلية أو هوامش ربح أو معادلات وصفات سرية.
 */
export interface PublicMenuItemDto {
  id: string;
  categoryId: string;
  categorySlug: string;
  categoryNameAr: string;
  categoryNameEn: string | null;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string | null;
  price: number;
  prepTimeMinutes: number;
  calories: number | null;
  imageUrl: string | null;
  tags: string[];
  isFeatured: boolean;
  averageRating: number;
  ratingsCount: number;
  allergens: string[];
  ingredients?: PublicMenuIngredientDto[];
}

export interface PublicMenuCatalogDto {
  categories: PublicMenuCategoryDto[];
  items: PublicMenuItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface StaffMenuItemDto {
  id: string;
  categoryId: string;
  categorySlug: string;
  categoryNameAr: string;
  categoryIsActive: boolean;
  sku: string;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string | null;
  price: number;
  prepTimeMinutes: number;
  calories: number | null;
  imageUrl: string | null;
  tags: string[];
  isAvailable: boolean;
  isFeatured: boolean;
  autoDisabledReason: string | null;
  averageRating: number;
  ratingsCount: number;
  popularityScore: number;
  recipeComponentsCount: number;
  allergens: string[];
  /** يُعرض حصراً للمدير والمالك، ويكون null لبقية الأدوار */
  financialSummary: {
    estimatedCost: number | null;
    estimatedGrossProfit: number | null;
    estimatedGrossMarginPct: number | null;
    costCompleteness: CostCompletenessStatus;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface IngredientDto {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  unit: MeasurementUnit;
  unitLabelAr: string;
  unitCost: number;
  storageCategory: string;
  allergenInfo: string | null;
  isPerishable: boolean;
  shelfLifeDays: number | null;
  supplierName: string | null;
  isActive: boolean;
  usedInRecipesCount: number;
  createdAt: string;
  updatedAt: string;
}

export type CostCompletenessStatus =
  | 'complete'
  | 'incomplete_missing_costs'
  | 'empty_recipe';

export interface MissingCostIngredientRef {
  ingredientId: string;
  code: string;
  nameAr: string;
}

export interface KitchenRecipeComponentDto {
  id: string;
  ingredientId: string;
  ingredientCode: string;
  ingredientNameAr: string;
  ingredientNameEn: string | null;
  ingredientIsActive: boolean;
  unit: MeasurementUnit;
  unitLabelAr: string;
  quantityRequired: number;
  wasteFactorPct: number;
  effectiveQuantity: number;
  isOptional: boolean;
  allergenInfo: string | null;
}

export interface AdminRecipeComponentDto extends KitchenRecipeComponentDto {
  unitCost: number;
  hasConfiguredCost: boolean;
  lineCost: number;
  costWarning: string | null;
}

export interface KitchenRecipeDto {
  viewMode: 'operational';
  menuItemId: string;
  menuItemSku: string;
  menuItemNameAr: string;
  prepTimeMinutes: number;
  isAvailable: boolean;
  components: KitchenRecipeComponentDto[];
}

export interface AdminRecipeDto {
  viewMode: 'financial';
  menuItemId: string;
  menuItemSku: string;
  menuItemNameAr: string;
  prepTimeMinutes: number;
  isAvailable: boolean;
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

export type RecipeResponseDto = KitchenRecipeDto | AdminRecipeDto;

export interface MenuDashboardSummaryDto {
  totalCategories: number;
  activeCategories: number;
  totalMenuItems: number;
  availableMenuItems: number;
  unavailableMenuItems: number;
  featuredMenuItems: number;
  itemsWithRecipes: number;
  itemsWithoutRecipes: number;
  totalIngredients: number;
  activeIngredients: number;
}
