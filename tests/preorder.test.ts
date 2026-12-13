import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, describeApiError } from '../src/lib/api.ts';
import { normalizeOrder, normalizeProduct, toCartItem } from '../src/lib/normalize.ts';
import {
  canAddToCart,
  canSubmitCheckout,
  PREORDER_MIXED_CART_TOAST,
  PREORDER_POLICY_TEXT,
  reconcileCartItems,
} from '../src/lib/preorder.ts';

test('PREORDER_POLICY_TEXT matches exact required copy', () => {
  assert.equal(
    PREORDER_POLICY_TEXT,
    'Pre-bookings can be cancelled for a full refund until your item ships: contact us to cancel. Refunds go back to the original payment method.'
  );
});

test('normalizeProduct defaults preorder fields safely when missing', () => {
  const product = normalizeProduct({ _id: 'p1', name: 'Distortion ONE', price: 2499 });
  assert.ok(product);
  assert.equal(product.preorderAvailable, false);
  assert.equal(product.preorderEstimate, undefined);
});

test('normalizeProduct keeps preorderEstimate only when preorderAvailable is true', () => {
  const enabled = normalizeProduct({
    _id: 'p1',
    name: 'Distortion ONE',
    status: 'out_of_stock',
    preorderAvailable: true,
    preorderEstimate: ' 2–3 weeks ',
  });
  assert.ok(enabled);
  assert.equal(enabled.preorderAvailable, true);
  assert.equal(enabled.preorderEstimate, '2–3 weeks');

  const disabled = normalizeProduct({
    _id: 'p2',
    name: 'Distortion ONE',
    status: 'out_of_stock',
    preorderAvailable: false,
    preorderEstimate: '2–3 weeks',
  });
  assert.ok(disabled);
  assert.equal(disabled.preorderAvailable, false);
  assert.equal(disabled.preorderEstimate, undefined);
});

test('toCartItem sets fulfillmentType and preorderEstimate from product', () => {
  const preorderProduct = normalizeProduct({
    _id: 'p1',
    name: 'Distortion ONE',
    price: 2499,
    status: 'out_of_stock',
    preorderAvailable: true,
    preorderEstimate: '3 weeks',
  })!;
  const preorderLine = toCartItem(preorderProduct, 2);
  assert.equal(preorderLine.fulfillmentType, 'preorder');
  assert.equal(preorderLine.preorderEstimate, '3 weeks');

  const standardProduct = normalizeProduct({
    _id: 'p2',
    name: 'Distortion ONE',
    price: 2499,
    stock: 5,
    status: 'active',
  })!;
  const standardLine = toCartItem(standardProduct, 1);
  assert.equal(standardLine.fulfillmentType, 'standard');
  assert.equal(standardLine.preorderEstimate, undefined);
});

test('normalizeOrder maps orderType and preorder.estimate with safe standard default', () => {
  const preorder = normalizeOrder({
    _id: 'ord_1',
    orderNumber: 'ORD-100',
    orderType: 'preorder',
    preorder: { estimate: 'Mid January' },
  });
  assert.ok(preorder);
  assert.equal(preorder.orderType, 'preorder');
  assert.equal(preorder.preorderEstimate, 'Mid January');

  const standard = normalizeOrder({
    _id: 'ord_2',
    orderNumber: 'ORD-101',
    preorder: { estimate: 'Ignored when standard' },
  });
  assert.ok(standard);
  assert.equal(standard.orderType, 'standard');
  assert.equal(standard.preorderEstimate, undefined);
});

test('canAddToCart prevents mixing standard and preorder items', () => {
  const standardItem = { id: 'p1', name: 'A', subtitle: '', price: 100, quantity: 1, image: '', fulfillmentType: 'standard' as const };
  const preorderItem = { id: 'p2', name: 'B', subtitle: '', price: 100, quantity: 1, image: '', fulfillmentType: 'preorder' as const };

  assert.equal(canAddToCart([], standardItem), true);
  assert.equal(canAddToCart([], preorderItem), true);
  assert.equal(canAddToCart([standardItem], standardItem), true);
  assert.equal(canAddToCart([preorderItem], preorderItem), true);
  assert.equal(canAddToCart([standardItem], preorderItem), false);
  assert.equal(canAddToCart([preorderItem], standardItem), false);
  assert.equal(
    PREORDER_MIXED_CART_TOAST,
    'Pre-book items must be checked out separately. Remove the other items first.'
  );
});

test('reconcileCartItems handles preorder transitions and standard-to-preorder removal', () => {
  const preorderStillAvailable = normalizeProduct({
    _id: 'p1',
    name: 'Distortion ONE',
    price: 2499,
    status: 'out_of_stock',
    preorderAvailable: true,
    preorderEstimate: '3 weeks',
  })!;
  const preorderDisabled = normalizeProduct({
    _id: 'p2',
    name: 'Fuzz Two',
    price: 2999,
    status: 'out_of_stock',
    preorderAvailable: false,
  })!;
  const preorderNowInStock = normalizeProduct({
    _id: 'p3',
    name: 'Overdrive Three',
    price: 1999,
    stock: 4,
    status: 'active',
    preorderAvailable: false,
  })!;

  const cart = [
    { id: 'p1', name: 'Distortion ONE', subtitle: '', price: 2499, quantity: 6, image: '', fulfillmentType: 'preorder' as const, preorderEstimate: '2 weeks' },
    { id: 'p2', name: 'Fuzz Two', subtitle: '', price: 2999, quantity: 1, image: '', fulfillmentType: 'preorder' as const },
    { id: 'p3', name: 'Overdrive Three', subtitle: '', price: 1999, quantity: 1, image: '', fulfillmentType: 'preorder' as const },
    { id: 'p1', name: 'Distortion ONE', subtitle: '', price: 2499, quantity: 1, image: '', fulfillmentType: 'standard' as const },
  ];

  const res = reconcileCartItems(cart, [preorderStillAvailable, preorderDisabled, preorderNowInStock]);

  assert.equal(res.removedNotices.length, 3);
  assert.match(res.removedNotices[0].message, /Pre-booking is no longer available/);
  assert.match(res.removedNotices[1].message, /Now in stock — please add it again as a normal item/);
  assert.match(res.removedNotices[2].message, /Now pre-book only: add it again as a pre-booking/);
  assert.deepEqual(res.quantityAdjustments, [{ id: 'p1', quantity: 5 }]);
  assert.equal(res.updatedItems.length, 1);
  assert.equal(res.updatedItems[0].preorderEstimate, '3 weeks');
});

test('canSubmitCheckout enforces preorder consent checkbox', () => {
  assert.equal(canSubmitCheckout(true, false, false), false);
  assert.equal(canSubmitCheckout(true, true, false), true);
  assert.equal(canSubmitCheckout(true, true, true), false);
  assert.equal(canSubmitCheckout(false, false, false), true);
});

test('describeApiError maps preorder error codes to clear messages', () => {
  assert.equal(
    describeApiError(new ApiError('conflict', 'Preorder ack required', 409, [], 'PREORDER_ACK_REQUIRED')),
    'Please confirm the pre-booking acknowledgement checkbox before paying.'
  );
  assert.equal(
    describeApiError(new ApiError('conflict', 'Mixed cart', 409, [], 'MIXED_CART_NOT_ALLOWED')),
    'Pre-book items must be checked out separately. Remove the other items first.'
  );
  assert.equal(
    describeApiError(new ApiError('validation', 'Prepayment required', 400, [], 'PREORDER_REQUIRES_PREPAYMENT')),
    'Pre-bookings require online payment via Razorpay.'
  );
});
