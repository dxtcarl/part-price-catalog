export function validateProduct(product) {
  const errors = {};
  if (!String(product.name ?? '').trim()) errors.name = 'Enter a part name.';
  if (!String(product.brand ?? '').trim()) errors.brand = 'Enter a brand.';
  if (!String(product.model ?? '').trim()) errors.model = 'Enter a model number.';

  const price = Number(product.price);
  if (product.price === '' || !Number.isFinite(price) || price < 0) {
    errors.price = 'Enter a valid price of RM 0 or more.';
  }
  return errors;
}

export function upsertProduct(products, product) {
  const index = products.findIndex((item) => item.id === product.id);
  if (index === -1) return [product, ...products];
  return products.map((item, itemIndex) => itemIndex === index ? product : item);
}

export function removeProduct(products, id) {
  return products.filter((product) => product.id !== id);
}

export function formatPrice(value) {
  return new Intl.NumberFormat('en-MY', {
    style: 'currency',
    currency: 'MYR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(value) || 0);
}

export function productUrl(baseUrl, id) {
  const url = new URL(baseUrl);
  url.hash = `/p/${encodeURIComponent(id)}`;
  return url.toString();
}
