import type { CartItem, FulfillmentType, Product } from '../types';

/**
 * Shared pre-booking policy copy and pure helpers.
 */
export const PREORDER_POLICY_TEXT =
  'Pre-bookings can be cancelled for a full refund until your item ships: contact us to cancel. Refunds go back to the original payment method.';

export const PREORDER_MIXED_CART_TOAST =
  'Pre-book items must be checked out separately. Remove the other items first.';

export const STANDARD_MAX_QUANTITY = 10;
export const PREORDER_MAX_QUANTITY = 5;

export function getItemFulfillmentType(item: Pick<CartItem, 'fulfillmentType'>): FulfillmentType {
  return item.fulfillmentType === 'preorder' ? 'preorder' : 'standard';
}

export function maxQuantityForItem(
  item: Pick<CartItem, 'fulfillmentType'>,
  availableStock?: number
): number {
  if (getItemFulfillmentType(item) === 'preorder') {
    return PREORDER_MAX_QUANTITY;
  }
  if (typeof availableStock === 'number' && Number.isFinite(availableStock)) {
    return Math.max(1, Math.min(STANDARD_MAX_QUANTITY, Math.trunc(availableStock)));
  }
  return STANDARD_MAX_QUANTITY;
}

export function clampItemQuantity(
  value: unknown,
  item: Pick<CartItem, 'fulfillmentType'>,
  availableStock?: number
): number {
  const maxQty = maxQuantityForItem(item, availableStock);
  const parsed = Math.trunc(Number(value));
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.min(maxQty, parsed));
}

export function sanitizeStoredCartItem(value: unknown): CartItem | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;

  const id = typeof record.id === 'string' ? record.id : '';
  const name = typeof record.name === 'string' ? record.name : '';
  const price = Number(record.price);

  if (!id || !name || !Number.isFinite(price) || price < 0) return null;

  const fulfillmentType: FulfillmentType =
    record.fulfillmentType === 'preorder' ? 'preorder' : 'standard';
  const preorderEstimate =
    fulfillmentType === 'preorder' &&
    typeof record.preorderEstimate === 'string' &&
    record.preorderEstimate.trim()
      ? record.preorderEstimate.trim()
      : undefined;

  return {
    id,
    name,
    subtitle: typeof record.subtitle === 'string' ? record.subtitle : '',
    price,
    quantity: clampItemQuantity(record.quantity, { fulfillmentType }),
    image: typeof record.image === 'string' ? record.image : '',
    slug: typeof record.slug === 'string' ? record.slug : undefined,
    currency: typeof record.currency === 'string' ? record.currency : 'INR',
    availableStock: Number.isFinite(Number(record.availableStock))
      ? Number(record.availableStock)
      : undefined,
    fulfillmentType,
    preorderEstimate,
  };
}

/**
 * Pure mixing guard: a pre-order item cannot be added while standard items exist,
 * and a standard item cannot be added while pre-order items exist.
 */
export function canAddToCart(existingItems: readonly CartItem[], incoming: Pick<CartItem, 'fulfillmentType'>): boolean {
  if (existingItems.length === 0) return true;
  const incomingType = getItemFulfillmentType(incoming);
  return existingItems.every((entry) => getItemFulfillmentType(entry) === incomingType);
}

export interface ReconcileNotice {
  id: string;
  name: string;
  message: string;
}

export interface ReconcileResult {
  removedNotices: ReconcileNotice[];
  updatedItems: CartItem[];
  priceChanges: string[];
  quantityAdjustments: { id: string; quantity: number }[];
}

export function reconcileCartItems(
  items: readonly CartItem[],
  products: readonly Product[]
): ReconcileResult {
  const byId = new Map(products.map((product) => [product.id, product]));
  const removedNotices: ReconcileNotice[] = [];
  const updatedItems: CartItem[] = [];
  const priceChanges: string[] = [];
  const quantityAdjustments: { id: string; quantity: number }[] = [];

  for (const item of items) {
    const product = byId.get(item.id);
    const isPreorderItem = getItemFulfillmentType(item) === 'preorder';

    if (!product) {
      removedNotices.push({
        id: item.id,
        name: item.name,
        message: `${item.name}: No longer available.`,
      });
      continue;
    }

    if (isPreorderItem) {
      if (!product.preorderAvailable) {
        const message =
          product.status === 'active' && product.availableStock > 0
            ? `${item.name}: Now in stock — please add it again as a normal item.`
            : `${item.name}: Pre-booking is no longer available.`;
        removedNotices.push({ id: item.id, name: item.name, message });
        continue;
      }

      if (product.price !== item.price) {
        priceChanges.push(
          `${product.name}: ₹${item.price.toLocaleString('en-IN')} → ₹${product.price.toLocaleString('en-IN')}`
        );
      }

      if (product.price !== item.price || product.preorderEstimate !== item.preorderEstimate) {
        updatedItems.push({
          ...item,
          name: product.name,
          subtitle: product.sku || product.slug,
          price: product.price,
          image: product.images[0] ?? item.image,
          availableStock: product.availableStock,
          fulfillmentType: 'preorder',
          preorderEstimate: product.preorderEstimate,
        });
      }

      if (item.quantity > 5) {
        quantityAdjustments.push({ id: item.id, quantity: 5 });
      }
      continue;
    }

    // Standard cart line
    if (product.status !== 'active' || product.availableStock <= 0) {
      const message = product.preorderAvailable
        ? `${item.name}: Now pre-book only: add it again as a pre-booking`
        : `${item.name}: No longer available.`;
      removedNotices.push({ id: item.id, name: item.name, message });
      continue;
    }

    if (product.price !== item.price) {
      priceChanges.push(
        `${product.name}: ₹${item.price.toLocaleString('en-IN')} → ₹${product.price.toLocaleString('en-IN')}`
      );
      updatedItems.push({
        ...item,
        name: product.name,
        subtitle: product.sku || product.slug,
        price: product.price,
        image: product.images[0] ?? item.image,
        availableStock: product.availableStock,
        fulfillmentType: 'standard',
        preorderEstimate: undefined,
      });
    }

    if (item.quantity > product.availableStock) {
      quantityAdjustments.push({
        id: item.id,
        quantity: Math.min(item.quantity, product.availableStock),
      });
    }
  }

  return { removedNotices, updatedItems, priceChanges, quantityAdjustments };
}

export function canSubmitCheckout(
  hasPreorderItems: boolean,
  preorderConsentChecked: boolean,
  isProcessing: boolean
): boolean {
  if (isProcessing) return false;
  if (hasPreorderItems && !preorderConsentChecked) return false;
  return true;
}
