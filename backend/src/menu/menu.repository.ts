import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import { DatabaseService } from '../database/database.module.js';
import type {
  CreateCategoryDto,
  ListCategoriesQueryDto,
  ListIngredientsQueryDto,
  ListMenuItemsQueryDto,
  PublicMenuQueryDto,
  RecipeComponentInputDto,
  UpdateCategoryDto,
  UpdateIngredientDto,
  UpdateMenuItemDto,
  UpdateRecipeComponentDto,
} from './menu.schemas.js';
import {
  type IngredientDto,
  MEASUREMENT_UNIT_LABELS_AR,
  type MeasurementUnit,
  type MenuCategoryDto,
  type MenuDashboardSummaryDto,
  type PaginatedResult,
  type PublicMenuCatalogDto,
  type PublicMenuCategoryDto,
  type PublicMenuItemDto,
} from './menu.types.js';
import type { RawRecipeIngredientRow } from './recipe-cost.calculator.js';

export const MENU_REPOSITORY = Symbol('MENU_REPOSITORY');

export interface RawStaffMenuItemRecord {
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
  createdAt: string;
  updatedAt: string;
  recipeRows: RawRecipeIngredientRow[];
}

export interface MenuRepository {
  getDashboardSummary(): Promise<MenuDashboardSummaryDto>;

  // Categories
  listCategories(query?: ListCategoriesQueryDto): Promise<MenuCategoryDto[]>;
  findCategoryById(id: string): Promise<MenuCategoryDto | null>;
  createCategory(
    params: Required<Pick<CreateCategoryDto, 'nameAr'>> & {
      slug: string;
      nameEn: string | null;
      descriptionAr: string | null;
      displayOrder: number;
      isActive: boolean;
    },
  ): Promise<MenuCategoryDto>;
  updateCategory(
    id: string,
    params: UpdateCategoryDto,
  ): Promise<MenuCategoryDto | null>;
  deleteCategory(params: {
    id: string;
    reassignToCategoryId?: string;
  }): Promise<{ deletedId: string; reassignedItemsCount: number }>;

  // Menu Items
  listPublicCatalog(query: PublicMenuQueryDto): Promise<PublicMenuCatalogDto>;
  findPublicItemById(id: string): Promise<PublicMenuItemDto | null>;
  listStaffMenuItems(
    query: ListMenuItemsQueryDto,
  ): Promise<PaginatedResult<RawStaffMenuItemRecord>>;
  findStaffMenuItemById(id: string): Promise<RawStaffMenuItemRecord | null>;
  createMenuItem(params: {
    categoryId: string;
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
  }): Promise<RawStaffMenuItemRecord>;
  updateMenuItem(
    id: string,
    params: UpdateMenuItemDto,
  ): Promise<RawStaffMenuItemRecord | null>;
  deleteMenuItem(id: string): Promise<{ deletedId: string }>;

  // Ingredients Catalog
  listIngredients(
    query: ListIngredientsQueryDto,
  ): Promise<PaginatedResult<IngredientDto>>;
  findIngredientById(id: string): Promise<IngredientDto | null>;
  createIngredient(params: {
    code: string;
    nameAr: string;
    nameEn: string | null;
    unit: MeasurementUnit;
    unitCost: number;
    storageCategory: string;
    allergenInfo: string | null;
    isPerishable: boolean;
    shelfLifeDays: number | null;
    supplierName: string | null;
    isActive: boolean;
  }): Promise<IngredientDto>;
  updateIngredient(
    id: string,
    params: UpdateIngredientDto,
  ): Promise<IngredientDto | null>;
  deleteIngredient(id: string): Promise<{ deletedId: string }>;

  // Recipes / BOM
  getRecipeRowsForItem(menuItemId: string): Promise<RawRecipeIngredientRow[]>;
  replaceRecipeAtomic(
    menuItemId: string,
    components: RecipeComponentInputDto[],
  ): Promise<RawRecipeIngredientRow[]>;
  addRecipeComponent(
    menuItemId: string,
    component: RecipeComponentInputDto,
  ): Promise<RawRecipeIngredientRow[]>;
  updateRecipeComponent(
    menuItemId: string,
    ingredientId: string,
    update: UpdateRecipeComponentDto,
  ): Promise<RawRecipeIngredientRow[]>;
  removeRecipeComponent(
    menuItemId: string,
    ingredientId: string,
  ): Promise<RawRecipeIngredientRow[]>;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

interface CategoryRow extends pg.QueryResultRow {
  id: string;
  slug: string;
  name_ar: string;
  name_en: string | null;
  description_ar: string | null;
  display_order: number;
  is_active: boolean;
  items_count: string | number;
  active_items_count: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface MenuItemJoinedRow extends pg.QueryResultRow {
  id: string;
  category_id: string;
  category_slug: string;
  category_name_ar: string;
  category_name_en: string | null;
  category_is_active: boolean;
  sku: string;
  name_ar: string;
  name_en: string | null;
  description_ar: string | null;
  price: string | number;
  prep_time_minutes: number;
  calories: number | null;
  image_url: string | null;
  tags: string[] | null;
  is_available: boolean;
  is_featured: boolean;
  auto_disabled_reason: string | null;
  average_rating: string | number;
  ratings_count: number;
  popularity_score: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface IngredientRow extends pg.QueryResultRow {
  id: string;
  code: string;
  name_ar: string;
  name_en: string | null;
  unit: MeasurementUnit;
  unit_cost: string | number;
  storage_category: string;
  allergen_info: string | null;
  is_perishable: boolean;
  shelf_life_days: number | null;
  supplier_name: string | null;
  is_active: boolean;
  used_in_recipes_count: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RecipeJoinRow extends pg.QueryResultRow {
  id: string;
  menu_item_id: string;
  ingredient_id: string;
  ingredient_code: string;
  ingredient_name_ar: string;
  ingredient_name_en: string | null;
  ingredient_is_active: boolean;
  unit: MeasurementUnit;
  unit_cost: string | number;
  allergen_info: string | null;
  quantity_required: string | number;
  waste_factor_pct: string | number;
  is_optional: boolean;
}

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapCategoryRow(row: CategoryRow): MenuCategoryDto {
  return {
    id: row.id,
    slug: row.slug,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    descriptionAr: row.description_ar,
    displayOrder: Number(row.display_order),
    isActive: Boolean(row.is_active),
    itemsCount: Number(row.items_count ?? 0),
    activeItemsCount: Number(row.active_items_count ?? 0),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapIngredientRow(row: IngredientRow): IngredientDto {
  return {
    id: row.id,
    code: row.code,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    unit: row.unit,
    unitLabelAr: MEASUREMENT_UNIT_LABELS_AR[row.unit],
    unitCost: Number(row.unit_cost ?? 0),
    storageCategory: row.storage_category,
    allergenInfo: row.allergen_info,
    isPerishable: Boolean(row.is_perishable),
    shelfLifeDays:
      row.shelf_life_days !== null ? Number(row.shelf_life_days) : null,
    supplierName: row.supplier_name,
    isActive: Boolean(row.is_active),
    usedInRecipesCount: Number(row.used_in_recipes_count ?? 0),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapRecipeJoinRow(row: RecipeJoinRow): RawRecipeIngredientRow {
  return {
    id: row.id,
    ingredientId: row.ingredient_id,
    ingredientCode: row.ingredient_code,
    ingredientNameAr: row.ingredient_name_ar,
    ingredientNameEn: row.ingredient_name_en,
    ingredientIsActive: Boolean(row.ingredient_is_active),
    unit: row.unit,
    unitCost: Number(row.unit_cost ?? 0),
    allergenInfo: row.allergen_info,
    quantityRequired: Number(row.quantity_required),
    wasteFactorPct: Number(row.waste_factor_pct ?? 0),
    isOptional: Boolean(row.is_optional),
  };
}

function translatePgMenuError(error: unknown): never {
  const pgErr = error as {
    code?: string;
    constraint?: string;
    detail?: string;
  };
  if (pgErr?.code === '23505') {
    const info = `${pgErr.constraint ?? ''} ${pgErr.detail ?? ''}`.toLowerCase();
    if (info.includes('uq_menu_item_ingredient')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'DUPLICATE_RECIPE_INGREDIENT',
        message: 'هذا المكون مضاف مسبقاً في وصفة هذا الصنف',
      });
    }
    if (info.includes('slug')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'CATEGORY_SLUG_ALREADY_EXISTS',
        message: 'المعرّف النصي للفئة (slug) مستخدم مسبقاً لفئة أخرى',
      });
    }
    if (info.includes('sku')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'MENU_ITEM_SKU_ALREADY_EXISTS',
        message: 'رمز الصنف (SKU) مستخدم مسبقاً لصنف آخر',
      });
    }
    if (info.includes('code')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'INGREDIENT_CODE_ALREADY_EXISTS',
        message: 'رمز المكون مستخدم مسبقاً لمكون آخر في الدليل',
      });
    }
    throw new ConflictException({
      statusCode: 409,
      errorCode: 'UNIQUE_CONSTRAINT_VIOLATION',
      message: 'تعارض في البيانات الفريدة، يرجى التحقق من القيم المدخلة',
    });
  }

  if (pgErr?.code === '23503') {
    const info = `${pgErr.constraint ?? ''} ${pgErr.detail ?? ''}`.toLowerCase();
    if (info.includes('category_id')) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_CATEGORY_REFERENCE',
        message: 'الفئة المحددة غير موجودة أو لا يمكن حذفها لارتباط أصناف بها',
      });
    }
    if (info.includes('ingredient_id')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'INGREDIENT_REFERENCED',
        message:
          'المكون المحدد غير موجود أو لا يمكن حذفه لارتباطه بوصفات أو سجلات قائمة',
      });
    }
  }

  throw error;
}

const CATEGORY_SELECT_SQL = `
  SELECT
    c.id,
    c.slug,
    c.name_ar,
    c.name_en,
    c.description_ar,
    c.display_order,
    c.is_active,
    c.created_at,
    c.updated_at,
    COUNT(mi.id)::int AS items_count,
    COUNT(mi.id) FILTER (WHERE mi.is_available = true)::int AS active_items_count
  FROM public.menu_categories c
  LEFT JOIN public.menu_items mi ON mi.category_id = c.id
`;

const MENU_ITEM_JOIN_SQL = `
  SELECT
    mi.id,
    mi.category_id,
    c.slug AS category_slug,
    c.name_ar AS category_name_ar,
    c.name_en AS category_name_en,
    c.is_active AS category_is_active,
    mi.sku,
    mi.name_ar,
    mi.name_en,
    mi.description_ar,
    mi.price,
    mi.prep_time_minutes,
    mi.calories,
    mi.image_url,
    mi.tags,
    mi.is_available,
    mi.is_featured,
    mi.auto_disabled_reason,
    mi.average_rating,
    mi.ratings_count,
    mi.popularity_score,
    mi.created_at,
    mi.updated_at
  FROM public.menu_items mi
  JOIN public.menu_categories c ON c.id = mi.category_id
`;

const INGREDIENT_SELECT_SQL = `
  SELECT
    i.id,
    i.code,
    i.name_ar,
    i.name_en,
    i.unit,
    i.unit_cost,
    i.storage_category,
    i.allergen_info,
    i.is_perishable,
    i.shelf_life_days,
    i.supplier_name,
    i.is_active,
    i.created_at,
    i.updated_at,
    COUNT(mii.id)::int AS used_in_recipes_count
  FROM public.ingredients i
  LEFT JOIN public.menu_item_ingredients mii ON mii.ingredient_id = i.id
`;

const RECIPE_ROWS_SQL = `
  SELECT
    mii.id,
    mii.menu_item_id,
    mii.ingredient_id,
    i.code AS ingredient_code,
    i.name_ar AS ingredient_name_ar,
    i.name_en AS ingredient_name_en,
    i.is_active AS ingredient_is_active,
    i.unit,
    i.unit_cost,
    i.allergen_info,
    mii.quantity_required,
    mii.waste_factor_pct,
    mii.is_optional
  FROM public.menu_item_ingredients mii
  JOIN public.ingredients i ON i.id = mii.ingredient_id
`;

@Injectable()
export class PgMenuRepository implements MenuRepository {
  constructor(private readonly database: DatabaseService) {}

  async getDashboardSummary(): Promise<MenuDashboardSummaryDto> {
    const res = await this.database.query<{
      total_categories: number;
      active_categories: number;
      total_menu_items: number;
      available_menu_items: number;
      unavailable_menu_items: number;
      featured_menu_items: number;
      items_with_recipes: number;
      total_ingredients: number;
      active_ingredients: number;
    }>(`
      SELECT
        (SELECT COUNT(*)::int FROM public.menu_categories) AS total_categories,
        (SELECT COUNT(*)::int FROM public.menu_categories WHERE is_active = true) AS active_categories,
        (SELECT COUNT(*)::int FROM public.menu_items) AS total_menu_items,
        (SELECT COUNT(*)::int FROM public.menu_items WHERE is_available = true) AS available_menu_items,
        (SELECT COUNT(*)::int FROM public.menu_items WHERE is_available = false) AS unavailable_menu_items,
        (SELECT COUNT(*)::int FROM public.menu_items WHERE is_featured = true) AS featured_menu_items,
        (SELECT COUNT(DISTINCT menu_item_id)::int FROM public.menu_item_ingredients) AS items_with_recipes,
        (SELECT COUNT(*)::int FROM public.ingredients) AS total_ingredients,
        (SELECT COUNT(*)::int FROM public.ingredients WHERE is_active = true) AS active_ingredients
    `);

    const row = res.rows[0];
    const totalMenuItems = Number(row?.total_menu_items ?? 0);
    const itemsWithRecipes = Number(row?.items_with_recipes ?? 0);

    return {
      totalCategories: Number(row?.total_categories ?? 0),
      activeCategories: Number(row?.active_categories ?? 0),
      totalMenuItems,
      availableMenuItems: Number(row?.available_menu_items ?? 0),
      unavailableMenuItems: Number(row?.unavailable_menu_items ?? 0),
      featuredMenuItems: Number(row?.featured_menu_items ?? 0),
      itemsWithRecipes,
      itemsWithoutRecipes: Math.max(0, totalMenuItems - itemsWithRecipes),
      totalIngredients: Number(row?.total_ingredients ?? 0),
      activeIngredients: Number(row?.active_ingredients ?? 0),
    };
  }

  private async fetchCategoryByIdWithClient(
    client: QueryableClient,
    id: string,
  ): Promise<MenuCategoryDto | null> {
    const res = await client.query<CategoryRow>(
      `${CATEGORY_SELECT_SQL} WHERE c.id = $1 GROUP BY c.id LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapCategoryRow(res.rows[0]) : null;
  }

  async listCategories(
    query?: ListCategoriesQueryDto,
  ): Promise<MenuCategoryDto[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (query?.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      conditions.push(
        `(c.name_ar ILIKE $${values.length} OR COALESCE(c.name_en, '') ILIKE $${values.length} OR c.slug ILIKE $${values.length})`,
      );
    }
    if (query?.isActive !== undefined) {
      values.push(query.isActive);
      conditions.push(`c.is_active = $${values.length}`);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.database.query<CategoryRow>(
      `${CATEGORY_SELECT_SQL} ${whereSql} GROUP BY c.id ORDER BY c.display_order ASC, c.created_at ASC`,
      values,
    );
    return res.rows.map(mapCategoryRow);
  }

  async findCategoryById(id: string): Promise<MenuCategoryDto | null> {
    return this.fetchCategoryByIdWithClient(this.database, id);
  }

  async createCategory(params: {
    slug: string;
    nameAr: string;
    nameEn: string | null;
    descriptionAr: string | null;
    displayOrder: number;
    isActive: boolean;
  }): Promise<MenuCategoryDto> {
    try {
      const insertRes = await this.database.query<{ id: string }>(
        `
          INSERT INTO public.menu_categories (
            slug,
            name_ar,
            name_en,
            description_ar,
            display_order,
            is_active
          ) VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING id
        `,
        [
          params.slug,
          params.nameAr,
          params.nameEn,
          params.descriptionAr,
          params.displayOrder,
          params.isActive,
        ],
      );
      const created = await this.findCategoryById(insertRes.rows[0].id);
      if (!created) throw new Error('Failed to load created category');
      return created;
    } catch (error) {
      translatePgMenuError(error);
    }
  }

  async updateCategory(
    id: string,
    params: UpdateCategoryDto,
  ): Promise<MenuCategoryDto | null> {
    const sets: string[] = [];
    const values: unknown[] = [];

    if (params.slug !== undefined) {
      values.push(params.slug);
      sets.push(`slug = $${values.length}`);
    }
    if (params.nameAr !== undefined) {
      values.push(params.nameAr.trim());
      sets.push(`name_ar = $${values.length}`);
    }
    if (params.nameEn !== undefined) {
      values.push(
        params.nameEn && params.nameEn.trim() !== ''
          ? params.nameEn.trim()
          : null,
      );
      sets.push(`name_en = $${values.length}`);
    }
    if (params.descriptionAr !== undefined) {
      values.push(
        params.descriptionAr && params.descriptionAr.trim() !== ''
          ? params.descriptionAr.trim()
          : null,
      );
      sets.push(`description_ar = $${values.length}`);
    }
    if (params.displayOrder !== undefined) {
      values.push(params.displayOrder);
      sets.push(`display_order = $${values.length}`);
    }
    if (params.isActive !== undefined) {
      values.push(params.isActive);
      sets.push(`is_active = $${values.length}`);
    }

    if (sets.length === 0) {
      return this.findCategoryById(id);
    }

    values.push(id);
    try {
      const res = await this.database.query<{ id: string }>(
        `UPDATE public.menu_categories SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING id`,
        values,
      );
      if (res.rowCount === 0) return null;
      return this.findCategoryById(id);
    } catch (error) {
      translatePgMenuError(error);
    }
  }

  async deleteCategory(params: {
    id: string;
    reassignToCategoryId?: string;
  }): Promise<{ deletedId: string; reassignedItemsCount: number }> {
    if (
      params.reassignToCategoryId &&
      params.reassignToCategoryId === params.id
    ) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_REASSIGNMENT_TARGET',
        message: 'لا يمكن إعادة إسناد الأصناف إلى نفس الفئة المراد حذفها',
      });
    }

    return this.database.withTransaction(async (client) => {
      const catLock = await client.query<{ id: string }>(
        `SELECT id FROM public.menu_categories WHERE id = $1 FOR UPDATE`,
        [params.id],
      );
      if (catLock.rowCount === 0) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'CATEGORY_NOT_FOUND',
          message: 'لم يتم العثور على الفئة المطلوبة',
        });
      }

      const depRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.menu_items WHERE category_id = $1`,
        [params.id],
      );
      const dependentCount = Number(depRes.rows[0]?.cnt ?? 0);
      let reassignedItemsCount = 0;

      if (dependentCount > 0) {
        if (!params.reassignToCategoryId) {
          throw new ConflictException({
            statusCode: 409,
            errorCode: 'CATEGORY_HAS_DEPENDENT_ITEMS',
            dependentItemsCount: dependentCount,
            message: `لا يمكن حذف هذه الفئة لأنها تحتوي على (${dependentCount}) صنف مرتبط بها؛ حدد فئة بديلة لإعادة إسناد الأصناف بأمان أو انقل الأصناف أولاً`,
          });
        }

        const targetCat = await client.query<{ id: string }>(
          `SELECT id FROM public.menu_categories WHERE id = $1 FOR UPDATE`,
          [params.reassignToCategoryId],
        );
        if (targetCat.rowCount === 0) {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'REASSIGNMENT_CATEGORY_NOT_FOUND',
            message: 'الفئة البديلة المحددة لإعادة إسناد الأصناف غير موجودة',
          });
        }

        const moved = await client.query(
          `UPDATE public.menu_items SET category_id = $2 WHERE category_id = $1`,
          [params.id, params.reassignToCategoryId],
        );
        reassignedItemsCount = moved.rowCount ?? dependentCount;
      }

      await client.query(`DELETE FROM public.menu_categories WHERE id = $1`, [
        params.id,
      ]);

      return { deletedId: params.id, reassignedItemsCount };
    });
  }

  private async loadRecipesByItemIds(
    client: QueryableClient,
    itemIds: string[],
  ): Promise<Map<string, RawRecipeIngredientRow[]>> {
    const map = new Map<string, RawRecipeIngredientRow[]>();
    if (itemIds.length === 0) return map;

    const res = await client.query<RecipeJoinRow>(
      `${RECIPE_ROWS_SQL} WHERE mii.menu_item_id = ANY($1::uuid[]) ORDER BY i.name_ar ASC`,
      [itemIds],
    );

    for (const row of res.rows) {
      const list = map.get(row.menu_item_id) ?? [];
      list.push(mapRecipeJoinRow(row));
      map.set(row.menu_item_id, list);
    }
    return map;
  }

  private buildStaffMenuItemRecord(
    row: MenuItemJoinedRow,
    recipeRows: RawRecipeIngredientRow[],
  ): RawStaffMenuItemRecord {
    return {
      id: row.id,
      categoryId: row.category_id,
      categorySlug: row.category_slug,
      categoryNameAr: row.category_name_ar,
      categoryIsActive: Boolean(row.category_is_active),
      sku: row.sku,
      nameAr: row.name_ar,
      nameEn: row.name_en,
      descriptionAr: row.description_ar,
      price: Number(row.price),
      prepTimeMinutes: Number(row.prep_time_minutes),
      calories: row.calories !== null ? Number(row.calories) : null,
      imageUrl: row.image_url,
      tags: row.tags ?? [],
      isAvailable: Boolean(row.is_available),
      isFeatured: Boolean(row.is_featured),
      autoDisabledReason: row.auto_disabled_reason,
      averageRating: Number(row.average_rating ?? 0),
      ratingsCount: Number(row.ratings_count ?? 0),
      popularityScore: Number(row.popularity_score ?? 0),
      createdAt: toIsoString(row.created_at),
      updatedAt: toIsoString(row.updated_at),
      recipeRows,
    };
  }

  private mapPublicItem(
    row: MenuItemJoinedRow,
    recipeRows: RawRecipeIngredientRow[],
  ): PublicMenuItemDto {
    const allergens = [
      ...new Set(
        recipeRows
          .map((r) => r.allergenInfo?.trim())
          .filter((val): val is string => Boolean(val && val.length > 0)),
      ),
    ];

    return {
      id: row.id,
      categoryId: row.category_id,
      categorySlug: row.category_slug,
      categoryNameAr: row.category_name_ar,
      categoryNameEn: row.category_name_en,
      nameAr: row.name_ar,
      nameEn: row.name_en,
      descriptionAr: row.description_ar,
      price: Number(row.price),
      prepTimeMinutes: Number(row.prep_time_minutes),
      calories: row.calories !== null ? Number(row.calories) : null,
      imageUrl: row.image_url,
      tags: row.tags ?? [],
      isFeatured: Boolean(row.is_featured),
      averageRating: Number(row.average_rating ?? 0),
      ratingsCount: Number(row.ratings_count ?? 0),
      allergens,
      ingredients: recipeRows.map((r) => ({
        id: r.ingredientId,
        nameAr: r.ingredientNameAr,
        nameEn: r.ingredientNameEn,
        isOptional: r.isOptional,
        allergenInfo: r.allergenInfo,
      })),
    };
  }

  async listPublicCatalog(
    query: PublicMenuQueryDto,
  ): Promise<PublicMenuCatalogDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 12;
    const offset = (page - 1) * pageSize;

    // الفئات النشطة فقط مع عدد الأصناف المتاحة فعلياً للزبائن
    const catRes = await this.database.query<{
      id: string;
      slug: string;
      name_ar: string;
      name_en: string | null;
      description_ar: string | null;
      display_order: number;
      available_items_count: number;
    }>(`
      SELECT
        c.id,
        c.slug,
        c.name_ar,
        c.name_en,
        c.description_ar,
        c.display_order,
        COUNT(mi.id) FILTER (WHERE mi.is_available = true)::int AS available_items_count
      FROM public.menu_categories c
      LEFT JOIN public.menu_items mi ON mi.category_id = c.id
      WHERE c.is_active = true
      GROUP BY c.id
      ORDER BY c.display_order ASC, c.created_at ASC
    `);

    const categories: PublicMenuCategoryDto[] = catRes.rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      nameAr: r.name_ar,
      nameEn: r.name_en,
      descriptionAr: r.description_ar,
      displayOrder: Number(r.display_order),
      availableItemsCount: Number(r.available_items_count ?? 0),
    }));

    // شرط إلزامي للزبائن: الفئة نشطة والصنف متاح حصراً
    const conditions: string[] = ['c.is_active = true', 'mi.is_available = true'];
    const values: unknown[] = [];

    if (query.categoryId) {
      values.push(query.categoryId);
      conditions.push(`mi.category_id = $${values.length}`);
    }
    if (query.featuredOnly) {
      conditions.push(`mi.is_featured = true`);
    }
    if (query.maxPrice !== undefined) {
      values.push(query.maxPrice);
      conditions.push(`mi.price <= $${values.length}`);
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      conditions.push(
        `(mi.name_ar ILIKE $${values.length} OR COALESCE(mi.name_en, '') ILIKE $${values.length} OR COALESCE(mi.description_ar, '') ILIKE $${values.length})`,
      );
    }

    const whereSql = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await this.database.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM public.menu_items mi JOIN public.menu_categories c ON c.id = mi.category_id ${whereSql}`,
      values,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const pagedValues = [...values, pageSize, offset];
    const itemsRes = await this.database.query<MenuItemJoinedRow>(
      `
        ${MENU_ITEM_JOIN_SQL}
        ${whereSql}
        ORDER BY mi.is_featured DESC, c.display_order ASC, mi.popularity_score DESC, mi.created_at DESC
        LIMIT $${pagedValues.length - 1} OFFSET $${pagedValues.length}
      `,
      pagedValues,
    );

    const recipeMap = await this.loadRecipesByItemIds(
      this.database,
      itemsRes.rows.map((r) => r.id),
    );

    const items = itemsRes.rows.map((row) =>
      this.mapPublicItem(row, recipeMap.get(row.id) ?? []),
    );

    return {
      categories,
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async findPublicItemById(id: string): Promise<PublicMenuItemDto | null> {
    const res = await this.database.query<MenuItemJoinedRow>(
      `${MENU_ITEM_JOIN_SQL} WHERE mi.id = $1 AND c.is_active = true AND mi.is_available = true LIMIT 1`,
      [id],
    );
    const row = res.rows[0];
    if (!row) return null;

    const recipeMap = await this.loadRecipesByItemIds(this.database, [row.id]);
    return this.mapPublicItem(row, recipeMap.get(row.id) ?? []);
  }

  async listStaffMenuItems(
    query: ListMenuItemsQueryDto,
  ): Promise<PaginatedResult<RawStaffMenuItemRecord>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 12;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (query.categoryId) {
      values.push(query.categoryId);
      conditions.push(`mi.category_id = $${values.length}`);
    }
    if (query.isAvailable !== undefined) {
      values.push(query.isAvailable);
      conditions.push(`mi.is_available = $${values.length}`);
    }
    if (query.isFeatured !== undefined) {
      values.push(query.isFeatured);
      conditions.push(`mi.is_featured = $${values.length}`);
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      conditions.push(
        `(mi.name_ar ILIKE $${values.length} OR COALESCE(mi.name_en, '') ILIKE $${values.length} OR mi.sku ILIKE $${values.length})`,
      );
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await this.database.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM public.menu_items mi JOIN public.menu_categories c ON c.id = mi.category_id ${whereSql}`,
      values,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const pagedValues = [...values, pageSize, offset];
    const itemsRes = await this.database.query<MenuItemJoinedRow>(
      `
        ${MENU_ITEM_JOIN_SQL}
        ${whereSql}
        ORDER BY c.display_order ASC, mi.created_at DESC
        LIMIT $${pagedValues.length - 1} OFFSET $${pagedValues.length}
      `,
      pagedValues,
    );

    const recipeMap = await this.loadRecipesByItemIds(
      this.database,
      itemsRes.rows.map((r) => r.id),
    );

    const items = itemsRes.rows.map((row) =>
      this.buildStaffMenuItemRecord(row, recipeMap.get(row.id) ?? []),
    );

    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  private async fetchStaffMenuItemByIdWithClient(
    client: QueryableClient,
    id: string,
  ): Promise<RawStaffMenuItemRecord | null> {
    const res = await client.query<MenuItemJoinedRow>(
      `${MENU_ITEM_JOIN_SQL} WHERE mi.id = $1 LIMIT 1`,
      [id],
    );
    const row = res.rows[0];
    if (!row) return null;
    const recipeMap = await this.loadRecipesByItemIds(client, [row.id]);
    return this.buildStaffMenuItemRecord(row, recipeMap.get(row.id) ?? []);
  }

  async findStaffMenuItemById(
    id: string,
  ): Promise<RawStaffMenuItemRecord | null> {
    return this.fetchStaffMenuItemByIdWithClient(this.database, id);
  }

  async createMenuItem(params: {
    categoryId: string;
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
  }): Promise<RawStaffMenuItemRecord> {
    try {
      const insertRes = await this.database.query<{ id: string }>(
        `
          INSERT INTO public.menu_items (
            category_id,
            sku,
            name_ar,
            name_en,
            description_ar,
            price,
            prep_time_minutes,
            calories,
            image_url,
            tags,
            is_available,
            is_featured
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          RETURNING id
        `,
        [
          params.categoryId,
          params.sku,
          params.nameAr,
          params.nameEn,
          params.descriptionAr,
          params.price,
          params.prepTimeMinutes,
          params.calories,
          params.imageUrl,
          params.tags,
          params.isAvailable,
          params.isFeatured,
        ],
      );
      const created = await this.findStaffMenuItemById(insertRes.rows[0].id);
      if (!created) throw new Error('Failed to load created menu item');
      return created;
    } catch (error) {
      translatePgMenuError(error);
    }
  }

  async updateMenuItem(
    id: string,
    params: UpdateMenuItemDto,
  ): Promise<RawStaffMenuItemRecord | null> {
    const sets: string[] = [];
    const values: unknown[] = [];

    if (params.categoryId !== undefined) {
      values.push(params.categoryId);
      sets.push(`category_id = $${values.length}`);
    }
    if (params.sku !== undefined) {
      values.push(params.sku);
      sets.push(`sku = $${values.length}`);
    }
    if (params.nameAr !== undefined) {
      values.push(params.nameAr.trim());
      sets.push(`name_ar = $${values.length}`);
    }
    if (params.nameEn !== undefined) {
      values.push(
        params.nameEn && params.nameEn.trim() !== ''
          ? params.nameEn.trim()
          : null,
      );
      sets.push(`name_en = $${values.length}`);
    }
    if (params.descriptionAr !== undefined) {
      values.push(
        params.descriptionAr && params.descriptionAr.trim() !== ''
          ? params.descriptionAr.trim()
          : null,
      );
      sets.push(`description_ar = $${values.length}`);
    }
    if (params.price !== undefined) {
      values.push(params.price);
      sets.push(`price = $${values.length}`);
    }
    if (params.prepTimeMinutes !== undefined) {
      values.push(params.prepTimeMinutes);
      sets.push(`prep_time_minutes = $${values.length}`);
    }
    if (params.calories !== undefined) {
      values.push(params.calories);
      sets.push(`calories = $${values.length}`);
    }
    if (params.imageUrl !== undefined) {
      values.push(
        params.imageUrl && params.imageUrl.trim() !== ''
          ? params.imageUrl.trim()
          : null,
      );
      sets.push(`image_url = $${values.length}`);
    }
    if (params.tags !== undefined) {
      values.push(params.tags);
      sets.push(`tags = $${values.length}`);
    }
    if (params.isAvailable !== undefined) {
      values.push(params.isAvailable);
      sets.push(`is_available = $${values.length}`);
      if (params.isAvailable && params.autoDisabledReason === undefined) {
        sets.push(`auto_disabled_reason = NULL`);
      }
    }
    if (params.isFeatured !== undefined) {
      values.push(params.isFeatured);
      sets.push(`is_featured = $${values.length}`);
    }
    if (params.autoDisabledReason !== undefined) {
      values.push(
        params.autoDisabledReason && params.autoDisabledReason.trim() !== ''
          ? params.autoDisabledReason.trim()
          : null,
      );
      sets.push(`auto_disabled_reason = $${values.length}`);
    }

    if (sets.length === 0) {
      return this.findStaffMenuItemById(id);
    }

    values.push(id);
    try {
      const res = await this.database.query<{ id: string }>(
        `UPDATE public.menu_items SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING id`,
        values,
      );
      if (res.rowCount === 0) return null;
      return this.findStaffMenuItemById(id);
    } catch (error) {
      translatePgMenuError(error);
    }
  }

  async deleteMenuItem(id: string): Promise<{ deletedId: string }> {
    return this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{ id: string }>(
        `SELECT id FROM public.menu_items WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (lockRes.rowCount === 0) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'MENU_ITEM_NOT_FOUND',
          message: 'لم يتم العثور على الصنف المطلوب',
        });
      }

      const orderHistoryRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.order_items WHERE menu_item_id = $1`,
        [id],
      );
      const ordersCount = Number(orderHistoryRes.rows[0]?.cnt ?? 0);
      if (ordersCount > 0) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'MENU_ITEM_HAS_ORDER_HISTORY',
          orderReferencesCount: ordersCount,
          message: `لا يمكن حذف هذا الصنف نهائياً لوجود (${ordersCount}) سجل مبيعات مرتبط به؛ قم بأرشفته أو تعطيل توافره بدلاً من الحذف`,
        });
      }

      await client.query(`DELETE FROM public.menu_items WHERE id = $1`, [id]);
      return { deletedId: id };
    });
  }

  // --- Ingredients Catalog ---
  async listIngredients(
    query: ListIngredientsQueryDto,
  ): Promise<PaginatedResult<IngredientDto>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 15;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (query.unit) {
      values.push(query.unit);
      conditions.push(`i.unit = $${values.length}`);
    }
    if (query.isActive !== undefined) {
      values.push(query.isActive);
      conditions.push(`i.is_active = $${values.length}`);
    }
    if (query.isPerishable !== undefined) {
      values.push(query.isPerishable);
      conditions.push(`i.is_perishable = $${values.length}`);
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      conditions.push(
        `(i.name_ar ILIKE $${values.length} OR COALESCE(i.name_en, '') ILIKE $${values.length} OR i.code ILIKE $${values.length} OR COALESCE(i.supplier_name, '') ILIKE $${values.length})`,
      );
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await this.database.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM public.ingredients i ${whereSql}`,
      values,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const pagedValues = [...values, pageSize, offset];
    const rowsRes = await this.database.query<IngredientRow>(
      `
        ${INGREDIENT_SELECT_SQL}
        ${whereSql}
        GROUP BY i.id
        ORDER BY i.is_active DESC, i.name_ar ASC
        LIMIT $${pagedValues.length - 1} OFFSET $${pagedValues.length}
      `,
      pagedValues,
    );

    return {
      items: rowsRes.rows.map(mapIngredientRow),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async findIngredientById(id: string): Promise<IngredientDto | null> {
    const res = await this.database.query<IngredientRow>(
      `${INGREDIENT_SELECT_SQL} WHERE i.id = $1 GROUP BY i.id LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapIngredientRow(res.rows[0]) : null;
  }

  async createIngredient(params: {
    code: string;
    nameAr: string;
    nameEn: string | null;
    unit: MeasurementUnit;
    unitCost: number;
    storageCategory: string;
    allergenInfo: string | null;
    isPerishable: boolean;
    shelfLifeDays: number | null;
    supplierName: string | null;
    isActive: boolean;
  }): Promise<IngredientDto> {
    try {
      const createdId = await this.database.withTransaction(async (client) => {
        const insertRes = await client.query<{ id: string }>(
          `
            INSERT INTO public.ingredients (
              code,
              name_ar,
              name_en,
              unit,
              unit_cost,
              storage_category,
              allergen_info,
              is_perishable,
              shelf_life_days,
              supplier_name,
              is_active
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING id
          `,
          [
            params.code,
            params.nameAr,
            params.nameEn,
            params.unit,
            params.unitCost,
            params.storageCategory,
            params.allergenInfo,
            params.isPerishable,
            params.shelfLifeDays,
            params.supplierName,
            params.isActive,
          ],
        );
        const newId = insertRes.rows[0].id;
        await client.query(
          `INSERT INTO public.inventory_stock (ingredient_id) VALUES ($1) ON CONFLICT (ingredient_id) DO NOTHING`,
          [newId],
        );
        return newId;
      });
      const created = await this.findIngredientById(createdId);
      if (!created) throw new Error('Failed to load created ingredient');
      return created;
    } catch (error) {
      translatePgMenuError(error);
    }
  }

  async updateIngredient(
    id: string,
    params: UpdateIngredientDto,
  ): Promise<IngredientDto | null> {
    const sets: string[] = [];
    const values: unknown[] = [];

    if (params.code !== undefined) {
      values.push(params.code);
      sets.push(`code = $${values.length}`);
    }
    if (params.nameAr !== undefined) {
      values.push(params.nameAr.trim());
      sets.push(`name_ar = $${values.length}`);
    }
    if (params.nameEn !== undefined) {
      values.push(
        params.nameEn && params.nameEn.trim() !== ''
          ? params.nameEn.trim()
          : null,
      );
      sets.push(`name_en = $${values.length}`);
    }
    if (params.unit !== undefined) {
      values.push(params.unit);
      sets.push(`unit = $${values.length}`);
    }
    if (params.unitCost !== undefined) {
      values.push(params.unitCost);
      sets.push(`unit_cost = $${values.length}`);
    }
    if (params.storageCategory !== undefined) {
      values.push(params.storageCategory.trim());
      sets.push(`storage_category = $${values.length}`);
    }
    if (params.allergenInfo !== undefined) {
      values.push(
        params.allergenInfo && params.allergenInfo.trim() !== ''
          ? params.allergenInfo.trim()
          : null,
      );
      sets.push(`allergen_info = $${values.length}`);
    }
    if (params.isPerishable !== undefined) {
      values.push(params.isPerishable);
      sets.push(`is_perishable = $${values.length}`);
    }
    if (params.shelfLifeDays !== undefined) {
      values.push(params.shelfLifeDays);
      sets.push(`shelf_life_days = $${values.length}`);
    }
    if (params.supplierName !== undefined) {
      values.push(
        params.supplierName && params.supplierName.trim() !== ''
          ? params.supplierName.trim()
          : null,
      );
      sets.push(`supplier_name = $${values.length}`);
    }
    if (params.isActive !== undefined) {
      values.push(params.isActive);
      sets.push(`is_active = $${values.length}`);
    }

    if (sets.length === 0) {
      return this.findIngredientById(id);
    }

    values.push(id);
    try {
      const res = await this.database.query<{ id: string }>(
        `UPDATE public.ingredients SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING id`,
        values,
      );
      if (res.rowCount === 0) return null;
      return this.findIngredientById(id);
    } catch (error) {
      translatePgMenuError(error);
    }
  }

  async deleteIngredient(id: string): Promise<{ deletedId: string }> {
    return this.database.withTransaction(async (client) => {
      const lockRes = await client.query<{ id: string }>(
        `SELECT id FROM public.ingredients WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (lockRes.rowCount === 0) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'INGREDIENT_NOT_FOUND',
          message: 'لم يتم العثور على المكون المطلوب في الدليل',
        });
      }

      const bomRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.menu_item_ingredients WHERE ingredient_id = $1`,
        [id],
      );
      const recipesCount = Number(bomRes.rows[0]?.cnt ?? 0);
      if (recipesCount > 0) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'INGREDIENT_IN_USE_BY_RECIPES',
          usedInRecipesCount: recipesCount,
          message: `لا يمكن حذف هذا المكون لأنه مستخدم في (${recipesCount}) وصفة صنف قائمة؛ أزله من الوصفات أو عطّل حالته بدلاً من الحذف`,
        });
      }

      const txRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.inventory_transactions WHERE ingredient_id = $1`,
        [id],
      );
      if (Number(txRes.rows[0]?.cnt ?? 0) > 0) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'INGREDIENT_HAS_AUDIT_LEDGER',
          message:
            'لا يمكن حذف هذا المكون لوجود حركات تدقيق مخزنية تاريخية مرتبطة به؛ يمكنك تعطيل حالته بدلاً من الحذف',
        });
      }

      await client.query(`DELETE FROM public.ingredients WHERE id = $1`, [id]);
      return { deletedId: id };
    });
  }

  // --- Recipes / Bill of Materials (BOM) ---
  async getRecipeRowsForItem(
    menuItemId: string,
  ): Promise<RawRecipeIngredientRow[]> {
    const map = await this.loadRecipesByItemIds(this.database, [menuItemId]);
    return map.get(menuItemId) ?? [];
  }

  async replaceRecipeAtomic(
    menuItemId: string,
    components: RecipeComponentInputDto[],
  ): Promise<RawRecipeIngredientRow[]> {
    const seen = new Set<string>();
    for (const comp of components) {
      const normalized = comp.ingredientId.toLowerCase();
      if (seen.has(normalized)) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'DUPLICATE_RECIPE_INGREDIENT',
          message: 'لا يجوز تكرار نفس المكون أكثر من مرة في الوصفة الواحدة',
        });
      }
      seen.add(normalized);
    }

    try {
      return await this.database.withTransaction(async (client) => {
        const itemLock = await client.query<{ id: string }>(
          `SELECT id FROM public.menu_items WHERE id = $1 FOR UPDATE`,
          [menuItemId],
        );
        if (itemLock.rowCount === 0) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'MENU_ITEM_NOT_FOUND',
            message: 'لم يتم العثور على الصنف المطلوب لتحديث وصفته',
          });
        }

        if (components.length > 0) {
          const ingredientIds = components.map((c) => c.ingredientId);
          const existingIngs = await client.query<{ id: string }>(
            `SELECT id FROM public.ingredients WHERE id = ANY($1::uuid[])`,
            [ingredientIds],
          );
          if (existingIngs.rowCount !== ingredientIds.length) {
            throw new BadRequestException({
              statusCode: 400,
              errorCode: 'INVALID_RECIPE_INGREDIENT_ID',
              message:
                'تتضمن الوصفة معرّف مكون واحد أو أكثر غير موجود في دليل المكونات؛ تم إلغاء العملية بالكامل (Transaction Rollback)',
            });
          }
        }

        await client.query(
          `DELETE FROM public.menu_item_ingredients WHERE menu_item_id = $1`,
          [menuItemId],
        );

        for (const comp of components) {
          await client.query(
            `
              INSERT INTO public.menu_item_ingredients (
                menu_item_id,
                ingredient_id,
                quantity_required,
                waste_factor_pct,
                is_optional
              ) VALUES ($1, $2, $3, $4, $5)
            `,
            [
              menuItemId,
              comp.ingredientId,
              comp.quantityRequired,
              comp.wasteFactorPct ?? 0,
              comp.isOptional ?? false,
            ],
          );
        }

        const recipeMap = await this.loadRecipesByItemIds(client, [menuItemId]);
        return recipeMap.get(menuItemId) ?? [];
      });
    } catch (error) {
      translatePgMenuError(error);
    }
  }

  async addRecipeComponent(
    menuItemId: string,
    component: RecipeComponentInputDto,
  ): Promise<RawRecipeIngredientRow[]> {
    try {
      return await this.database.withTransaction(async (client) => {
        const itemLock = await client.query<{ id: string }>(
          `SELECT id FROM public.menu_items WHERE id = $1 FOR UPDATE`,
          [menuItemId],
        );
        if (itemLock.rowCount === 0) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'MENU_ITEM_NOT_FOUND',
            message: 'لم يتم العثور على الصنف المطلوب',
          });
        }

        const ingCheck = await client.query<{ id: string }>(
          `SELECT id FROM public.ingredients WHERE id = $1`,
          [component.ingredientId],
        );
        if (ingCheck.rowCount === 0) {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'INVALID_RECIPE_INGREDIENT_ID',
            message: 'المكون المحدد غير موجود في دليل المكونات',
          });
        }

        await client.query(
          `
            INSERT INTO public.menu_item_ingredients (
              menu_item_id,
              ingredient_id,
              quantity_required,
              waste_factor_pct,
              is_optional
            ) VALUES ($1, $2, $3, $4, $5)
          `,
          [
            menuItemId,
            component.ingredientId,
            component.quantityRequired,
            component.wasteFactorPct ?? 0,
            component.isOptional ?? false,
          ],
        );

        const recipeMap = await this.loadRecipesByItemIds(client, [menuItemId]);
        return recipeMap.get(menuItemId) ?? [];
      });
    } catch (error) {
      translatePgMenuError(error);
    }
  }

  async updateRecipeComponent(
    menuItemId: string,
    ingredientId: string,
    update: UpdateRecipeComponentDto,
  ): Promise<RawRecipeIngredientRow[]> {
    return this.database.withTransaction(async (client) => {
      const sets: string[] = [];
      const values: unknown[] = [];

      if (update.quantityRequired !== undefined) {
        values.push(update.quantityRequired);
        sets.push(`quantity_required = $${values.length}`);
      }
      if (update.wasteFactorPct !== undefined) {
        values.push(update.wasteFactorPct);
        sets.push(`waste_factor_pct = $${values.length}`);
      }
      if (update.isOptional !== undefined) {
        values.push(update.isOptional);
        sets.push(`is_optional = $${values.length}`);
      }

      if (sets.length > 0) {
        values.push(menuItemId, ingredientId);
        const res = await client.query(
          `
            UPDATE public.menu_item_ingredients
               SET ${sets.join(', ')}
             WHERE menu_item_id = $${values.length - 1}
               AND ingredient_id = $${values.length}
          `,
          values,
        );
        if (res.rowCount === 0) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'RECIPE_COMPONENT_NOT_FOUND',
            message: 'هذا المكون غير موجود ضمن وصفة الصنف المحددة',
          });
        }
      }

      const recipeMap = await this.loadRecipesByItemIds(client, [menuItemId]);
      return recipeMap.get(menuItemId) ?? [];
    });
  }

  async removeRecipeComponent(
    menuItemId: string,
    ingredientId: string,
  ): Promise<RawRecipeIngredientRow[]> {
    return this.database.withTransaction(async (client) => {
      const res = await client.query(
        `
          DELETE FROM public.menu_item_ingredients
           WHERE menu_item_id = $1 AND ingredient_id = $2
        `,
        [menuItemId, ingredientId],
      );
      if (res.rowCount === 0) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'RECIPE_COMPONENT_NOT_FOUND',
          message: 'هذا المكون غير موجود ضمن وصفة الصنف المحددة',
        });
      }

      const recipeMap = await this.loadRecipesByItemIds(client, [menuItemId]);
      return recipeMap.get(menuItemId) ?? [];
    });
  }
}
