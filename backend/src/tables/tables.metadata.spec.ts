import { describe, expect, it } from 'vitest';
import {
  computeTableFitScore,
  parseTableNotesMetadata,
  serializeTableNotesMetadata,
} from './tables.metadata.js';

describe('tables.metadata', () => {
  it('يحفظ ويسترجع إحداثيات مخطط الصالة والقسم مع عزل النص البشري للوصف', () => {
    const encoded = serializeTableNotesMetadata({
      description: 'قرب النافذة المطلة على الحديقة',
      layout: {
        floorX: 245,
        floorY: 180,
        shape: 'round',
        section: 'الجناح العائلي',
      },
    });

    const parsed = parseTableNotesMetadata(encoded, 4, 'indoor');
    expect(parsed.hasExplicitLayout).toBe(true);
    expect(parsed.description).toBe('قرب النافذة المطلة على الحديقة');
    expect(parsed.layout).toEqual({
      floorX: 245,
      floorY: 180,
      shape: 'round',
      section: 'الجناح العائلي',
    });
  });

  it('يحسب إحداثيات افتراضية آمنة عند عدم وجود تخطيط مخصص محفوظ مسبقاً', () => {
    const parsed = parseTableNotesMetadata('طاولة قياسية', 3, 'outdoor');
    expect(parsed.hasExplicitLayout).toBe(false);
    expect(parsed.description).toBe('طاولة قياسية');
    expect(parsed.layout.floorX).toBeGreaterThanOrEqual(40);
    expect(parsed.layout.floorY).toBeGreaterThanOrEqual(420);
  });

  it('يفضّل الطاولة الأصغر الكافية ضمن المنطقة المفضلة عند حساب ملاءمة السعة', () => {
    const exactIndoor = computeTableFitScore({
      capacity: 4,
      partySize: 4,
      zone: 'indoor',
      preferredZone: 'indoor',
      status: 'available',
    });
    const oversizedIndoor = computeTableFitScore({
      capacity: 10,
      partySize: 4,
      zone: 'indoor',
      preferredZone: 'indoor',
      status: 'available',
    });
    const exactOutdoor = computeTableFitScore({
      capacity: 4,
      partySize: 4,
      zone: 'outdoor',
      preferredZone: 'indoor',
      status: 'available',
    });
    const tooSmall = computeTableFitScore({
      capacity: 2,
      partySize: 4,
      zone: 'indoor',
      preferredZone: 'indoor',
      status: 'available',
    });

    expect(tooSmall).toBe(0);
    expect(exactIndoor).toBeGreaterThan(oversizedIndoor);
    expect(exactIndoor).toBeGreaterThan(exactOutdoor);
  });
});
