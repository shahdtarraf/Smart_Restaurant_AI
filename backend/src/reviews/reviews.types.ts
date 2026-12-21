export type SentimentLabel = 'positive' | 'neutral' | 'negative';

export interface SentimentAnalysisResult {
  label: SentimentLabel;
  score: number; // -1.000 to 1.000
  detectedLanguage: 'ar' | 'en' | 'mixed' | 'none';
  matchedPositive: string[];
  matchedNegative: string[];
  requiresManagerFollowup: boolean;
}

export interface ItemReviewDto {
  id: string;
  orderReviewId: string;
  orderItemId: string;
  menuItemId: string;
  menuItemNameAr: string;
  customerId: string;
  customerName?: string;
  rating: number;
  comment: string | null;
  createdAt: string;
}

export interface OrderReviewDto {
  id: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  serviceRating: number;
  overallRating: number;
  comment: string | null;
  sentimentLabel: SentimentLabel | null;
  sentimentScore: number | null;
  requiresManagerFollowup: boolean;
  followedUpBy: string | null;
  followedUpByName: string | null;
  followedUpAt: string | null;
  createdAt: string;
  updatedAt: string;
  itemReviews: ItemReviewDto[];
}

export interface ReviewEligibleOrderItemDto {
  orderItemId: string;
  menuItemId: string;
  nameAr: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
}

export interface ReviewEligibleOrderDto {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  totalAmount: number;
  placedAt: string;
  deliveredAt: string | null;
  isReviewed: boolean;
  existingReviewId: string | null;
  existingOverallRating: number | null;
  items: ReviewEligibleOrderItemDto[];
}

export interface ReviewsSummaryDto {
  totalReviews: number;
  avgOverallRating: number;
  avgServiceRating: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  satisfactionPct: number;
  pendingFollowupsCount: number;
  lowestRatedItems: {
    menuItemId: string;
    nameAr: string;
    averageRating: number;
    ratingsCount: number;
  }[];
  recentNegativeReviews: OrderReviewDto[];
}

export interface PaginatedReviewsDto {
  items: OrderReviewDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PublicMenuItemReviewsDto {
  menuItemId: string;
  averageRating: number;
  ratingsCount: number;
  reviews: {
    id: string;
    rating: number;
    comment: string | null;
    reviewerFirstName: string;
    createdAt: string;
  }[];
}
