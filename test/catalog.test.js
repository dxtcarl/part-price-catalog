import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPrice, productUrl, removeProduct, upsertProduct, validateProduct } from '../src/catalog.js';

const part = { id: 'battery-1', name: 'iPhone 12 Battery', brand: 'Apple', model: 'A2403', price: 149.9 };

test('accepts a complete product with a non-negative numeric price', () => {
  assert.deepEqual(validateProduct(part), {});
});

test('reports missing product details and invalid prices', () => {
  assert.deepEqual(validateProduct({ name: '', brand: '', model: '', price: -1 }), {
    name: 'Enter a part name.',
    brand: 'Enter a brand.',
    model: 'Enter a model number.',
    price: 'Enter a valid price of RM 0 or more.'
  });
});

test('upserts a product by id without duplicating it', () => {
  const updated = upsertProduct([part], { ...part, price: 159 });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].price, 159);
});

test('removes only the selected product', () => {
  assert.deepEqual(removeProduct([part, { ...part, id: 'screen-1' }], part.id), [{ ...part, id: 'screen-1' }]);
});

test('formats prices as Malaysian ringgit', () => {
  assert.equal(formatPrice(149.9), 'RM 149.90');
});

test('creates a scannable public product URL', () => {
  assert.equal(productUrl('https://parts.example', 'screen 1'), 'https://parts.example/#/p/screen%201');
});
