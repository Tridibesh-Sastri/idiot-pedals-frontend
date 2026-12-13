import type { CartItem, FulfillmentType, Product } from '../types';

/**
 * Shared pre-booking policy copy and pure helpers.
 */
export const PREORDER_POLICY_TEXT =
  'Pre-bookings can be cancelled for a full refund until your item ships: contact us to cancel. Refunds go back to the original payment method.';

export const PREORDER_MIXED_CART_TOAST =
  'Pre-book items must be checked out separately. Remove the other items first.';

export function getItemFulfillmentType(item: Pick<CartItem, 'fulfillmentType'>): FulfillmentType {
  return item.fulfillmentType === 'preorder' ? 'preorder' : 'standard';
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
