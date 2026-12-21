export const MEASUREMENT_UNITS = [
  'kg',
  'g',
  'liter',
  'ml',
  'piece',
  'portion',
  'pack',
] as const

export type MeasurementUnit = (typeof MEASUREMENT_UNITS)[number]

export const MEASUREMENT_UNIT_LABELS_AR: Record<MeasurementUnit, string> = {
  kg: 'كيلوغرام (kg)',
  g: 'غرام (g)',
  liter: 'لتر (L)',
  ml: 'ملليلتر (ml)',
  piece: 'قطعة',
  portion: 'حصة',
  pack: 'عبوة',
}

export const STORAGE_CATEGORY_LABELS_AR: Record<string, string> = {
  dry: 'تخزين جاف (Dry)',
  chilled: 'مبرد (Chilled)',
  frozen: 'مجمد (Frozen)',
  produce: 'خضار وفواكه طازجة',
  beverage: 'مشروبات وسوائل',
  spices: 'بهارات وتوابل',
}

export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface MenuCategory {
  id: string
  slug: string
  nameAr: string
  nameEn: string | null
  descriptionAr: string | null
  displayOrder: number
  isActive: boolean
  itemsCount: number
  activeItemsCount: number
  createdAt: string
  updatedAt: string
}

export interface PublicMenuCategory {
  id: string
  slug: string
  nameAr: string
  nameEn: string | null
  descriptionAr: string | null
  displayOrder: number
  availableItemsCount: number
}

export interface PublicMenuIngredient {
  id: string
  nameAr: string
  nameEn: string | null
  isOptional: boolean
  allergenInfo: string | null
}

export interface PublicMenuItem {
  id: string
  categoryId: string
  categorySlug: string
  categoryNameAr: string
  categoryNameEn: string | null
  nameAr: string
  nameEn: string | null
  descriptionAr: string | null
  price: number
  prepTimeMinutes: number
  calories: number | null
  imageUrl: string | null
  tags: string[]
  isFeatured: boolean
  averageRating: number
  ratingsCount: number
  allergens: string[]
  ingredients?: PublicMenuIngredient[]
}

export interface PublicMenuCatalog {
  categories: PublicMenuCategory[]
  items: PublicMenuItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export type CostCompletenessStatus =
  | 'complete'
  | 'incomplete_missing_costs'
  | 'empty_recipe'

export interface StaffMenuItem {
  id: string
  categoryId: string
  categorySlug: string
  categoryNameAr: string
  categoryIsActive: boolean
  sku: string
  nameAr: string
  nameEn: string | null
  descriptionAr: string | null
  price: number
  prepTimeMinutes: number
  calories: number | null
  imageUrl: string | null
  tags: string[]
  isAvailable: boolean
  isFeatured: boolean
  autoDisabledReason: string | null
  averageRating: number
  ratingsCount: number
  popularityScore: number
  recipeComponentsCount: number
  allergens: string[]
  financialSummary: {
    estimatedCost: number | null
    estimatedGrossProfit: number | null
    estimatedGrossMarginPct: number | null
    costCompleteness: CostCompletenessStatus
  } | null
  createdAt: string
  updatedAt: string
}

export interface IngredientItem {
  id: string
  code: string
  nameAr: string
  nameEn: string | null
  unit: MeasurementUnit
  unitLabelAr: string
  unitCost: number
  storageCategory: string
  allergenInfo: string | null
  isPerishable: boolean
  shelfLifeDays: number | null
  supplierName: string | null
  isActive: boolean
  usedInRecipesCount: number
  createdAt: string
  updatedAt: string
}

export interface MissingCostIngredientRef {
  ingredientId: string
  code: string
  nameAr: string
}

export interface KitchenRecipeComponent {
  id: string
  ingredientId: string
  ingredientCode: string
  ingredientNameAr: string
  ingredientNameEn: string | null
  ingredientIsActive: boolean
  unit: MeasurementUnit
  unitLabelAr: string
  quantityRequired: number
  wasteFactorPct: number
  effectiveQuantity: number
  isOptional: boolean
  allergenInfo: string | null
}

export interface AdminRecipeComponent extends KitchenRecipeComponent {
  unitCost: number
  hasConfiguredCost: boolean
  lineCost: number
  costWarning: string | null
}

export interface KitchenRecipe {
  viewMode: 'operational'
  menuItemId: string
  menuItemSku: string
  menuItemNameAr: string
  prepTimeMinutes: number
  isAvailable: boolean
  components: KitchenRecipeComponent[]
}

export interface AdminRecipe {
  viewMode: 'financial'
  menuItemId: string
  menuItemSku: string
  menuItemNameAr: string
  prepTimeMinutes: number
  isAvailable: boolean
  sellingPrice: number
  totalEstimatedCost: number
  estimatedGrossProfit: number | null
  estimatedGrossMarginPct: number | null
  costCompleteness: CostCompletenessStatus
  isCompleteCostEstimate: boolean
  missingCostIngredients: MissingCostIngredientRef[]
  inactiveIngredients: MissingCostIngredientRef[]
  components: AdminRecipeComponent[]
}

export type RecipeResponse = KitchenRecipe | AdminRecipe

export interface MenuDashboardSummary {
  totalCategories: number
  activeCategories: number
  totalMenuItems: number
  availableMenuItems: number
  unavailableMenuItems: number
  featuredMenuItems: number
  itemsWithRecipes: number
  itemsWithoutRecipes: number
  totalIngredients: number
  activeIngredients: number
}
