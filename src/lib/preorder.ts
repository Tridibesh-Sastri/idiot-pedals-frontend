import type { CartItem, FulfillmentType } from '../types';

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
