import type {
  AdminRecipe,
  IngredientItem,
  MeasurementUnit,
  MenuCategory,
  MenuDashboardSummary,
  PaginatedResult,
  PublicMenuCatalog,
  PublicMenuItem,
  RecipeResponse,
  StaffMenuItem,
} from '../types/menu'
import {
  apiDelete,
  apiPatch,
  apiPost,
  apiPut,
  apiRequest,
  apiUploadFormData,
} from './api'

// --- Public / Customer Menu ---
export function fetchPublicMenuApi(params?: {
  search?: string
  categoryId?: string
  featuredOnly?: boolean
  maxPrice?: number
  page?: number
  pageSize?: number
}): Promise<PublicMenuCatalog> {
  const qs = new URLSearchParams()
  if (params?.search) qs.set('search', params.search)
  if (params?.categoryId) qs.set('categoryId', params.categoryId)
  if (params?.featuredOnly) qs.set('featuredOnly', 'true')
  if (params?.maxPrice !== undefined && params.maxPrice > 0) {
    qs.set('maxPrice', String(params.maxPrice))
  }
  if (params?.page) qs.set('page', String(params.page))
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize))
  const suffix = qs.toString()
  return apiRequest<PublicMenuCatalog>(`/menu/public${suffix ? `?${suffix}` : ''}`, {
    skipAuth: true,
  })
}

export function fetchPublicMenuItemApi(id: string): Promise<PublicMenuItem> {
  return apiRequest<PublicMenuItem>(`/menu/public/items/${id}`, {
    skipAuth: true,
  })
}

// --- Dashboard Summary ---
export function fetchMenuDashboardSummaryApi(): Promise<MenuDashboardSummary> {
  return apiRequest<MenuDashboardSummary>('/menu/summary')
}

// --- Categories CRUD ---
export function fetchMenuCategoriesApi(params?: {
  search?: string
  isActive?: boolean
}): Promise<MenuCategory[]> {
  const qs = new URLSearchParams()
  if (params?.search) qs.set('search', params.search)
  if (params?.isActive !== undefined) qs.set('isActive', String(params.isActive))
  const suffix = qs.toString()
  return apiRequest<MenuCategory[]>(`/menu/categories${suffix ? `?${suffix}` : ''}`)
}

export function createMenuCategoryApi(payload: {
  slug?: string
  nameAr: string
  nameEn?: string | null
  descriptionAr?: string | null
  displayOrder?: number
  isActive?: boolean
}): Promise<MenuCategory> {
  return apiPost<MenuCategory>('/menu/categories', payload)
}

export function updateMenuCategoryApi(
  id: string,
  payload: {
    slug?: string
    nameAr?: string
    nameEn?: string | null
    descriptionAr?: string | null
    displayOrder?: number
    isActive?: boolean
  },
): Promise<MenuCategory> {
  return apiPatch<MenuCategory>(`/menu/categories/${id}`, payload)
}

export function deleteMenuCategoryApi(
  id: string,
  reassignToCategoryId?: string,
): Promise<{ deletedId: string; reassignedItemsCount: number }> {
  const qs = reassignToCategoryId
    ? `?reassignToCategoryId=${encodeURIComponent(reassignToCategoryId)}`
    : ''
  return apiDelete<{ deletedId: string; reassignedItemsCount: number }>(
    `/menu/categories/${id}${qs}`,
  )
}

// --- Staff Menu Items CRUD & Images ---
export function fetchStaffMenuItemsApi(params?: {
  search?: string
  categoryId?: string
  isAvailable?: boolean
  isFeatured?: boolean
  page?: number
  pageSize?: number
}): Promise<PaginatedResult<StaffMenuItem>> {
  const qs = new URLSearchParams()
  if (params?.search) qs.set('search', params.search)
  if (params?.categoryId) qs.set('categoryId', params.categoryId)
  if (params?.isAvailable !== undefined) {
    qs.set('isAvailable', String(params.isAvailable))
  }
  if (params?.isFeatured !== undefined) {
    qs.set('isFeatured', String(params.isFeatured))
  }
  if (params?.page) qs.set('page', String(params.page))
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize))
  const suffix = qs.toString()
  return apiRequest<PaginatedResult<StaffMenuItem>>(
    `/menu/items${suffix ? `?${suffix}` : ''}`,
  )
}

export function fetchStaffMenuItemByIdApi(id: string): Promise<StaffMenuItem> {
  return apiRequest<StaffMenuItem>(`/menu/items/${id}`)
}

export function createMenuItemApi(payload: {
  categoryId: string
  sku?: string
  nameAr: string
  nameEn?: string | null
  descriptionAr?: string | null
  price: number
  prepTimeMinutes: number
  calories?: number | null
  imageUrl?: string | null
  tags?: string[]
  isAvailable?: boolean
  isFeatured?: boolean
}): Promise<StaffMenuItem> {
  return apiPost<StaffMenuItem>('/menu/items', payload)
}

export function updateMenuItemApi(
  id: string,
  payload: {
    categoryId?: string
    sku?: string
    nameAr?: string
    nameEn?: string | null
    descriptionAr?: string | null
    price?: number
    prepTimeMinutes?: number
    calories?: number | null
    imageUrl?: string | null
    tags?: string[]
    isAvailable?: boolean
    isFeatured?: boolean
    autoDisabledReason?: string | null
  },
): Promise<StaffMenuItem> {
  return apiPatch<StaffMenuItem>(`/menu/items/${id}`, payload)
}

export function toggleMenuItemAvailabilityApi(
  id: string,
  payload: { isAvailable: boolean; reason?: string | null },
): Promise<StaffMenuItem> {
  return apiPatch<StaffMenuItem>(`/menu/items/${id}/availability`, payload)
}

export function deleteMenuItemApi(id: string): Promise<{ deletedId: string }> {
  return apiDelete<{ deletedId: string }>(`/menu/items/${id}`)
}

export function uploadMenuItemImageApi(
  id: string,
  file: File,
): Promise<StaffMenuItem> {
  const form = new FormData()
  form.append('file', file)
  return apiUploadFormData<StaffMenuItem>(`/menu/items/${id}/image`, form)
}

export function removeMenuItemImageApi(id: string): Promise<StaffMenuItem> {
  return apiDelete<StaffMenuItem>(`/menu/items/${id}/image`)
}

// --- Ingredients Catalog CRUD ---
export function fetchIngredientsApi(params?: {
  search?: string
  unit?: MeasurementUnit
  isActive?: boolean
  isPerishable?: boolean
  page?: number
  pageSize?: number
}): Promise<PaginatedResult<IngredientItem>> {
  const qs = new URLSearchParams()
  if (params?.search) qs.set('search', params.search)
  if (params?.unit) qs.set('unit', params.unit)
  if (params?.isActive !== undefined) qs.set('isActive', String(params.isActive))
  if (params?.isPerishable !== undefined) {
    qs.set('isPerishable', String(params.isPerishable))
  }
  if (params?.page) qs.set('page', String(params.page))
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize))
  const suffix = qs.toString()
  return apiRequest<PaginatedResult<IngredientItem>>(
    `/menu/ingredients${suffix ? `?${suffix}` : ''}`,
  )
}

export function createIngredientApi(payload: {
  code?: string
  nameAr: string
  nameEn?: string | null
  unit: MeasurementUnit
  unitCost?: number
  storageCategory?: string
  allergenInfo?: string | null
  isPerishable?: boolean
  shelfLifeDays?: number | null
  supplierName?: string | null
  isActive?: boolean
}): Promise<IngredientItem> {
  return apiPost<IngredientItem>('/menu/ingredients', payload)
}

export function updateIngredientApi(
  id: string,
  payload: {
    code?: string
    nameAr?: string
    nameEn?: string | null
    unit?: MeasurementUnit
    unitCost?: number
    storageCategory?: string
    allergenInfo?: string | null
    isPerishable?: boolean
    shelfLifeDays?: number | null
    supplierName?: string | null
    isActive?: boolean
  },
): Promise<IngredientItem> {
  return apiPatch<IngredientItem>(`/menu/ingredients/${id}`, payload)
}

export function deleteIngredientApi(id: string): Promise<{ deletedId: string }> {
  return apiDelete<{ deletedId: string }>(`/menu/ingredients/${id}`)
}

// --- Recipes / Bill of Materials (BOM) ---
export function fetchMenuItemRecipeApi(menuItemId: string): Promise<RecipeResponse> {
  return apiRequest<RecipeResponse>(`/menu/items/${menuItemId}/recipe`)
}

export function replaceMenuItemRecipeApi(
  menuItemId: string,
  components: Array<{
    ingredientId: string
    quantityRequired: number
    wasteFactorPct?: number
    isOptional?: boolean
  }>,
): Promise<AdminRecipe> {
  return apiPut<AdminRecipe>(`/menu/items/${menuItemId}/recipe`, { components })
}

export function addRecipeComponentApi(
  menuItemId: string,
  payload: {
    ingredientId: string
    quantityRequired: number
    wasteFactorPct?: number
    isOptional?: boolean
  },
): Promise<AdminRecipe> {
  return apiPost<AdminRecipe>(`/menu/items/${menuItemId}/recipe/components`, payload)
}

export function updateRecipeComponentApi(
  menuItemId: string,
  ingredientId: string,
  payload: {
    quantityRequired?: number
    wasteFactorPct?: number
    isOptional?: boolean
  },
): Promise<AdminRecipe> {
  return apiPatch<AdminRecipe>(
    `/menu/items/${menuItemId}/recipe/components/${ingredientId}`,
    payload,
  )
}

export function removeRecipeComponentApi(
  menuItemId: string,
  ingredientId: string,
): Promise<AdminRecipe> {
  return apiDelete<AdminRecipe>(
    `/menu/items/${menuItemId}/recipe/components/${ingredientId}`,
  )
}
