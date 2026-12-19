import {
  TABLE_SHAPES,
  type TableFloorLayoutMeta,
  type TableShape,
  type TableZone,
} from './tables.types.js';

const FLOOR_META_PREFIX = '[[FLOOR_META:';
const FLOOR_META_REGEX = /\n?\[\[FLOOR_META:(\{.*?\})\]\]\s*$/;

export interface ParsedTableNotes {
  description: string | null;
  layout: TableFloorLayoutMeta;
  hasExplicitLayout: boolean;
}

/**
 * يحسب إحداثيات افتراضية منتظمة على مخطط الصالة استناداً لرقم الطاولة والمنطقة
 * في حال لم يُحفظ ترتيب يدوي بعد.
 */
export function computeDefaultFloorPosition(
  tableNumber: number,
  zone: TableZone,
): { floorX: number; floorY: number } {
  const index = Math.max(0, tableNumber - 1);
  const col = index % 5;
  const row = Math.floor(index / 5);
  const baseY = zone === 'outdoor' ? 420 : 40;
  return {
    floorX: 40 + col * 185,
    floorY: Math.min(720, baseY + row * 145),
  };
}

export function clampCoordinate(val: number, max: number): number {
  if (!Number.isFinite(val)) return 40;
  return Math.max(0, Math.min(max, Math.round(val)));
}

export function parseTableNotesMetadata(
  rawNotes: string | null | undefined,
  tableNumber: number,
  zone: TableZone,
): ParsedTableNotes {
  const fallbackPos = computeDefaultFloorPosition(tableNumber, zone);
  const defaults: TableFloorLayoutMeta = {
    floorX: fallbackPos.floorX,
    floorY: fallbackPos.floorY,
    shape: 'rectangle',
    section: null,
  };

  if (!rawNotes || rawNotes.trim() === '') {
    return { description: null, layout: defaults, hasExplicitLayout: false };
  }

  const match = FLOOR_META_REGEX.exec(rawNotes);
  if (!match) {
    return {
      description: rawNotes.trim(),
      layout: defaults,
      hasExplicitLayout: false,
    };
  }

  const cleanDesc = rawNotes.slice(0, match.index).trim();
  try {
    const parsed = JSON.parse(match[1]) as Partial<{
      x: number;
      y: number;
      shape: string;
      section: string | null;
    }>;
    const shape: TableShape =
      parsed.shape && (TABLE_SHAPES as readonly string[]).includes(parsed.shape)
        ? (parsed.shape as TableShape)
        : 'rectangle';
    const section =
      typeof parsed.section === 'string' && parsed.section.trim() !== ''
        ? parsed.section.trim().slice(0, 60)
        : null;

    return {
      description: cleanDesc !== '' ? cleanDesc : null,
      layout: {
        floorX:
          typeof parsed.x === 'number'
            ? clampCoordinate(parsed.x, 1200)
            : defaults.floorX,
        floorY:
          typeof parsed.y === 'number'
            ? clampCoordinate(parsed.y, 800)
            : defaults.floorY,
        shape,
        section,
      },
      hasExplicitLayout: true,
    };
  } catch {
    return {
      description: cleanDesc !== '' ? cleanDesc : null,
      layout: defaults,
      hasExplicitLayout: false,
    };
  }
}

export function serializeTableNotesMetadata(params: {
  description: string | null;
  layout: TableFloorLayoutMeta;
}): string {
  const cleanDesc =
    params.description && params.description.trim() !== ''
      ? params.description.trim()
      : '';
  const meta = JSON.stringify({
    x: clampCoordinate(params.layout.floorX, 1200),
    y: clampCoordinate(params.layout.floorY, 800),
    shape: params.layout.shape,
    section:
      params.layout.section && params.layout.section.trim() !== ''
        ? params.layout.section.trim().slice(0, 60)
        : null,
  });
  const tag = `${FLOOR_META_PREFIX}${meta}]]`;
  return cleanDesc ? `${cleanDesc}\n${tag}` : tag;
}

/**
 * يحسب درجة ملاءمة الطاولة لعدد الضيوف والمنطقة المفضلة (كلما ارتفعت الدرجة كانت الطاولة أنسب،
 * مع تفضيل الطاولة الأصغر الكافية لتجنب إهدار طاولات كبيرة لمجموعات صغيرة).
 */
export function computeTableFitScore(params: {
  capacity: number;
  partySize: number;
  zone: TableZone;
  preferredZone?: TableZone | null;
  status: string;
}): number {
  if (params.capacity < params.partySize) return 0;
  const wasteSeats = params.capacity - params.partySize;
  let score = 100 - Math.min(60, wasteSeats * 12);
  if (params.preferredZone && params.zone === params.preferredZone) {
    score += 25;
  }
  if (params.status === 'available') {
    score += 10;
  }
  return Math.max(1, score);
}
