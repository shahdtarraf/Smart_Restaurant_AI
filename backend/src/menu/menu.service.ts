import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedUser, UserRole } from '../auth/auth.types.js';
import {
  MENU_STORAGE_GATEWAY,
  type MenuStorageGatewayInterface,
  type UploadedImageInput,
} from './menu-storage.gateway.js';
import {
  MENU_REPOSITORY,
  type MenuRepository,
  type RawStaffMenuItemRecord,
} from './menu.repository.js';
import type {
  CreateCategoryDto,
  CreateIngredientDto,
  CreateMenuItemDto,
  DeleteCategoryQueryDto,
  ListCategoriesQueryDto,
  ListIngredientsQueryDto,
  ListMenuItemsQueryDto,
  PublicMenuQueryDto,
  RecipeComponentInputDto,
  ReplaceRecipeDto,
  ToggleItemAvailabilityDto,
  UpdateCategoryDto,
  UpdateIngredientDto,
  UpdateMenuItemDto,
  UpdateRecipeComponentDto,
} from './menu.schemas.js';
import {
  type AdminRecipeDto,
  type IngredientDto,
  type KitchenRecipeDto,
  MEASUREMENT_UNIT_LABELS_AR,
  type MenuCategoryDto,
  type MenuDashboardSummaryDto,
  type PaginatedResult,
  type PublicMenuCatalogDto,
  type PublicMenuItemDto,
  type RecipeResponseDto,
  type StaffMenuItemDto,
} from './menu.types.js';
import {
  calculateRecipeFinancials,
  computeEffectiveQuantity,
  type RawRecipeIngredientRow,
} from './recipe-cost.calculator.js';

function normalizeOptionalString(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function generateSlugFromEnglishOrFallback(
  providedSlug?: string,
  nameEn?: string | null,
): string {
  if (providedSlug && providedSlug.trim() !== '') {
    return providedSlug.trim().toLowerCase();
  }
  if (nameEn && nameEn.trim() !== '') {
    const base = nameEn
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    if (base.length >= 2) {
      return `${base}-${randomUUID().slice(0, 4)}`;
    }
  }
  return `cat-${randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

function generateAutoCode(prefix: 'ITM' | 'ING', provided?: string): string {
  if (provided && provided.trim() !== '') {
    return provided.trim().toUpperCase();
  }
  return `${prefix}-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

function canViewFinancialMargins(role: UserRole): boolean {
  return role === 'manager' || role === 'owner';
}

@Injectable()
export class MenuService {
  constructor(
    @Inject(MENU_REPOSITORY)
    private readonly menuRepository: MenuRepository,
    @Inject(MENU_STORAGE_GATEWAY)
    private readonly storageGateway: MenuStorageGatewayInterface,
  ) {}

  getDashboardSummary(): Promise<MenuDashboardSummaryDto> {
    return this.menuRepository.getDashboardSummary();
  }

  // --- Public / Customer Endpoints ---
  listPublicMenu(query: PublicMenuQueryDto): Promise<PublicMenuCatalogDto> {
    return this.menuRepository.listPublicCatalog(query);
  }

  async getPublicMenuItem(id: string): Promise<PublicMenuItemDto> {
    const item = await this.menuRepository.findPublicItemById(id);
    if (!item) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'PUBLIC_MENU_ITEM_NOT_AVAILABLE',
        message: 'هذا الصنف غير متوفر حالياً في القائمة العامة',
      });
    }
    return item;
  }

  // --- Categories ---
  listCategories(query?: ListCategoriesQueryDto): Promise<MenuCategoryDto[]> {
    return this.menuRepository.listCategories(query);
  }

  async getCategoryById(id: string): Promise<MenuCategoryDto> {
    const cat = await this.menuRepository.findCategoryById(id);
    if (!cat) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'CATEGORY_NOT_FOUND',
        message: 'لم يتم العثور على فئة القائمة المطلوبة',
      });
    }
    return cat;
  }

  createCategory(dto: CreateCategoryDto): Promise<MenuCategoryDto> {
    return this.menuRepository.createCategory({
      slug: generateSlugFromEnglishOrFallback(dto.slug, dto.nameEn),
      nameAr: dto.nameAr.trim(),
      nameEn: normalizeOptionalString(dto.nameEn),
      descriptionAr: normalizeOptionalString(dto.descriptionAr),
      displayOrder: dto.displayOrder ?? 0,
      isActive: dto.isActive ?? true,
    });
  }

  async updateCategory(
    id: string,
    dto: UpdateCategoryDto,
  ): Promise<MenuCategoryDto> {
    const updated = await this.menuRepository.updateCategory(id, dto);
    if (!updated) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'CATEGORY_NOT_FOUND',
        message: 'لم يتم العثور على فئة القائمة المطلوبة',
      });
    }
    return updated;
  }

  deleteCategory(
    id: string,
    query: DeleteCategoryQueryDto,
  ): Promise<{ deletedId: string; reassignedItemsCount: number }> {
    return this.menuRepository.deleteCategory({
      id,
      reassignToCategoryId: query.reassignToCategoryId,
    });
  }

  // --- Staff Menu Items ---
  private projectStaffMenuItem(
    raw: RawStaffMenuItemRecord,
    actorRole: UserRole,
  ): StaffMenuItemDto {
    const allergens = [
      ...new Set(
        raw.recipeRows
          .map((r) => r.allergenInfo?.trim())
          .filter((v): v is string => Boolean(v && v.length > 0)),
      ),
    ];

    let financialSummary: StaffMenuItemDto['financialSummary'] = null;
    if (canViewFinancialMargins(actorRole)) {
      const fin = calculateRecipeFinancials(raw.price, raw.recipeRows);
      financialSummary = {
        estimatedCost:
          fin.costCompleteness === 'empty_recipe'
            ? null
            : fin.totalEstimatedCost,
        estimatedGrossProfit: fin.estimatedGrossProfit,
        estimatedGrossMarginPct: fin.estimatedGrossMarginPct,
        costCompleteness: fin.costCompleteness,
      };
    }

    return {
      id: raw.id,
      categoryId: raw.categoryId,
      categorySlug: raw.categorySlug,
      categoryNameAr: raw.categoryNameAr,
      categoryIsActive: raw.categoryIsActive,
      sku: raw.sku,
      nameAr: raw.nameAr,
      nameEn: raw.nameEn,
      descriptionAr: raw.descriptionAr,
      price: raw.price,
      prepTimeMinutes: raw.prepTimeMinutes,
      calories: raw.calories,
      imageUrl: raw.imageUrl,
      tags: raw.tags,
      isAvailable: raw.isAvailable,
      isFeatured: raw.isFeatured,
      autoDisabledReason: raw.autoDisabledReason,
      averageRating: raw.averageRating,
      ratingsCount: raw.ratingsCount,
      popularityScore: raw.popularityScore,
      recipeComponentsCount: raw.recipeRows.length,
      allergens,
      financialSummary,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
    };
  }

  async listStaffMenuItems(
    actor: AuthenticatedUser,
    query: ListMenuItemsQueryDto,
  ): Promise<PaginatedResult<StaffMenuItemDto>> {
    const pageResult = await this.menuRepository.listStaffMenuItems(query);
    return {
      ...pageResult,
      items: pageResult.items.map((item) =>
        this.projectStaffMenuItem(item, actor.role),
      ),
    };
  }

  async getStaffMenuItemById(
    actor: AuthenticatedUser,
    id: string,
  ): Promise<StaffMenuItemDto> {
    const raw = await this.menuRepository.findStaffMenuItemById(id);
    if (!raw) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على صنف القائمة المطلوب',
      });
    }
    return this.projectStaffMenuItem(raw, actor.role);
  }

  async createMenuItem(
    actor: AuthenticatedUser,
    dto: CreateMenuItemDto,
  ): Promise<StaffMenuItemDto> {
    const category = await this.menuRepository.findCategoryById(dto.categoryId);
    if (!category) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'CATEGORY_NOT_FOUND',
        message: 'الفئة المختارة للصنف غير موجودة في النظام',
      });
    }

    const created = await this.menuRepository.createMenuItem({
      categoryId: dto.categoryId,
      sku: generateAutoCode('ITM', dto.sku),
      nameAr: dto.nameAr.trim(),
      nameEn: normalizeOptionalString(dto.nameEn),
      descriptionAr: normalizeOptionalString(dto.descriptionAr),
      price: dto.price,
      prepTimeMinutes: dto.prepTimeMinutes,
      calories: dto.calories ?? null,
      imageUrl: normalizeOptionalString(dto.imageUrl),
      tags: dto.tags ?? [],
      isAvailable: dto.isAvailable ?? true,
      isFeatured: dto.isFeatured ?? false,
    });

    return this.projectStaffMenuItem(created, actor.role);
  }

  async updateMenuItem(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateMenuItemDto,
  ): Promise<StaffMenuItemDto> {
    if (dto.categoryId) {
      const category = await this.menuRepository.findCategoryById(
        dto.categoryId,
      );
      if (!category) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'CATEGORY_NOT_FOUND',
          message: 'الفئة الجديدة المحددة للصنف غير موجودة',
        });
      }
    }

    const updated = await this.menuRepository.updateMenuItem(id, dto);
    if (!updated) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على صنف القائمة المطلوب',
      });
    }
    return this.projectStaffMenuItem(updated, actor.role);
  }

  async toggleMenuItemAvailability(
    actor: AuthenticatedUser,
    id: string,
    dto: ToggleItemAvailabilityDto,
  ): Promise<StaffMenuItemDto> {
    const reason = dto.isAvailable
      ? null
      : normalizeOptionalString(dto.reason) ?? 'تم إيقاف الصنف إدارياً';

    const updated = await this.menuRepository.updateMenuItem(id, {
      isAvailable: dto.isAvailable,
      autoDisabledReason: reason,
    });
    if (!updated) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على صنف القائمة المطلوب',
      });
    }
    return this.projectStaffMenuItem(updated, actor.role);
  }

  async deleteMenuItem(id: string): Promise<{ deletedId: string }> {
    const existing = await this.menuRepository.findStaffMenuItemById(id);
    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على صنف القائمة المطلوب',
      });
    }
    const deleted = await this.menuRepository.deleteMenuItem(id);
    await this.storageGateway.deleteManagedImageByUrl(existing.imageUrl);
    return deleted;
  }

  // --- Supabase Storage Image Upload / Delete ---
  async uploadMenuItemImage(
    actor: AuthenticatedUser,
    id: string,
    file: UploadedImageInput | undefined,
  ): Promise<StaffMenuItemDto> {
    const existing = await this.menuRepository.findStaffMenuItemById(id);
    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على صنف القائمة المراد رفع صورته',
      });
    }

    const stored = await this.storageGateway.uploadMenuItemImage(
      id,
      file as UploadedImageInput,
    );

    const updated = await this.menuRepository.updateMenuItem(id, {
      imageUrl: stored.publicUrl,
    });
    if (!updated) {
      await this.storageGateway.deleteManagedImageByUrl(stored.publicUrl);
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على الصنف بعد رفع الصورة',
      });
    }

    if (existing.imageUrl && existing.imageUrl !== stored.publicUrl) {
      await this.storageGateway.deleteManagedImageByUrl(existing.imageUrl);
    }

    return this.projectStaffMenuItem(updated, actor.role);
  }

  async removeMenuItemImage(
    actor: AuthenticatedUser,
    id: string,
  ): Promise<StaffMenuItemDto> {
    const existing = await this.menuRepository.findStaffMenuItemById(id);
    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على صنف القائمة المطلوب',
      });
    }

    const updated = await this.menuRepository.updateMenuItem(id, {
      imageUrl: null,
    });
    if (!updated) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على صنف القائمة المطلوب',
      });
    }

    await this.storageGateway.deleteManagedImageByUrl(existing.imageUrl);
    return this.projectStaffMenuItem(updated, actor.role);
  }

  // --- Ingredients Catalog ---
  listIngredients(
    query: ListIngredientsQueryDto,
  ): Promise<PaginatedResult<IngredientDto>> {
    return this.menuRepository.listIngredients(query);
  }

  async getIngredientById(id: string): Promise<IngredientDto> {
    const ing = await this.menuRepository.findIngredientById(id);
    if (!ing) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'INGREDIENT_NOT_FOUND',
        message: 'لم يتم العثور على المكون المطلوب في الدليل',
      });
    }
    return ing;
  }

  createIngredient(dto: CreateIngredientDto): Promise<IngredientDto> {
    return this.menuRepository.createIngredient({
      code: generateAutoCode('ING', dto.code),
      nameAr: dto.nameAr.trim(),
      nameEn: normalizeOptionalString(dto.nameEn),
      unit: dto.unit,
      unitCost: dto.unitCost ?? 0,
      storageCategory: dto.storageCategory?.trim() || 'dry',
      allergenInfo: normalizeOptionalString(dto.allergenInfo),
      isPerishable: dto.isPerishable ?? true,
      shelfLifeDays: dto.shelfLifeDays ?? null,
      supplierName: normalizeOptionalString(dto.supplierName),
      isActive: dto.isActive ?? true,
    });
  }

  async updateIngredient(
    id: string,
    dto: UpdateIngredientDto,
  ): Promise<IngredientDto> {
    const updated = await this.menuRepository.updateIngredient(id, dto);
    if (!updated) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'INGREDIENT_NOT_FOUND',
        message: 'لم يتم العثور على المكون المطلوب في الدليل',
      });
    }
    return updated;
  }

  deleteIngredient(id: string): Promise<{ deletedId: string }> {
    return this.menuRepository.deleteIngredient(id);
  }

  // --- Recipes / Bill of Materials (BOM) ---
  private buildRecipeResponse(
    item: RawStaffMenuItemRecord,
    rows: readonly RawRecipeIngredientRow[],
    actorRole: UserRole,
  ): RecipeResponseDto {
    if (!canViewFinancialMargins(actorRole)) {
      const operational: KitchenRecipeDto = {
        viewMode: 'operational',
        menuItemId: item.id,
        menuItemSku: item.sku,
        menuItemNameAr: item.nameAr,
        prepTimeMinutes: item.prepTimeMinutes,
        isAvailable: item.isAvailable,
        components: rows.map((row) => ({
          id: row.id,
          ingredientId: row.ingredientId,
          ingredientCode: row.ingredientCode,
          ingredientNameAr: row.ingredientNameAr,
          ingredientNameEn: row.ingredientNameEn,
          ingredientIsActive: row.ingredientIsActive,
          unit: row.unit,
          unitLabelAr: MEASUREMENT_UNIT_LABELS_AR[row.unit],
          quantityRequired: row.quantityRequired,
          wasteFactorPct: row.wasteFactorPct,
          effectiveQuantity: computeEffectiveQuantity(
            row.quantityRequired,
            row.wasteFactorPct,
          ),
          isOptional: row.isOptional,
          allergenInfo: row.allergenInfo,
        })),
      };
      return operational;
    }

    const fin = calculateRecipeFinancials(item.price, rows);
    const adminView: AdminRecipeDto = {
      viewMode: 'financial',
      menuItemId: item.id,
      menuItemSku: item.sku,
      menuItemNameAr: item.nameAr,
      prepTimeMinutes: item.prepTimeMinutes,
      isAvailable: item.isAvailable,
      sellingPrice: fin.sellingPrice,
      totalEstimatedCost: fin.totalEstimatedCost,
      estimatedGrossProfit: fin.estimatedGrossProfit,
      estimatedGrossMarginPct: fin.estimatedGrossMarginPct,
      costCompleteness: fin.costCompleteness,
      isCompleteCostEstimate: fin.isCompleteCostEstimate,
      missingCostIngredients: fin.missingCostIngredients,
      inactiveIngredients: fin.inactiveIngredients,
      components: fin.components,
    };
    return adminView;
  }

  async getRecipeForMenuItem(
    actor: AuthenticatedUser,
    menuItemId: string,
  ): Promise<RecipeResponseDto> {
    const item = await this.menuRepository.findStaffMenuItemById(menuItemId);
    if (!item) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على الصنف المطلوب لعرض وصفته',
      });
    }
    return this.buildRecipeResponse(item, item.recipeRows, actor.role);
  }

  async replaceRecipeForMenuItem(
    actor: AuthenticatedUser,
    menuItemId: string,
    dto: ReplaceRecipeDto,
  ): Promise<AdminRecipeDto> {
    const rows = await this.menuRepository.replaceRecipeAtomic(
      menuItemId,
      dto.components,
    );
    const item = await this.menuRepository.findStaffMenuItemById(menuItemId);
    if (!item) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على الصنف المطلوب',
      });
    }
    return this.buildRecipeResponse(item, rows, actor.role) as AdminRecipeDto;
  }

  async addRecipeComponent(
    actor: AuthenticatedUser,
    menuItemId: string,
    dto: RecipeComponentInputDto,
  ): Promise<AdminRecipeDto> {
    const rows = await this.menuRepository.addRecipeComponent(menuItemId, dto);
    const item = await this.menuRepository.findStaffMenuItemById(menuItemId);
    if (!item) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على الصنف المطلوب',
      });
    }
    return this.buildRecipeResponse(item, rows, actor.role) as AdminRecipeDto;
  }

  async updateRecipeComponent(
    actor: AuthenticatedUser,
    menuItemId: string,
    ingredientId: string,
    dto: UpdateRecipeComponentDto,
  ): Promise<AdminRecipeDto> {
    const item = await this.menuRepository.findStaffMenuItemById(menuItemId);
    if (!item) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على الصنف المطلوب',
      });
    }
    const rows = await this.menuRepository.updateRecipeComponent(
      menuItemId,
      ingredientId,
      dto,
    );
    return this.buildRecipeResponse(item, rows, actor.role) as AdminRecipeDto;
  }

  async removeRecipeComponent(
    actor: AuthenticatedUser,
    menuItemId: string,
    ingredientId: string,
  ): Promise<AdminRecipeDto> {
    const item = await this.menuRepository.findStaffMenuItemById(menuItemId);
    if (!item) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'لم يتم العثور على الصنف المطلوب',
      });
    }
    const rows = await this.menuRepository.removeRecipeComponent(
      menuItemId,
      ingredientId,
    );
    return this.buildRecipeResponse(item, rows, actor.role) as AdminRecipeDto;
  }
}
