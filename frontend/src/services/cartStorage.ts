const CART_STORAGE_KEY = 'smart_restaurant_shared_cart_v1'

export interface SharedCartEntry {
  menuItemId: string
  nameAr: string
  unitPrice: number
  quantity: number
  imageUrl?: string | null
  prepTimeMinutes?: number
  specialInstructions?: string
}

export function readSharedCart(): SharedCartEntry[] {
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (x): x is SharedCartEntry =>
        typeof x === 'object' &&
        x !== null &&
        typeof (x as SharedCartEntry).menuItemId === 'string' &&
        typeof (x as SharedCartEntry).quantity === 'number' &&
        (x as SharedCartEntry).quantity > 0,
    )
  } catch {
    return []
  }
}

export function writeSharedCart(items: SharedCartEntry[]): void {
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items))
    window.dispatchEvent(new CustomEvent('smart-restaurant:cart-updated'))
  } catch {
    // ignore storage quota failures
  }
}

export function addToSharedCart(
  item: Omit<SharedCartEntry, 'quantity'>,
  qty = 1,
): SharedCartEntry[] {
  const current = readSharedCart()
  const idx = current.findIndex((c) => c.menuItemId === item.menuItemId)
  if (idx >= 0) {
    current[idx] = {
      ...current[idx],
      quantity: Math.min(50, current[idx].quantity + qty),
    }
  } else {
    current.push({ ...item, quantity: Math.max(1, qty) })
  }
  writeSharedCart(current)
  return current
}

export function clearSharedCart(): void {
  writeSharedCart([])
}

export function getSharedCartCount(): number {
  return readSharedCart().reduce((sum, x) => sum + x.quantity, 0)
}
