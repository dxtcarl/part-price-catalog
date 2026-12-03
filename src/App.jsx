import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { formatPrice, productUrl, removeProduct, upsertProduct, validateProduct } from './catalog.js';

const STORAGE_KEY = 'partwise.catalog.v1';

function readCatalog() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function getProductRoute() {
  const match = window.location.hash.match(/^#\/p\/(.+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() || `part-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function Mark({ small = false }) {
  return <span aria-hidden="true" className={`brand-mark${small ? ' brand-mark--small' : ''}`}><i /><i /><i /><i /></span>;
}

function ArrowIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" className="icon"><path d="M4 10h11M10 5l5 5-5 5" /></svg>;
}

function PlusIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" className="icon"><path d="M10 4v12M4 10h12" /></svg>;
}

function SearchIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" className="icon icon--search"><circle cx="8.7" cy="8.7" r="5.7" /><path d="m13 13 4 4" /></svg>;
}

function App() {
  const [products, setProducts] = useState(readCatalog);
  const [routeId, setRouteId] = useState(getProductRoute);
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onHashChange = () => setRouteId(getProductRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
  }, [products]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const filteredProducts = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return products;
    return products.filter((product) => [product.name, product.brand, product.model, product.category]
      .some((value) => String(value || '').toLocaleLowerCase().includes(term)));
  }, [products, query]);

  const product = routeId ? products.find((item) => item.id === routeId) : null;
  const brandCount = new Set(products.map((item) => item.brand.trim().toLowerCase()).filter(Boolean)).size;
  const totalInventoryValue = products.reduce((sum, item) => sum + Number(item.price || 0), 0);

  function saveProduct(formProduct) {
    const errors = validateProduct(formProduct);
    if (Object.keys(errors).length) return errors;
    const savedProduct = {
      ...formProduct,
      name: formProduct.name.trim(),
      brand: formProduct.brand.trim(),
      model: formProduct.model.trim(),
      category: formProduct.category || 'Other',
      price: Number(formProduct.price),
      id: formProduct.id || makeId(),
      updatedAt: new Date().toISOString()
    };
    setProducts((current) => upsertProduct(current, savedProduct));
    setModal(null);
    setToast(formProduct.id ? 'Part details updated.' : 'Part added to your catalog.');
    return {};
  }

  function deleteProduct(id) {
    if (!window.confirm('Remove this part from your catalog?')) return;
    setProducts((current) => removeProduct(current, id));
    setModal(null);
    setToast('Part removed.');
  }

  async function copyLink(item) {
    const link = productUrl(window.location.origin, item.id);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setToast('Product link copied.');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy this product link:', link);
    }
  }

  if (routeId) {
    return <CustomerPage product={product} onBack={() => { window.location.hash = '/'; }} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand-lockup" href="#/" aria-label="Partwise catalog home">
          <Mark />
          <span className="brand-name">partwise<span className="brand-period">.</span></span>
        </a>
        <div className="workspace-label">ADMIN VIEW</div>
        <nav className="side-nav" aria-label="Main navigation">
          <a className="nav-item nav-item--active" href="#/">
            <svg aria-hidden="true" viewBox="0 0 20 20" className="icon"><rect x="3" y="3" width="5" height="5" rx="1"/><rect x="12" y="3" width="5" height="5" rx="1"/><rect x="3" y="12" width="5" height="5" rx="1"/><rect x="12" y="12" width="5" height="5" rx="1"/></svg>
            <span>Parts catalog</span>
            <span className="nav-count">{products.length}</span>
          </a>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note-icon">i</div>
          <div><strong>Simple, clear pricing</strong><p>Let customers check parts before they ask.</p></div>
        </div>
        <div className="sidebar-footer"><span className="status-dot" /> Local catalog prototype</div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Admin view</span><span className="crumb-slash">/</span><strong>Parts catalog</strong></div>
          <div className="topbar-right"><span className="currency-pill">MYR <span>RM</span></span><div className="avatar">P</div></div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> REPLACEMENT PARTS</div>
              <h1>Your parts, <em>priced clearly.</em></h1>
              <p className="page-subtitle">Manage your catalog and give every part a QR code customers can scan.</p>
            </div>
            <button className="button button--primary" onClick={() => setModal({ kind: 'form', product: null })}>
              <PlusIcon /> Add a part
            </button>
          </div>

          <div className="prototype-notice" role="note">
            <span className="notice-dot" />
            <p><strong>Prototype note:</strong> parts are saved in this browser only. To let customers scan from their own phones, we’ll connect a shared online database before publishing.</p>
            <button className="notice-close" aria-label="Dismiss prototype note" onClick={(event) => event.currentTarget.parentElement.remove()}>×</button>
          </div>

          <section className="stats-row" aria-label="Catalog summary">
            <div className="stat-card"><span className="stat-label">PARTS LISTED</span><div className="stat-main"><strong>{products.length.toString().padStart(2, '0')}</strong><span className="stat-caption">in your catalog</span></div></div>
            <div className="stat-card"><span className="stat-label">BRANDS</span><div className="stat-main"><strong>{brandCount.toString().padStart(2, '0')}</strong><span className="stat-caption">represented</span></div></div>
            <div className="stat-card stat-card--value"><span className="stat-label">SUM OF LISTED PRICES</span><div className="stat-main"><strong>{formatPrice(totalInventoryValue)}</strong><span className="stat-caption">not stock value</span></div></div>
          </section>

          <section className="catalog-section">
            <div className="section-head">
              <div><h2>All parts <span className="section-count">{products.length}</span></h2><p>Search by part name, brand, or model number.</p></div>
              <label className="search-box"><SearchIcon /><span className="sr-only">Search parts</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your catalog..." /></label>
            </div>

            <div className="catalog-table-wrap">
              <table className="catalog-table">
                <thead><tr><th>PART</th><th>BRAND / MODEL</th><th>CATEGORY</th><th>PRICE</th><th className="th-action">ACTIONS</th></tr></thead>
                <tbody>
                  {filteredProducts.map((item) => (
                    <tr key={item.id}>
                      <td><div className="part-cell"><div className={`part-symbol part-symbol--${(item.category || 'other').toLowerCase().replace(/[^a-z]/g, '')}`} aria-hidden="true"><span /></div><div><strong>{item.name}</strong><span className="part-subline">Replacement part</span></div></div></td>
                      <td><div className="brand-model"><strong>{item.brand}</strong><span>{item.model}</span></div></td>
                      <td><span className="category-tag">{item.category || 'Other'}</span></td>
                      <td><span className="price-cell">{formatPrice(item.price)}</span></td>
                      <td><div className="row-actions"><button className="text-action" onClick={() => setModal({ kind: 'qr', product: item })}><span className="qr-mini" aria-hidden="true">▦</span> QR code</button><button className="icon-action" aria-label={`Edit ${item.name}`} title="Edit part" onClick={() => setModal({ kind: 'form', product: item })}><svg viewBox="0 0 20 20" className="icon"><path d="m12.7 4.3 3 3M4 16l3.4-.7L16 6.7 13.3 4 4.7 12.6 4 16Z"/></svg></button><button className="icon-action icon-action--danger" aria-label={`Delete ${item.name}`} title="Delete part" onClick={() => deleteProduct(item.id)}><svg viewBox="0 0 20 20" className="icon"><path d="M4 6h12M8 6V4h4v2m2 0-.7 10H6.7L6 6m2.5 3v4m3-4v4"/></svg></button></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredProducts.length === 0 && (
                <div className="empty-state">
                  <div className="empty-art" aria-hidden="true"><div className="empty-grid"><i/><i/><i/><i/><i/><i/><i/><i/><i/></div><span className="empty-spark">+</span></div>
                  <h3>{products.length ? 'No parts found' : 'Your catalog starts here'}</h3>
                  <p>{products.length ? 'Try a different name, brand, or model number.' : 'Add a replacement part to set its price and create a QR code for customers.'}</p>
                  {products.length === 0 && <button className="button button--secondary" onClick={() => setModal({ kind: 'form', product: null })}><PlusIcon /> Add your first part</button>}
                </div>
              )}
            </div>
            <div className="table-footer"><span>Showing {filteredProducts.length} of {products.length} parts</span><span><span className="live-dot" /> Saved on this device</span></div>
          </section>
          <footer className="page-footer"><span>PARTWISE <span className="footer-dot">·</span> PRICE TRANSPARENCY FOR REPAIRS</span><span>Built for the counter and the customer.</span></footer>
        </div>
      </main>

      {modal?.kind === 'form' && <ProductForm product={modal.product} onClose={() => setModal(null)} onSave={saveProduct} />}
      {modal?.kind === 'qr' && <QrDialog product={modal.product} copied={copied} onClose={() => { setModal(null); setCopied(false); }} onCopy={() => copyLink(modal.product)} />}
      {toast && <div className="toast" role="status"><span className="toast-check">✓</span>{toast}</div>}
    </div>
  );
}

function ProductForm({ product, onClose, onSave }) {
  const [fields, setFields] = useState({
    id: product?.id || '', name: product?.name || '', brand: product?.brand || '', model: product?.model || '',
    category: product?.category || 'Screen', price: product?.price ?? '',
    description: product?.description || ''
  });
  const [errors, setErrors] = useState({});

  function change(field, value) {
    setFields((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '' }));
  }

  function submit(event) {
    event.preventDefault();
    const nextErrors = onSave(fields);
    setErrors(nextErrors);
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="form-modal" role="dialog" aria-modal="true" aria-labelledby="form-title">
      <div className="modal-head"><div><span className="modal-kicker">CATALOG ENTRY</span><h2 id="form-title">{product ? 'Edit part' : 'Add a part'}</h2><p>Enter the details customers should see.</p></div><button className="close-button" onClick={onClose} aria-label="Close dialog">×</button></div>
      <form onSubmit={submit} noValidate>
        <label className="field field--wide"><span>Part name <b>*</b></span><input autoFocus value={fields.name} onChange={(event) => change('name', event.target.value)} placeholder="e.g. iPhone 12 LCD display" />{errors.name && <small className="field-error">{errors.name}</small>}</label>
        <div className="field-grid">
          <label className="field"><span>Brand <b>*</b></span><input value={fields.brand} onChange={(event) => change('brand', event.target.value)} placeholder="e.g. Apple" />{errors.brand && <small className="field-error">{errors.brand}</small>}</label>
          <label className="field"><span>Model number <b>*</b></span><input value={fields.model} onChange={(event) => change('model', event.target.value)} placeholder="e.g. A2403" />{errors.model && <small className="field-error">{errors.model}</small>}</label>
          <label className="field"><span>Part type</span><select value={fields.category} onChange={(event) => change('category', event.target.value)}><option>Screen</option><option>Battery</option><option>Charging port</option><option>Camera</option><option>Other</option></select></label>
          <label className="field"><span>Price <b>*</b></span><div className="price-input"><span>RM</span><input type="number" inputMode="decimal" min="0" step="0.01" value={fields.price} onChange={(event) => change('price', event.target.value)} placeholder="0.00" /></div>{errors.price && <small className="field-error">{errors.price}</small>}</label>
        </div>
        <label className="field field--wide"><span>Customer note <small>(optional)</small></span><textarea rows="2" value={fields.description} onChange={(event) => change('description', event.target.value)} placeholder="Compatibility notes or other useful details" /></label>
        <div className="form-note"><span className="form-note-icon">↗</span><span>A unique customer page and QR code will be created when you save.</span></div>
        <div className="form-actions"><button className="button button--plain" type="button" onClick={onClose}>Cancel</button><button className="button button--primary" type="submit">{product ? 'Save changes' : 'Add part'} <ArrowIcon /></button></div>
      </form>
    </section>
  </div>;
}

function QrDialog({ product, copied, onClose, onCopy }) {
  const url = productUrl(window.location.origin, product.id);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="qr-modal" role="dialog" aria-modal="true" aria-labelledby="qr-title">
      <div className="modal-head"><div><span className="modal-kicker">SCAN TO VIEW</span><h2 id="qr-title">Part QR code</h2><p>Customers can scan this to check the listed price.</p></div><button className="close-button" onClick={onClose} aria-label="Close dialog">×</button></div>
      <div className="qr-preview" id="print-label"><div className="qr-paper-brand"><Mark small /><span>partwise<span className="brand-period">.</span></span></div><div className="qr-code-box"><QRCodeSVG value={url} size={196} level="H" includeMargin /></div><strong className="qr-part-name">{product.name}</strong><span className="qr-part-meta">{product.brand} <span>·</span> {product.model}</span><span className="qr-part-price">{formatPrice(product.price)}</span><span className="qr-scan-hint">SCAN FOR PART DETAILS</span></div>
      <div className="qr-link-block"><span>Customer page link</span><code>{url}</code></div>
      <div className="qr-actions"><button className="button button--plain" onClick={() => window.print()}><svg viewBox="0 0 20 20" className="icon"><path d="M5 7V3h10v4M5 14H3V8h14v6h-2M5 11h10v6H5z"/></svg> Print label</button><button className="button button--primary" onClick={onCopy}>{copied ? 'Copied!' : 'Copy link'} <ArrowIcon /></button></div>
      <a className="preview-link" href={`#${url.split('#')[1]}`} onClick={onClose}>Preview customer page <ArrowIcon /></a>
    </section>
  </div>;
}

function CustomerPage({ product, onBack }) {
  if (!product) return <main className="customer-page"><div className="customer-top"><a className="brand-lockup" href="#/" onClick={onBack}><Mark /><span className="brand-name">partwise<span className="brand-period">.</span></span></a></div><div className="customer-not-found"><div className="not-found-symbol">?</div><span className="modal-kicker">PART NOT FOUND</span><h1>This part isn’t available.</h1><p>The QR link may be out of date, or this part has been removed from the catalog.</p><button className="button button--secondary" onClick={onBack}>Back to catalog</button></div></main>;
  return <main className="customer-page">
    <header className="customer-top"><a className="brand-lockup" href="#/" onClick={onBack}><Mark /><span className="brand-name">partwise<span className="brand-period">.</span></span></a><span className="customer-view-tag"><span className="live-dot" /> CUSTOMER PRICE VIEW</span></header>
    <div className="customer-wrap">
      <div className="customer-breadcrumb"><span>PARTS CATALOG</span><span>/</span><span>{product.category || 'REPLACEMENT PART'}</span></div>
      <section className="customer-card">
        <div className="customer-visual"><div className="customer-part-art"><div className="art-grid"><i/><i/><i/><i/><i/><i/><i/><i/><i/></div><span className="art-ring" /></div><span className="customer-category">{product.category || 'Replacement part'}</span></div>
        <div className="customer-details"><span className="modal-kicker">REPLACEMENT PART</span><h1>{product.name}</h1><p className="customer-brand">{product.brand} <span>·</span> Model {product.model}</p>
          <div className="customer-price-block"><span>LISTED PART PRICE</span><strong>{formatPrice(product.price)}</strong><small>Price shown is for the part only. Installation, if required, may be additional.</small></div>
          <div className="customer-specs"><div><span>BRAND</span><strong>{product.brand}</strong></div><div><span>MODEL NUMBER</span><strong>{product.model}</strong></div></div>
          {product.description && <div className="customer-note"><span>PART NOTES</span><p>{product.description}</p></div>}
          <div className="customer-disclaimer"><span className="disclaimer-dot">i</span><p>Availability and final price should be confirmed with the shop before purchase.</p></div>
          <button className="customer-back-link" onClick={onBack}>← Back to parts catalog</button>
        </div>
      </section>
      <footer className="customer-footer"><Mark small /><span>PARTWISE <span className="footer-dot">·</span> PRICE TRANSPARENCY FOR REPAIRS</span><span>Scanned product details</span></footer>
    </div>
  </main>;
}

export default App;
