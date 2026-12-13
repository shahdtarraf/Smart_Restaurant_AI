import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  MAX_MENU_IMAGE_BYTES,
  type UploadedImageInput,
} from './menu-storage.gateway.js';
import {
  type CreateCategoryDto,
  createCategorySchema,
  type CreateIngredientDto,
  createIngredientSchema,
  type CreateMenuItemDto,
  createMenuItemSchema,
  type DeleteCategoryQueryDto,
  deleteCategoryQuerySchema,
  type ListCategoriesQueryDto,
  listCategoriesQuerySchema,
  type ListIngredientsQueryDto,
  listIngredientsQuerySchema,
  type ListMenuItemsQueryDto,
  listMenuItemsQuerySchema,
  type PublicMenuQueryDto,
  publicMenuQuerySchema,
  type RecipeComponentInputDto,
  recipeComponentInputSchema,
  type ReplaceRecipeDto,
  replaceRecipeSchema,
  type ToggleItemAvailabilityDto,
  toggleItemAvailabilitySchema,
  type UpdateCategoryDto,
  updateCategorySchema,
  type UpdateIngredientDto,
  updateIngredientSchema,
  type UpdateMenuItemDto,
  updateMenuItemSchema,
  type UpdateRecipeComponentDto,
  updateRecipeComponentSchema,
} from './menu.schemas.js';
import { MenuService } from './menu.service.js';
import type {
  AdminRecipeDto,
  IngredientDto,
  MenuCategoryDto,
  MenuDashboardSummaryDto,
  PaginatedResult,
  PublicMenuCatalogDto,
  PublicMenuItemDto,
  RecipeResponseDto,
  StaffMenuItemDto,
} from './menu.types.js';

@Controller('menu')
export class MenuController {
  constructor(private readonly menuService: MenuService) {}

  // =========================================================================
  // 1. القائمة العامة للزبائن (Public / Customer Menu — Active & Available Only)
  // =========================================================================

  @Public()
  @Get('public')
  listPublicMenu(
    @Query(new JoiValidationPipe(publicMenuQuerySchema))
    query: PublicMenuQueryDto,
  ): Promise<PublicMenuCatalogDto> {
    return this.menuService.listPublicMenu(query);
  }

  @Public()
  @Get('public/items/:id')
  getPublicMenuItem(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<PublicMenuItemDto> {
    return this.menuService.getPublicMenuItem(id);
  }

  // =========================================================================
  // 2. ملخص لوحة إدارة القائمة والوصفات (Manager / Owner)
  // =========================================================================

  @Get('summary')
  @Roles('manager', 'owner')
  getDashboardSummary(): Promise<MenuDashboardSummaryDto> {
    return this.menuService.getDashboardSummary();
  }

  // =========================================================================
  // 3. إدارة فئات القائمة (Menu Categories CRUD)
  // =========================================================================

  @Get('categories')
  @Roles(
    'receptionist',
    'kitchen_staff',
    'inventory_officer',
    'manager',
    'owner',
  )
  listCategories(
    @Query(new JoiValidationPipe(listCategoriesQuerySchema))
    query: ListCategoriesQueryDto,
  ): Promise<MenuCategoryDto[]> {
    return this.menuService.listCategories(query);
  }

  @Get('categories/:id')
  @Roles(
    'receptionist',
    'kitchen_staff',
    'inventory_officer',
    'manager',
    'owner',
  )
  getCategoryById(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<MenuCategoryDto> {
    return this.menuService.getCategoryById(id);
  }

  @Post('categories')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createCategory(
    @Body(new JoiValidationPipe(createCategorySchema)) body: CreateCategoryDto,
  ): Promise<MenuCategoryDto> {
    return this.menuService.createCategory(body);
  }

  @Patch('categories/:id')
  @Roles('manager', 'owner')
  updateCategory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new JoiValidationPipe(updateCategorySchema)) body: UpdateCategoryDto,
  ): Promise<MenuCategoryDto> {
    return this.menuService.updateCategory(id, body);
  }

  @Delete('categories/:id')
  @Roles('manager', 'owner')
  deleteCategory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query(new JoiValidationPipe(deleteCategoryQuerySchema))
    query: DeleteCategoryQueryDto,
  ): Promise<{ deletedId: string; reassignedItemsCount: number }> {
    return this.menuService.deleteCategory(id, query);
  }

  // =========================================================================
  // 4. إدارة أصناف القائمة وصورها (Menu Items & Supabase Storage)
  // =========================================================================

  @Get('items')
  @Roles('receptionist', 'kitchen_staff', 'manager', 'owner')
  listStaffMenuItems(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listMenuItemsQuerySchema))
    query: ListMenuItemsQueryDto,
  ): Promise<PaginatedResult<StaffMenuItemDto>> {
    return this.menuService.listStaffMenuItems(actor, query);
  }

  @Get('items/:id')
  @Roles('receptionist', 'kitchen_staff', 'manager', 'owner')
  getStaffMenuItemById(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<StaffMenuItemDto> {
    return this.menuService.getStaffMenuItemById(actor, id);
  }

  @Post('items')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createMenuItem(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(createMenuItemSchema)) body: CreateMenuItemDto,
  ): Promise<StaffMenuItemDto> {
    return this.menuService.createMenuItem(actor, body);
  }

  @Patch('items/:id')
  @Roles('manager', 'owner')
  updateMenuItem(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new JoiValidationPipe(updateMenuItemSchema)) body: UpdateMenuItemDto,
  ): Promise<StaffMenuItemDto> {
    return this.menuService.updateMenuItem(actor, id, body);
  }

  @Patch('items/:id/availability')
  @Roles('manager', 'owner')
  toggleMenuItemAvailability(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new JoiValidationPipe(toggleItemAvailabilitySchema))
    body: ToggleItemAvailabilityDto,
  ): Promise<StaffMenuItemDto> {
    return this.menuService.toggleMenuItemAvailability(actor, id, body);
  }

  @Delete('items/:id')
  @Roles('manager', 'owner')
  deleteMenuItem(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ deletedId: string }> {
    return this.menuService.deleteMenuItem(id);
  }

  @Post('items/:id/image')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: MAX_MENU_IMAGE_BYTES + 64 * 1024,
        files: 1,
      },
    }),
  )
  uploadMenuItemImage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @UploadedFile() file: UploadedImageInput | undefined,
  ): Promise<StaffMenuItemDto> {
    return this.menuService.uploadMenuItemImage(actor, id, file);
  }

  @Delete('items/:id/image')
  @Roles('manager', 'owner')
  removeMenuItemImage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<StaffMenuItemDto> {
    return this.menuService.removeMenuItemImage(actor, id);
  }

  // =========================================================================
  // 5. دليل المواد الأولية والمكونات (Ingredients Catalog CRUD)
  // =========================================================================

  @Get('ingredients')
  @Roles('inventory_officer', 'manager', 'owner')
  listIngredients(
    @Query(new JoiValidationPipe(listIngredientsQuerySchema))
    query: ListIngredientsQueryDto,
  ): Promise<PaginatedResult<IngredientDto>> {
    return this.menuService.listIngredients(query);
  }

  @Get('ingredients/:id')
  @Roles('inventory_officer', 'manager', 'owner')
  getIngredientById(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<IngredientDto> {
    return this.menuService.getIngredientById(id);
  }

  @Post('ingredients')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createIngredient(
    @Body(new JoiValidationPipe(createIngredientSchema))
    body: CreateIngredientDto,
  ): Promise<IngredientDto> {
    return this.menuService.createIngredient(body);
  }

  @Patch('ingredients/:id')
  @Roles('manager', 'owner')
  updateIngredient(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new JoiValidationPipe(updateIngredientSchema))
    body: UpdateIngredientDto,
  ): Promise<IngredientDto> {
    return this.menuService.updateIngredient(id, body);
  }

  @Delete('ingredients/:id')
  @Roles('manager', 'owner')
  deleteIngredient(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ deletedId: string }> {
    return this.menuService.deleteIngredient(id);
  }

  // =========================================================================
  // 6. الوصفات المعيارية وتكلفة الإنتاج (Recipes / Bill of Materials BOM)
  // =========================================================================

  @Get('items/:id/recipe')
  @Roles('kitchen_staff', 'manager', 'owner')
  getRecipeForMenuItem(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<RecipeResponseDto> {
    return this.menuService.getRecipeForMenuItem(actor, id);
  }

  @Put('items/:id/recipe')
  @Roles('manager', 'owner')
  replaceRecipeForMenuItem(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new JoiValidationPipe(replaceRecipeSchema)) body: ReplaceRecipeDto,
  ): Promise<AdminRecipeDto> {
    return this.menuService.replaceRecipeForMenuItem(actor, id, body);
  }

  @Post('items/:id/recipe/components')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  addRecipeComponent(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new JoiValidationPipe(recipeComponentInputSchema))
    body: RecipeComponentInputDto,
  ): Promise<AdminRecipeDto> {
    return this.menuService.addRecipeComponent(actor, id, body);
  }

  @Patch('items/:id/recipe/components/:ingredientId')
  @Roles('manager', 'owner')
  updateRecipeComponent(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('ingredientId', new ParseUUIDPipe()) ingredientId: string,
    @Body(new JoiValidationPipe(updateRecipeComponentSchema))
    body: UpdateRecipeComponentDto,
  ): Promise<AdminRecipeDto> {
    return this.menuService.updateRecipeComponent(
      actor,
      id,
      ingredientId,
      body,
    );
  }

  @Delete('items/:id/recipe/components/:ingredientId')
  @Roles('manager', 'owner')
  removeRecipeComponent(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('ingredientId', new ParseUUIDPipe()) ingredientId: string,
  ): Promise<AdminRecipeDto> {
    return this.menuService.removeRecipeComponent(actor, id, ingredientId);
  }
}
