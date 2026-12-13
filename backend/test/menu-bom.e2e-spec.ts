import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BadRequestException,
  ConflictException,
  type INestApplication,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  ROLE_CAPABILITIES,
  ROLE_LABELS_AR,
  USER_ROLES,
  type UserDetailDto,
  type UserRole,
} from '../src/auth/auth.types.js';
import {
  AUTH_GATEWAY,
  type SupabaseAuthGatewayInterface,
  type VerifiedSupabaseTokenUser,
} from '../src/auth/supabase-auth.gateway.js';
import type { DatabaseSslMode } from '../src/config/configuration.js';
import {
  DatabaseService,
  resolvePgConnection,
} from '../src/database/database.module.js';
import {
  buildSafeMenuImagePath,
  MENU_STORAGE_GATEWAY,
  type MenuStorageGatewayInterface,
  type StoredMenuImageResult,
  type UploadedImageInput,
  validateAndDetectImageFormat,
} from '../src/menu/menu-storage.gateway.js';
import {
  MENU_REPOSITORY,
  type MenuRepository,
  PgMenuRepository,
  type RawStaffMenuItemRecord,
} from '../src/menu/menu.repository.js';
import type {
  ListCategoriesQueryDto,
  ListIngredientsQueryDto,
  ListMenuItemsQueryDto,
  PublicMenuQueryDto,
  RecipeComponentInputDto,
  UpdateCategoryDto,
  UpdateIngredientDto,
  UpdateMenuItemDto,
  UpdateRecipeComponentDto,
} from '../src/menu/menu.schemas.js';
import {
  type IngredientDto,
  MEASUREMENT_UNIT_LABELS_AR,
  type MeasurementUnit,
  type MenuCategoryDto,
  type MenuDashboardSummaryDto,
  type PaginatedResult,
  type PublicMenuCatalogDto,
  type PublicMenuItemDto,
} from '../src/menu/menu.types.js';
import type { RawRecipeIngredientRow } from '../src/menu/recipe-cost.calculator.js';
import {
  USERS_REPOSITORY,
  type UsersRepository,
} from '../src/users/users.repository.js';

function readEnvVar(key: string): string | null {
  for (const rel of ['.env', 'backend/.env', '../.env']) {
    const full = path.resolve(process.cwd(), rel);
    if (!fs.existsSync(full)) continue;
    for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq > 0 && trimmed.slice(0, eq).trim() === key) {
        const val = trimmed
          .slice(eq + 1)
          .trim()
          .replace(/^['"]|['"]$/g, '');
        if (val) return val;
      }
    }
  }
  return null;
}

class InMemoryMenuE2eHarness
  implements
    SupabaseAuthGatewayInterface,
    Pick<UsersRepository, 'findByAuthUserId' | 'findByEmail' | 'findById'>,
    MenuRepository,
    MenuStorageGatewayInterface
{
  private readonly tokens = new Map<string, VerifiedSupabaseTokenUser>();
  private readonly users = new Map<string, UserDetailDto>();
  private readonly categories = new Map<string, MenuCategoryDto>();
  private readonly items = new Map<string, RawStaffMenuItemRecord>();
  private readonly ingredients = new Map<string, IngredientDto>();
  private readonly recipes = new Map<
    string,
    Array<{
      id: string;
      ingredientId: string;
      quantityRequired: number;
      wasteFactorPct: number;
      isOptional: boolean;
    }>
  >();
  readonly deletedImageUrls: string[] = [];

  seedRole(role: UserRole): { token: string; user: UserDetailDto } {
    const id = randomUUID();
    const authUserId = randomUUID();
    const email = `${role}.phase4@restaurant.test`;
    const now = new Date().toISOString();
    const user: UserDetailDto = {
      id,
      authUserId,
      email,
      phone: null,
      fullName: `مستخدم ${ROLE_LABELS_AR[role]}`,
      role,
      roleLabelAr: ROLE_LABELS_AR[role],
      accountStatus: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      notificationsEnabled: true,
      preferredLanguage: 'ar',
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
      capabilities: ROLE_CAPABILITIES[role],
      customerProfile: null,
      employeeProfile: null,
    };
    this.users.set(id, user);
    const token = `p4_tok_${role}_${randomUUID()}`;
    this.tokens.set(token, { authUserId, email });
    return { token, user };
  }

  // --- Auth & Users ---
  async verifyAccessToken(
    accessToken: string,
  ): Promise<VerifiedSupabaseTokenUser | null> {
    return this.tokens.get(accessToken) ?? null;
  }
  async createConfirmedAuthUser(): Promise<VerifiedSupabaseTokenUser> {
    throw new Error('Not used');
  }
  async inviteAuthUser(): Promise<VerifiedSupabaseTokenUser> {
    throw new Error('Not used');
  }
  async signInWithPassword() {
    return null;
  }
  async refreshSession() {
    return null;
  }
  async sendPasswordResetEmail(): Promise<void> {}
  async updateUserPassword(): Promise<void> {}
  async signOutAccessToken(): Promise<void> {}
  async deleteAuthUser(): Promise<void> {}

  async findById(id: string): Promise<UserDetailDto | null> {
    return this.users.get(id) ?? null;
  }
  async findByAuthUserId(authUserId: string): Promise<UserDetailDto | null> {
    for (const u of this.users.values()) {
      if (u.authUserId === authUserId) return u;
    }
    return null;
  }
  async findByEmail(email: string): Promise<UserDetailDto | null> {
    for (const u of this.users.values()) {
      if (u.email === email.toLowerCase()) return u;
    }
    return null;
  }

  // --- Storage ---
  async uploadMenuItemImage(
    menuItemId: string,
    file: UploadedImageInput,
  ): Promise<StoredMenuImageResult> {
    const mimeType = validateAndDetectImageFormat(file);
    const objectPath = buildSafeMenuImagePath(menuItemId, mimeType);
    return {
      bucket: 'menu-assets',
      objectPath,
      publicUrl: `https://example.supabase.co/storage/v1/object/public/menu-assets/${objectPath}`,
      mimeType,
      sizeBytes: file.buffer.length,
    };
  }

  async deleteManagedImageByUrl(imageUrl: string | null): Promise<void> {
    if (imageUrl) this.deletedImageUrls.push(imageUrl);
  }

  // --- Helpers ---
  private buildRecipeRows(menuItemId: string): RawRecipeIngredientRow[] {
    const entries = this.recipes.get(menuItemId) ?? [];
    return entries.map((e) => {
      const ing = this.ingredients.get(e.ingredientId)!;
      return {
        id: e.id,
        ingredientId: ing.id,
        ingredientCode: ing.code,
        ingredientNameAr: ing.nameAr,
        ingredientNameEn: ing.nameEn,
        ingredientIsActive: ing.isActive,
        unit: ing.unit,
        unitCost: ing.unitCost,
        allergenInfo: ing.allergenInfo,
        quantityRequired: e.quantityRequired,
        wasteFactorPct: e.wasteFactorPct,
        isOptional: e.isOptional,
      };
    });
  }

  private hydrateCategory(cat: MenuCategoryDto): MenuCategoryDto {
    const matching = [...this.items.values()].filter(
      (i) => i.categoryId === cat.id,
    );
    return {
      ...cat,
      itemsCount: matching.length,
      activeItemsCount: matching.filter((i) => i.isAvailable).length,
    };
  }

  private hydrateItem(raw: RawStaffMenuItemRecord): RawStaffMenuItemRecord {
    const cat = this.categories.get(raw.categoryId)!;
    return {
      ...raw,
      categorySlug: cat.slug,
      categoryNameAr: cat.nameAr,
      categoryIsActive: cat.isActive,
      recipeRows: this.buildRecipeRows(raw.id),
    };
  }

  private hydrateIngredient(ing: IngredientDto): IngredientDto {
    let usedCount = 0;
    for (const rows of this.recipes.values()) {
      if (rows.some((r) => r.ingredientId === ing.id)) usedCount++;
    }
    return { ...ing, usedInRecipesCount: usedCount };
  }

  // --- MenuRepository ---
  async getDashboardSummary(): Promise<MenuDashboardSummaryDto> {
    const cats = [...this.categories.values()];
    const items = [...this.items.values()];
    const ings = [...this.ingredients.values()];
    const withRecipes = items.filter(
      (i) => (this.recipes.get(i.id) ?? []).length > 0,
    ).length;
    return {
      totalCategories: cats.length,
      activeCategories: cats.filter((c) => c.isActive).length,
      totalMenuItems: items.length,
      availableMenuItems: items.filter((i) => i.isAvailable).length,
      unavailableMenuItems: items.filter((i) => !i.isAvailable).length,
      featuredMenuItems: items.filter((i) => i.isFeatured).length,
      itemsWithRecipes: withRecipes,
      itemsWithoutRecipes: items.length - withRecipes,
      totalIngredients: ings.length,
      activeIngredients: ings.filter((g) => g.isActive).length,
    };
  }

  async listCategories(
    query?: ListCategoriesQueryDto,
  ): Promise<MenuCategoryDto[]> {
    return [...this.categories.values()]
      .filter((c) => {
        if (query?.isActive !== undefined && c.isActive !== query.isActive) {
          return false;
        }
        if (query?.search && !c.nameAr.includes(query.search)) return false;
        return true;
      })
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((c) => this.hydrateCategory(c));
  }

  async findCategoryById(id: string): Promise<MenuCategoryDto | null> {
    const cat = this.categories.get(id);
    return cat ? this.hydrateCategory(cat) : null;
  }

  async createCategory(params: {
    slug: string;
    nameAr: string;
    nameEn: string | null;
    descriptionAr: string | null;
    displayOrder: number;
    isActive: boolean;
  }): Promise<MenuCategoryDto> {
    for (const c of this.categories.values()) {
      if (c.slug === params.slug) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'CATEGORY_SLUG_ALREADY_EXISTS',
          message: 'Slug مكرر',
        });
      }
    }
    const now = new Date().toISOString();
    const created: MenuCategoryDto = {
      id: randomUUID(),
      slug: params.slug,
      nameAr: params.nameAr,
      nameEn: params.nameEn,
      descriptionAr: params.descriptionAr,
      displayOrder: params.displayOrder,
      isActive: params.isActive,
      itemsCount: 0,
      activeItemsCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.categories.set(created.id, created);
    return this.hydrateCategory(created);
  }

  async updateCategory(
    id: string,
    params: UpdateCategoryDto,
  ): Promise<MenuCategoryDto | null> {
    const existing = this.categories.get(id);
    if (!existing) return null;
    const updated: MenuCategoryDto = {
      ...existing,
      slug: params.slug ?? existing.slug,
      nameAr: params.nameAr ?? existing.nameAr,
      nameEn: params.nameEn !== undefined ? params.nameEn : existing.nameEn,
      descriptionAr:
        params.descriptionAr !== undefined
          ? params.descriptionAr
          : existing.descriptionAr,
      displayOrder: params.displayOrder ?? existing.displayOrder,
      isActive: params.isActive ?? existing.isActive,
      updatedAt: new Date().toISOString(),
    };
    this.categories.set(id, updated);
    return this.hydrateCategory(updated);
  }

  async deleteCategory(params: {
    id: string;
    reassignToCategoryId?: string;
  }): Promise<{ deletedId: string; reassignedItemsCount: number }> {
    if (!this.categories.has(params.id)) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'CATEGORY_NOT_FOUND',
        message: 'الفئة غير موجودة',
      });
    }
    const dependent = [...this.items.values()].filter(
      (i) => i.categoryId === params.id,
    );
    if (dependent.length > 0) {
      if (!params.reassignToCategoryId) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'CATEGORY_HAS_DEPENDENT_ITEMS',
          dependentItemsCount: dependent.length,
          message: 'توجد أصناف مرتبطة بالفئة',
        });
      }
      if (
        params.reassignToCategoryId === params.id ||
        !this.categories.has(params.reassignToCategoryId)
      ) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'REASSIGNMENT_CATEGORY_NOT_FOUND',
          message: 'الفئة البديلة غير صالحة',
        });
      }
      for (const item of dependent) {
        this.items.set(item.id, {
          ...item,
          categoryId: params.reassignToCategoryId,
        });
      }
    }
    this.categories.delete(params.id);
    return {
      deletedId: params.id,
      reassignedItemsCount: dependent.length,
    };
  }

  async listPublicCatalog(
    query: PublicMenuQueryDto,
  ): Promise<PublicMenuCatalogDto> {
    const activeCats = [...this.categories.values()]
      .filter((c) => c.isActive)
      .map((c) => {
        const h = this.hydrateCategory(c);
        return {
          id: h.id,
          slug: h.slug,
          nameAr: h.nameAr,
          nameEn: h.nameEn,
          descriptionAr: h.descriptionAr,
          displayOrder: h.displayOrder,
          availableItemsCount: h.activeItemsCount,
        };
      });

    const visibleItems = [...this.items.values()]
      .map((i) => this.hydrateItem(i))
      .filter((i) => {
        if (!i.categoryIsActive || !i.isAvailable) return false;
        if (query.categoryId && i.categoryId !== query.categoryId) return false;
        if (query.featuredOnly && !i.isFeatured) return false;
        if (query.maxPrice !== undefined && i.price > query.maxPrice) {
          return false;
        }
        return true;
      })
      .map((i): PublicMenuItemDto => ({
        id: i.id,
        categoryId: i.categoryId,
        categorySlug: i.categorySlug,
        categoryNameAr: i.categoryNameAr,
        categoryNameEn: this.categories.get(i.categoryId)?.nameEn ?? null,
        nameAr: i.nameAr,
        nameEn: i.nameEn,
        descriptionAr: i.descriptionAr,
        price: i.price,
        prepTimeMinutes: i.prepTimeMinutes,
        calories: i.calories,
        imageUrl: i.imageUrl,
        tags: i.tags,
        isFeatured: i.isFeatured,
        averageRating: i.averageRating,
        ratingsCount: i.ratingsCount,
        allergens: i.recipeRows
          .map((r) => r.allergenInfo)
          .filter((v): v is string => Boolean(v)),
      }));

    return {
      categories: activeCats,
      items: visibleItems,
      total: visibleItems.length,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 12,
      totalPages: 1,
    };
  }

  async findPublicItemById(id: string): Promise<PublicMenuItemDto | null> {
    const catalog = await this.listPublicCatalog({ page: 1, pageSize: 100 });
    return catalog.items.find((i) => i.id === id) ?? null;
  }

  async listStaffMenuItems(
    query: ListMenuItemsQueryDto,
  ): Promise<PaginatedResult<RawStaffMenuItemRecord>> {
    const all = [...this.items.values()]
      .map((i) => this.hydrateItem(i))
      .filter((i) => {
        if (query.categoryId && i.categoryId !== query.categoryId) return false;
        if (
          query.isAvailable !== undefined &&
          i.isAvailable !== query.isAvailable
        ) {
          return false;
        }
        return true;
      });
    return {
      items: all,
      total: all.length,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 12,
      totalPages: 1,
    };
  }

  async findStaffMenuItemById(
    id: string,
  ): Promise<RawStaffMenuItemRecord | null> {
    const raw = this.items.get(id);
    return raw ? this.hydrateItem(raw) : null;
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
    const cat = this.categories.get(params.categoryId)!;
    const now = new Date().toISOString();
    const rec: RawStaffMenuItemRecord = {
      id: randomUUID(),
      categoryId: params.categoryId,
      categorySlug: cat.slug,
      categoryNameAr: cat.nameAr,
      categoryIsActive: cat.isActive,
      sku: params.sku,
      nameAr: params.nameAr,
      nameEn: params.nameEn,
      descriptionAr: params.descriptionAr,
      price: params.price,
      prepTimeMinutes: params.prepTimeMinutes,
      calories: params.calories,
      imageUrl: params.imageUrl,
      tags: params.tags,
      isAvailable: params.isAvailable,
      isFeatured: params.isFeatured,
      autoDisabledReason: null,
      averageRating: 0,
      ratingsCount: 0,
      popularityScore: 0,
      createdAt: now,
      updatedAt: now,
      recipeRows: [],
    };
    this.items.set(rec.id, rec);
    return this.hydrateItem(rec);
  }

  async updateMenuItem(
    id: string,
    params: UpdateMenuItemDto,
  ): Promise<RawStaffMenuItemRecord | null> {
    const existing = this.items.get(id);
    if (!existing) return null;
    const updated: RawStaffMenuItemRecord = {
      ...existing,
      categoryId: params.categoryId ?? existing.categoryId,
      sku: params.sku ?? existing.sku,
      nameAr: params.nameAr ?? existing.nameAr,
      nameEn: params.nameEn !== undefined ? params.nameEn : existing.nameEn,
      descriptionAr:
        params.descriptionAr !== undefined
          ? params.descriptionAr
          : existing.descriptionAr,
      price: params.price ?? existing.price,
      prepTimeMinutes: params.prepTimeMinutes ?? existing.prepTimeMinutes,
      calories:
        params.calories !== undefined ? params.calories : existing.calories,
      imageUrl:
        params.imageUrl !== undefined ? params.imageUrl : existing.imageUrl,
      tags: params.tags ?? existing.tags,
      isAvailable: params.isAvailable ?? existing.isAvailable,
      isFeatured: params.isFeatured ?? existing.isFeatured,
      autoDisabledReason:
        params.autoDisabledReason !== undefined
          ? params.autoDisabledReason
          : params.isAvailable === true
            ? null
            : existing.autoDisabledReason,
      updatedAt: new Date().toISOString(),
    };
    this.items.set(id, updated);
    return this.hydrateItem(updated);
  }

  async deleteMenuItem(id: string): Promise<{ deletedId: string }> {
    if (!this.items.has(id)) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'غير موجود',
      });
    }
    this.items.delete(id);
    this.recipes.delete(id);
    return { deletedId: id };
  }

  async listIngredients(
    query: ListIngredientsQueryDto,
  ): Promise<PaginatedResult<IngredientDto>> {
    const all = [...this.ingredients.values()].map((g) =>
      this.hydrateIngredient(g),
    );
    return {
      items: all,
      total: all.length,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 15,
      totalPages: 1,
    };
  }

  async findIngredientById(id: string): Promise<IngredientDto | null> {
    const g = this.ingredients.get(id);
    return g ? this.hydrateIngredient(g) : null;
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
    const now = new Date().toISOString();
    const ing: IngredientDto = {
      id: randomUUID(),
      code: params.code,
      nameAr: params.nameAr,
      nameEn: params.nameEn,
      unit: params.unit,
      unitLabelAr: MEASUREMENT_UNIT_LABELS_AR[params.unit],
      unitCost: params.unitCost,
      storageCategory: params.storageCategory,
      allergenInfo: params.allergenInfo,
      isPerishable: params.isPerishable,
      shelfLifeDays: params.shelfLifeDays,
      supplierName: params.supplierName,
      isActive: params.isActive,
      usedInRecipesCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.ingredients.set(ing.id, ing);
    return ing;
  }

  async updateIngredient(
    id: string,
    params: UpdateIngredientDto,
  ): Promise<IngredientDto | null> {
    const existing = this.ingredients.get(id);
    if (!existing) return null;
    const nextUnit = params.unit ?? existing.unit;
    const updated: IngredientDto = {
      ...existing,
      nameAr: params.nameAr ?? existing.nameAr,
      unit: nextUnit,
      unitLabelAr: MEASUREMENT_UNIT_LABELS_AR[nextUnit],
      unitCost: params.unitCost ?? existing.unitCost,
      isActive: params.isActive ?? existing.isActive,
      allergenInfo:
        params.allergenInfo !== undefined
          ? params.allergenInfo
          : existing.allergenInfo,
      supplierName:
        params.supplierName !== undefined
          ? params.supplierName
          : existing.supplierName,
      updatedAt: new Date().toISOString(),
    };
    this.ingredients.set(id, updated);
    return this.hydrateIngredient(updated);
  }

  async deleteIngredient(id: string): Promise<{ deletedId: string }> {
    const ing = this.ingredients.get(id);
    if (!ing) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'INGREDIENT_NOT_FOUND',
        message: 'غير موجود',
      });
    }
    const hydrated = this.hydrateIngredient(ing);
    if (hydrated.usedInRecipesCount > 0) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'INGREDIENT_IN_USE_BY_RECIPES',
        usedInRecipesCount: hydrated.usedInRecipesCount,
        message: 'المكون مستخدم في وصفات قائمة',
      });
    }
    this.ingredients.delete(id);
    return { deletedId: id };
  }

  async getRecipeRowsForItem(
    menuItemId: string,
  ): Promise<RawRecipeIngredientRow[]> {
    return this.buildRecipeRows(menuItemId);
  }

  async replaceRecipeAtomic(
    menuItemId: string,
    components: RecipeComponentInputDto[],
  ): Promise<RawRecipeIngredientRow[]> {
    if (!this.items.has(menuItemId)) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'الصنف غير موجود',
      });
    }
    for (const c of components) {
      if (!this.ingredients.has(c.ingredientId)) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'INVALID_RECIPE_INGREDIENT_ID',
          message: 'مكون غير موجود',
        });
      }
    }
    this.recipes.set(
      menuItemId,
      components.map((c) => ({
        id: randomUUID(),
        ingredientId: c.ingredientId,
        quantityRequired: c.quantityRequired,
        wasteFactorPct: c.wasteFactorPct ?? 0,
        isOptional: c.isOptional ?? false,
      })),
    );
    return this.buildRecipeRows(menuItemId);
  }

  async addRecipeComponent(
    menuItemId: string,
    component: RecipeComponentInputDto,
  ): Promise<RawRecipeIngredientRow[]> {
    if (!this.ingredients.has(component.ingredientId)) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_RECIPE_INGREDIENT_ID',
        message: 'مكون غير موجود',
      });
    }
    const current = this.recipes.get(menuItemId) ?? [];
    if (current.some((r) => r.ingredientId === component.ingredientId)) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'DUPLICATE_RECIPE_INGREDIENT',
        message: 'المكون مكرر في الوصفة',
      });
    }
    current.push({
      id: randomUUID(),
      ingredientId: component.ingredientId,
      quantityRequired: component.quantityRequired,
      wasteFactorPct: component.wasteFactorPct ?? 0,
      isOptional: component.isOptional ?? false,
    });
    this.recipes.set(menuItemId, current);
    return this.buildRecipeRows(menuItemId);
  }

  async updateRecipeComponent(
    menuItemId: string,
    ingredientId: string,
    update: UpdateRecipeComponentDto,
  ): Promise<RawRecipeIngredientRow[]> {
    const current = this.recipes.get(menuItemId) ?? [];
    const idx = current.findIndex((r) => r.ingredientId === ingredientId);
    if (idx === -1) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'RECIPE_COMPONENT_NOT_FOUND',
        message: 'غير موجود',
      });
    }
    current[idx] = {
      ...current[idx],
      quantityRequired:
        update.quantityRequired ?? current[idx].quantityRequired,
      wasteFactorPct: update.wasteFactorPct ?? current[idx].wasteFactorPct,
      isOptional: update.isOptional ?? current[idx].isOptional,
    };
    this.recipes.set(menuItemId, current);
    return this.buildRecipeRows(menuItemId);
  }

  async removeRecipeComponent(
    menuItemId: string,
    ingredientId: string,
  ): Promise<RawRecipeIngredientRow[]> {
    const current = this.recipes.get(menuItemId) ?? [];
    const filtered = current.filter((r) => r.ingredientId !== ingredientId);
    if (filtered.length === current.length) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'RECIPE_COMPONENT_NOT_FOUND',
        message: 'غير موجود',
      });
    }
    this.recipes.set(menuItemId, filtered);
    return this.buildRecipeRows(menuItemId);
  }
}

describe('Phase 4 — Menu Categories, Menu Items, Ingredients, BOM Cost & Storage (e2e)', () => {
  let app: INestApplication;
  let harness: InMemoryMenuE2eHarness;
  const tokens = {} as Record<UserRole, string>;

  beforeAll(async () => {
    harness = new InMemoryMenuE2eHarness();
    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AUTH_GATEWAY)
      .useValue(harness)
      .overrideProvider(USERS_REPOSITORY)
      .useValue(harness)
      .overrideProvider(MENU_REPOSITORY)
      .useValue(harness)
      .overrideProvider(MENU_STORAGE_GATEWAY)
      .useValue(harness)
      .compile();

    app = modRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();

    for (const role of USER_ROLES) {
      tokens[role] = harness.seedRole(role).token;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('1. يدير فئات القائمة (CRUD) ويمنع الحذف عند وجود أصناف تابعة إلا مع إعادة إسناد آمنة', async () => {
    const catARes = await request(app.getHttpServer())
      .post('/api/v1/menu/categories')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        slug: 'grills',
        nameAr: 'المشويات الشرقية',
        nameEn: 'Oriental Grills',
        descriptionAr: 'مشويات على الفحم',
        displayOrder: 1,
      })
      .expect(201);

    const catBRes = await request(app.getHttpServer())
      .post('/api/v1/menu/categories')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({
        slug: 'mains',
        nameAr: 'الأطباق الرئيسية',
        displayOrder: 2,
      })
      .expect(201);

    // إضافة صنف داخل الفئة A
    const itemRes = await request(app.getHttpServer())
      .post('/api/v1/menu/items')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        categoryId: catARes.body.id,
        sku: 'KEBAB-01',
        nameAr: 'كباب حلبي مشوي',
        price: 55,
        prepTimeMinutes: 20,
        isFeatured: true,
      })
      .expect(201);

    // منع حذف الفئة A بدون إعادة إسناد الأصناف التابعة
    const blockedDel = await request(app.getHttpServer())
      .delete(`/api/v1/menu/categories/${catARes.body.id}`)
      .set('Authorization', `Bearer ${tokens.manager}`)
      .expect(409);
    expect(blockedDel.body.errorCode).toBe('CATEGORY_HAS_DEPENDENT_ITEMS');

    // نجاح الحذف الآمن مع إعادة إسناد الأصناف إلى الفئة B
    const safeDel = await request(app.getHttpServer())
      .delete(
        `/api/v1/menu/categories/${catARes.body.id}?reassignToCategoryId=${catBRes.body.id}`,
      )
      .set('Authorization', `Bearer ${tokens.manager}`)
      .expect(200);
    expect(safeDel.body.reassignedItemsCount).toBe(1);

    const movedItem = await request(app.getHttpServer())
      .get(`/api/v1/menu/items/${itemRes.body.id}`)
      .set('Authorization', `Bearer ${tokens.manager}`)
      .expect(200);
    expect(movedItem.body.categoryId).toBe(catBRes.body.id);
  });

  it('2. يتحقق من صحة الأسعار والفئات وعزل رؤية الزبائن وإخفاء التكاليف والوصفات السرية', async () => {
    const cats = await request(app.getHttpServer())
      .get('/api/v1/menu/categories')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .expect(200);
    const activeCatId = cats.body[0].id as string;

    // رفض السعر السالب
    await request(app.getHttpServer())
      .post('/api/v1/menu/items')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        categoryId: activeCatId,
        nameAr: 'صنف بسعر خاطئ',
        price: -15,
        prepTimeMinutes: 10,
      })
      .expect(400);

    // رفض إسناد فئة غير موجودة
    await request(app.getHttpServer())
      .post('/api/v1/menu/items')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        categoryId: randomUUID(),
        nameAr: 'صنف بفئة مفقودة',
        price: 30,
        prepTimeMinutes: 15,
      })
      .expect(400);

    // إنشاء صنف متاح ثم التحقق من ظهوره للزبائن بدون أي بيانات مالية أو وصفة
    const itemRes = await request(app.getHttpServer())
      .post('/api/v1/menu/items')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        categoryId: activeCatId,
        nameAr: 'شيش طاووق متبل',
        price: 48,
        prepTimeMinutes: 18,
        isAvailable: true,
      })
      .expect(201);
    const itemId = itemRes.body.id as string;

    const pubBefore = await request(app.getHttpServer())
      .get('/api/v1/menu/public')
      .expect(200);
    const pubDish = pubBefore.body.items.find(
      (x: { id: string }) => x.id === itemId,
    );
    expect(pubDish).toBeDefined();
    expect(pubDish.financialSummary).toBeUndefined();
    expect(pubDish.totalEstimatedCost).toBeUndefined();
    expect(pubDish.components).toBeUndefined();

    // أرشفة / إيقاف الصنف يخفيه فوراً عن الزبائن
    await request(app.getHttpServer())
      .patch(`/api/v1/menu/items/${itemId}/availability`)
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({ isAvailable: false, reason: 'نفاد التتبيلة الموسمية' })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/menu/public/items/${itemId}`)
      .expect(404);
  });

  it('3. يدير المكونات والوصفات (BOM) ويمنع تكرار المكون ويحسب التكلفة وهامش الربح حتمياً', async () => {
    const cats = await request(app.getHttpServer())
      .get('/api/v1/menu/categories')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .expect(200);

    const dishRes = await request(app.getHttpServer())
      .post('/api/v1/menu/items')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        categoryId: cats.body[0].id,
        nameAr: 'مشاوي مشكلة فاخرة',
        price: 100,
        prepTimeMinutes: 25,
      })
      .expect(201);
    const dishId = dishRes.body.id as string;

    const meatRes = await request(app.getHttpServer())
      .post('/api/v1/menu/ingredients')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        code: 'ING-MEAT-01',
        nameAr: 'لحم عجل بلدي',
        unit: 'kg',
        unitCost: 60,
        supplierName: 'مزارع الشام',
      })
      .expect(201);

    const coalSpiceRes = await request(app.getHttpServer())
      .post('/api/v1/menu/ingredients')
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        code: 'ING-SESAME-01',
        nameAr: 'طحينة سمسم',
        unit: 'kg',
        unitCost: 20,
        allergenInfo: 'سمسم',
      })
      .expect(201);

    // رفض تكرار نفس المكون في طلب استبدال الوصفة
    await request(app.getHttpServer())
      .put(`/api/v1/menu/items/${dishId}/recipe`)
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        components: [
          { ingredientId: meatRes.body.id, quantityRequired: 0.3 },
          { ingredientId: meatRes.body.id, quantityRequired: 0.1 },
        ],
      })
      .expect(400);

    // حفظ الوصفة: 0.400 كغ لحم مع هدر 0% (= 24.00) + 0.050 كغ طحينة (= 1.00) => تكلفة 25.00، ربح 75.00، هامش 75%
    const savedRecipe = await request(app.getHttpServer())
      .put(`/api/v1/menu/items/${dishId}/recipe`)
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        components: [
          {
            ingredientId: meatRes.body.id,
            quantityRequired: 0.4,
            wasteFactorPct: 0,
          },
          {
            ingredientId: coalSpiceRes.body.id,
            quantityRequired: 0.05,
            wasteFactorPct: 0,
          },
        ],
      })
      .expect(200);

    expect(savedRecipe.body.totalEstimatedCost).toBe(25);
    expect(savedRecipe.body.estimatedGrossProfit).toBe(75);
    expect(savedRecipe.body.estimatedGrossMarginPct).toBe(75);
    expect(savedRecipe.body.costCompleteness).toBe('complete');

    // منع إضافة نفس المكون مرة ثانية عبر POST /components
    const dupComp = await request(app.getHttpServer())
      .post(`/api/v1/menu/items/${dishId}/recipe/components`)
      .set('Authorization', `Bearer ${tokens.manager}`)
      .send({
        ingredientId: meatRes.body.id,
        quantityRequired: 0.1,
      })
      .expect(409);
    expect(dupComp.body.errorCode).toBe('DUPLICATE_RECIPE_INGREDIENT');

    // منع حذف مكون مستخدم حالياً في الوصفة
    const delInUse = await request(app.getHttpServer())
      .delete(`/api/v1/menu/ingredients/${meatRes.body.id}`)
      .set('Authorization', `Bearer ${tokens.manager}`)
      .expect(409);
    expect(delInUse.body.errorCode).toBe('INGREDIENT_IN_USE_BY_RECIPES');

    // طاقم المطبخ يقرأ الوصفة تشغيلياً دون رؤية أي تكاليف أو هوامش ربح
    const kitchenView = await request(app.getHttpServer())
      .get(`/api/v1/menu/items/${dishId}/recipe`)
      .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
      .expect(200);
    expect(kitchenView.body.viewMode).toBe('operational');
    expect(kitchenView.body.totalEstimatedCost).toBeUndefined();
    expect(kitchenView.body.components[0].unitCost).toBeUndefined();
  });

  it('4. يطبق مصفوفة تفويض الأدوار الستة ويمنع التعديلات غير المصرح بها ويتحقق من رفع الصور', async () => {
    // الزبون ممنوع من جميع مسارات الإدارة والمكونات والوصفات
    await request(app.getHttpServer())
      .get('/api/v1/menu/items')
      .set('Authorization', `Bearer ${tokens.customer}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/menu/ingredients')
      .set('Authorization', `Bearer ${tokens.customer}`)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/menu/categories')
      .set('Authorization', `Bearer ${tokens.customer}`)
      .send({ nameAr: 'تسلل' })
      .expect(403);

    // موظف الاستقبال يقرأ الأصناف (بدون financialSummary) ويُمنع من التعديل ومن قراءة الوصفات
    const recItems = await request(app.getHttpServer())
      .get('/api/v1/menu/items')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .expect(200);
    expect(recItems.body.items[0].financialSummary).toBeNull();
    const targetItemId = recItems.body.items[0].id as string;

    await request(app.getHttpServer())
      .get(`/api/v1/menu/items/${targetItemId}/recipe`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/menu/items/${targetItemId}`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ price: 1 })
      .expect(403);

    // مسؤول المخزون يقرأ دليل المكونات ويُمنع من تعديله
    await request(app.getHttpServer())
      .get('/api/v1/menu/ingredients')
      .set('Authorization', `Bearer ${tokens.inventory_officer}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/menu/ingredients')
      .set('Authorization', `Bearer ${tokens.inventory_officer}`)
      .send({ nameAr: 'مكون غير مخول', unit: 'kg' })
      .expect(403);

    // فحص رفع الصور: رفض ملف نصي مزيف، وقبول PNG ثنائي صالح للمالك
    await request(app.getHttpServer())
      .post(`/api/v1/menu/items/${targetItemId}/image`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .attach('file', Buffer.from('not-a-real-png'), {
        filename: 'fake.png',
        contentType: 'image/png',
      })
      .expect(400);

    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const uploadedRes = await request(app.getHttpServer())
      .post(`/api/v1/menu/items/${targetItemId}/image`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .attach('file', validPng, {
        filename: '../../dish.png',
        contentType: 'image/png',
      })
      .expect(200);

    expect(uploadedRes.body.imageUrl).toContain('/menu-assets/menu-items/');
    expect(uploadedRes.body.imageUrl).not.toContain('..');
  });
});

// ============================================================================
// اختبار التراجع الذري عن المعاملات (Database Transaction Rollback) على PostgreSQL الحي
// ============================================================================
const liveDbUrl =
  (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) ||
  readEnvVar('DATABASE_URL');
const liveDbSsl = ((process.env.DATABASE_SSL &&
  process.env.DATABASE_SSL.trim()) ||
  readEnvVar('DATABASE_SSL') ||
  'auto') as DatabaseSslMode;

describe.skipIf(!liveDbUrl)(
  'Phase 4 — Live PostgreSQL Recipe BOM Transaction Rollback Verification',
  () => {
    let pool: pg.Pool;

    beforeAll(() => {
      const resolved = resolvePgConnection(liveDbUrl!, liveDbSsl);
      pool = new pg.Pool({
        connectionString: resolved.connectionString,
        ssl: resolved.ssl,
        max: 2,
        connectionTimeoutMillis: 15_000,
      });
    });

    afterAll(async () => {
      if (pool) await pool.end();
    });

    it('يتراجع ذرياً (ROLLBACK) عن تعديل الوصفة عند فشل التحقق من أحد المكونات ويحافظ على الوصفة الأصلية سليمة', async () => {
      const dbService = new DatabaseService(pool, null);
      const repo = new PgMenuRepository(dbService);
      const suffix = randomUUID().slice(0, 8);

      let catId: string | null = null;
      let itemId: string | null = null;
      let ing1Id: string | null = null;

      try {
        const cat = await repo.createCategory({
          slug: `tx-cat-${suffix}`,
          nameAr: 'فئة اختبار المعاملات الذرية',
          nameEn: null,
          descriptionAr: null,
          displayOrder: 99,
          isActive: true,
        });
        catId = cat.id;

        const ing1 = await repo.createIngredient({
          code: `TX-ING-${suffix.toUpperCase()}`,
          nameAr: 'دقيق قمح فاخر',
          nameEn: null,
          unit: 'kg',
          unitCost: 8.5,
          storageCategory: 'dry',
          allergenInfo: 'غلوتين',
          isPerishable: false,
          shelfLifeDays: 180,
          supplierName: null,
          isActive: true,
        });
        ing1Id = ing1.id;

        const item = await repo.createMenuItem({
          categoryId: cat.id,
          sku: `TX-ITM-${suffix.toUpperCase()}`,
          nameAr: 'فطيرة اختبار الذرية',
          nameEn: null,
          descriptionAr: null,
          price: 25,
          prepTimeMinutes: 12,
          calories: null,
          imageUrl: null,
          tags: [],
          isAvailable: true,
          isFeatured: false,
        });
        itemId = item.id;

        // حفظ وصفة مبدئية صالحة
        const initialRows = await repo.replaceRecipeAtomic(item.id, [
          {
            ingredientId: ing1.id,
            quantityRequired: 0.35,
            wasteFactorPct: 5,
            isOptional: false,
          },
        ]);
        expect(initialRows).toHaveLength(1);

        // محاولة استبدال الوصفة بمكون صالح + معرّف مكون غير موجود -> يجب أن تفشل وتتراجع بالكامل!
        await expect(
          repo.replaceRecipeAtomic(item.id, [
            {
              ingredientId: ing1.id,
              quantityRequired: 0.9,
              wasteFactorPct: 0,
            },
            {
              ingredientId: randomUUID(),
              quantityRequired: 0.2,
              wasteFactorPct: 0,
            },
          ]),
        ).rejects.toBeInstanceOf(BadRequestException);

        // التحقق من بقاء الوصفة الأصلية دون مسح أو تشويه (0.35 كغ وهدر 5%)
        const preservedRows = await repo.getRecipeRowsForItem(item.id);
        expect(preservedRows).toHaveLength(1);
        expect(preservedRows[0].ingredientId).toBe(ing1.id);
        expect(preservedRows[0].quantityRequired).toBe(0.35);
        expect(preservedRows[0].wasteFactorPct).toBe(5);
      } finally {
        if (itemId) {
          await pool
            .query(`DELETE FROM public.menu_items WHERE id = $1`, [itemId])
            .catch(() => undefined);
        }
        if (catId) {
          await pool
            .query(`DELETE FROM public.menu_categories WHERE id = $1`, [catId])
            .catch(() => undefined);
        }
        if (ing1Id) {
          await pool
            .query(`DELETE FROM public.ingredients WHERE id = $1`, [ing1Id])
            .catch(() => undefined);
        }
      }
    }, 30_000);
  },
);
