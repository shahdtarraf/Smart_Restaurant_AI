export type RecommendationStrategy =
  | 'personalized_history'
  | 'popular_fallback'
  | 'out_of_stock_substitute'
  | 'category_affinity';

export type RecommendationAction =
  | 'impression'
  | 'clicked'
  | 'added_to_cart'
  | 'ordered'
  | 'dismissed';

export interface RecommendedMenuItemDto {
  menuItemId: string;
  sku: string;
  nameAr: string;
  nameEn: string | null;
  descriptionAr: string | null;
  categoryId: string;
  categoryNameAr: string;
  price: number;
  prepTimeMinutes: number;
  calories: number | null;
  imageUrl: string | null;
  averageRating: number;
  ratingsCount: number;
  tags: string[];
  allergens: string[];
  strategy: RecommendationStrategy;
  score: number;
  rankPosition: number;
  reasonAr: string;
  isPurchasable: true;
  maxProduciblePortions: number | null;
}

export interface CustomerRecommendationsResponseDto {
  customerId: string | null;
  mode: 'personalized' | 'cold_start';
  basedOnOrdersCount: number;
  basedOnReviewsCount: number;
  items: RecommendedMenuItemDto[];
  generatedAt: string;
}

export interface SubstitutesResponseDto {
  unavailableMenuItemId: string;
  unavailableMenuItemNameAr: string | null;
  substitutes: RecommendedMenuItemDto[];
}

export interface RecommendationEventResponseDto {
  id: string;
  customerId: string | null;
  menuItemId: string;
  eventType: RecommendationAction;
  strategy: RecommendationStrategy;
  createdAt: string;
}
