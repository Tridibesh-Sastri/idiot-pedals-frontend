import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOrder, normalizeProduct, toCartItem } from '../src/lib/normalize.ts';
import {
  canAddToCart,
  PREORDER_MIXED_CART_TOAST,
  PREORDER_POLICY_TEXT,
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
