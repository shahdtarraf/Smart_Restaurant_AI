import { describe, expect, it } from 'vitest';
import { analyzeReviewSentiment } from './sentiment.analyzer.js';

describe('analyzeReviewSentiment (Arabic & English)', () => {
  it('detects positive Arabic review with high ratings and no manager follow-up', () => {
    const result = analyzeReviewSentiment({
      overallRating: 5,
      serviceRating: 5,
      itemRatings: [5, 4],
      comment: 'الطعام لذيذ جداً والخدمة سريعة وممتازة',
    });

    expect(result.label).toBe('positive');
    expect(result.score).toBeGreaterThan(0.5);
    expect(result.detectedLanguage).toBe('ar');
    expect(result.requiresManagerFollowup).toBe(false);
    expect(result.matchedPositive.length).toBeGreaterThan(0);
  });

  it('detects negative Arabic review including negation ("غير طازج") and flags manager follow-up', () => {
    const result = analyzeReviewSentiment({
      overallRating: 2,
      serviceRating: 2,
      itemRatings: [1, 2],
      comment: 'الطلب متأخر والطعام بارد وغير طازج',
    });

    expect(result.label).toBe('negative');
    expect(result.score).toBeLessThan(-0.2);
    expect(result.requiresManagerFollowup).toBe(true);
    expect(result.matchedNegative.length).toBeGreaterThan(0);
  });

  it('detects positive and negative English reviews accurately', () => {
    const pos = analyzeReviewSentiment({
      overallRating: 5,
      serviceRating: 4,
      itemRatings: [5],
      comment: 'Amazing delicious food and very friendly staff!',
    });
    expect(pos.label).toBe('positive');
    expect(pos.detectedLanguage).toBe('en');
    expect(pos.requiresManagerFollowup).toBe(false);

    const neg = analyzeReviewSentiment({
      overallRating: 2,
      serviceRating: 3,
      itemRatings: [2],
      comment: 'The meal was cold, late, and not fresh at all.',
    });
    expect(neg.label).toBe('negative');
    expect(neg.detectedLanguage).toBe('en');
    expect(neg.requiresManagerFollowup).toBe(true);
  });

  it('handles mixed Arabic/English comments and star-only neutral reviews', () => {
    const mixed = analyzeReviewSentiment({
      overallRating: 4,
      serviceRating: 4,
      itemRatings: [4],
      comment: 'طعام رائع and great service',
    });
    expect(mixed.detectedLanguage).toBe('mixed');
    expect(mixed.label).toBe('positive');

    const starOnly = analyzeReviewSentiment({
      overallRating: 3,
      serviceRating: 3,
      itemRatings: [3],
      comment: null,
    });
    expect(starOnly.detectedLanguage).toBe('none');
    expect(starOnly.label).toBe('neutral');
    expect(starOnly.requiresManagerFollowup).toBe(false);
  });
});
