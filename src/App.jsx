import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { buildProductPayload, formatPrice, productUrl, removeProduct, validateProduct } from './catalog.js';
import { hasSupabaseConfig, supabase } from './supabase.js';

const IMAGE_BUCKET = 'product-images';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function getProductRoute() {
  const match = window.location.hash.match(/^#\/p\/(.+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function publicProductBase() {
  return new URL(import.meta.env.BASE_URL || '/', window.location.origin).toString();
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
  const [products, setProducts] = useState([]);
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [adminAllowed, setAdminAllowed] = useState(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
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
    if (!supabase) {
      setAuthLoading(false);
      return undefined;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      setSession(data?.session || null);
      if (error) setCatalogError(error.message);
      setAuthLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthLoading(false);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user) {
      setProducts([]);
      setAdminAllowed(false);
      setCatalogLoading(false);
      return undefined;
    }
    let active = true;
    setAdminAllowed(null);
    setCatalogLoading(true);
    async function loadCatalog() {
      const { data: admin, error: adminError } = await supabase
        .from('catalog_admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
      if (!active) return;
      if (adminError || !admin) {
        setAdminAllowed(false);
        setCatalogError('This account is not approved to manage the catalog.');
        setProducts([]);
        setCatalogLoading(false);
        return;
      }
      setAdminAllowed(true);
      const { data, error } = await supabase.from('products').select('*').order('created_at', { ascending: false });
      if (!active) return;
      if (error) setCatalogError('Could not load the shared catalog.');
      else {
        setProducts(data || []);
        setCatalogError('');
      }
      setCatalogLoading(false);
    }
    loadCatalog();
    return () => { active = false; };
  }, [session?.user?.id]);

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

  const brandCount = new Set(products.map((item) => item.brand.trim().toLowerCase()).filter(Boolean)).size;
  const totalInventoryValue = products.reduce((sum, item) => sum + Number(item.price || 0), 0);

  async function saveProduct(formProduct, { imageFile, removeImage } = {}) {
    const errors = validateProduct(formProduct);
    if (Object.keys(errors).length) return errors;
    const payload = buildProductPayload(formProduct, session.user.id);
    const previousImagePath = formProduct.image_path || null;
    let uploadedImagePath = null;

    if (removeImage) {
      payload.image_url = null;
      payload.image_path = null;
    }
    if (imageFile) {
      const extension = imageFile.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      uploadedImagePath = `${session.user.id}/${globalThis.crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from(IMAGE_BUCKET).upload(uploadedImagePath, imageFile, {
        cacheControl: '3600',
        contentType: imageFile.type,
        upsert: false
      });
      if (uploadError) return { image: 'Image upload failed. Check that the product-images bucket and upload policies are set up.' };
      const { data: { publicUrl } } = supabase.storage.from(IMAGE_BUCKET).getPublicUrl(uploadedImagePath);
      payload.image_path = uploadedImagePath;
      payload.image_url = publicUrl;
    }

    const request = formProduct.id
      ? supabase.from('products').update(payload).eq('id', formProduct.id).select().single()
      : supabase.from('products').insert(payload).select().single();
    const { data, error } = await request;
    if (error) {
      if (uploadedImagePath) await supabase.storage.from(IMAGE_BUCKET).remove([uploadedImagePath]);
      return { form: 'Could not save this part. Check your connection and admin access, then try again.' };
    }
    setProducts((current) => formProduct.id
      ? current.map((item) => item.id === data.id ? data : item)
      : [data, ...current]);
    if (previousImagePath && previousImagePath !== payload.image_path) {
      await supabase.storage.from(IMAGE_BUCKET).remove([previousImagePath]);
    }
    setModal(null);
    setToast(formProduct.id ? 'Part details updated.' : 'Part added to your catalog.');
    return {};
  }

  async function deleteProduct(product) {
    if (!window.confirm('Remove this part from your catalog?')) return;
    const { error } = await supabase.from('products').delete().eq('id', product.id);
    if (error) {
      setToast('Could not remove this part. Check your admin access and try again.');
      return;
    }
    if (product.image_path) await supabase.storage.from(IMAGE_BUCKET).remove([product.image_path]);
    setProducts((current) => removeProduct(current, product.id));
    setModal(null);
    setToast('Part removed.');
  }

  async function copyLink(item) {
    const link = productUrl(publicProductBase(), item.id);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setToast('Product link copied.');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy this product link:', link);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    setToast('Signed out.');
  }

  if (routeId) {
    return <CustomerRoute productId={routeId} onBack={() => { window.location.hash = '/'; }} />;
  }
  if (!hasSupabaseConfig) return <SetupRequired />;
  if (authLoading) return <FullPageMessage title="Connecting securely…" message="Checking your admin session." />;
  if (!session) return <AdminLogin />;
  if (adminAllowed === null) return <FullPageMessage title="Checking admin access…" message="Verifying your account before loading the catalog." />;
  if (!adminAllowed) return <AdminAccessDenied onSignOut={signOut} />;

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
        <div className="sidebar-footer"><span className="status-dot" /> Shared online catalog</div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Admin view</span><span className="crumb-slash">/</span><strong>Parts catalog</strong></div>
          <div className="topbar-right"><span className="currency-pill">MYR <span>RM</span></span><button className="sign-out-button" onClick={signOut}>Sign out</button><div className="avatar">{session.user.email?.[0]?.toUpperCase() || 'A'}</div></div>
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

          {catalogError && <div className="catalog-error" role="alert">Could not load the shared catalog. Check that the database setup has been completed, then refresh.</div>}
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
                      <td><div className="part-cell">{item.image_url ? <img className="part-image-thumb" src={item.image_url} alt="" loading="lazy" /> : <div className={`part-symbol part-symbol--${(item.category || 'other').toLowerCase().replace(/[^a-z]/g, '')}`} aria-hidden="true"><span /></div>}<div><strong>{item.name}</strong><span className="part-subline">Replacement part</span></div></div></td>
                      <td><div className="brand-model"><strong>{item.brand}</strong><span>{item.model}</span></div></td>
                      <td><span className="category-tag">{item.category || 'Other'}</span></td>
                      <td><span className="price-cell">{formatPrice(item.price)}</span></td>
                      <td><div className="row-actions"><button className="text-action" onClick={() => setModal({ kind: 'qr', product: item })}><span className="qr-mini" aria-hidden="true">▦</span> QR code</button><button className="icon-action" aria-label={`Edit ${item.name}`} title="Edit part" onClick={() => setModal({ kind: 'form', product: item })}><svg viewBox="0 0 20 20" className="icon"><path d="m12.7 4.3 3 3M4 16l3.4-.7L16 6.7 13.3 4 4.7 12.6 4 16Z"/></svg></button><button className="icon-action icon-action--danger" aria-label={`Delete ${item.name}`} title="Delete part" onClick={() => deleteProduct(item)}><svg viewBox="0 0 20 20" className="icon"><path d="M4 6h12M8 6V4h4v2m2 0-.7 10H6.7L6 6m2.5 3v4m3-4v4"/></svg></button></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {catalogLoading && <div className="empty-state"><h3>Loading shared catalog…</h3><p>Getting the latest parts and prices.</p></div>}
              {!catalogLoading && !catalogError && filteredProducts.length === 0 && (
                <div className="empty-state">
                  <div className="empty-art" aria-hidden="true"><div className="empty-grid"><i/><i/><i/><i/><i/><i/><i/><i/><i/></div><span className="empty-spark">+</span></div>
                  <h3>{products.length ? 'No parts found' : 'Your catalog starts here'}</h3>
                  <p>{products.length ? 'Try a different name, brand, or model number.' : 'Add a replacement part to set its price and create a QR code for customers.'}</p>
                  {products.length === 0 && <button className="button button--secondary" onClick={() => setModal({ kind: 'form', product: null })}><PlusIcon /> Add your first part</button>}
                </div>
              )}
            </div>
            <div className="table-footer"><span>Showing {filteredProducts.length} of {products.length} parts</span><span><span className="live-dot" /> Synced with cloud</span></div>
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

function FullPageMessage({ title, message }) {
  return <main className="standalone-page"><section className="standalone-card"><a className="brand-lockup standalone-brand" href="#/"><Mark /><span className="brand-name">partwise<span className="brand-period">.</span></span></a><span className="modal-kicker">PARTWISE CATALOG</span><h1>{title}</h1><p>{message}</p></section></main>;
}

function SetupRequired() {
  return <FullPageMessage title="Finish connecting your catalog" message="The Supabase URL and publishable key are missing from this build. Add them to the local environment and redeploy." />;
}

function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) setError('Sign-in failed. Check your email and password.');
    } catch {
      setError('Could not connect to the sign-in service. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="standalone-page"><section className="login-card">
    <a className="brand-lockup standalone-brand" href="#/"><Mark /><span className="brand-name">partwise<span className="brand-period">.</span></span></a>
    <span className="modal-kicker">ADMIN VIEW</span><h1>Sign in to your catalog</h1><p>Only approved shop admins can add or change parts.</p>
    <form className="login-form" onSubmit={submit}>
      <label className="field"><span>Email</span><input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
      <label className="field"><span>Password</span><input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" /></label>
      {error && <div className="catalog-error" role="alert">{error}</div>}
      <button className="button button--primary login-submit" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowIcon /></button>
    </form>
    <div className="login-footnote">Customer QR pages stay public. Catalog changes require your admin account.</div>
  </section></main>;
}

function AdminAccessDenied({ onSignOut }) {
  return <main className="standalone-page"><section className="login-card">
    <a className="brand-lockup standalone-brand" href="#/"><Mark /><span className="brand-name">partwise<span className="brand-period">.</span></span></a>
    <span className="modal-kicker">ADMIN VIEW</span><h1>Admin access required</h1><p>This signed-in account is not on the catalog admin allowlist. Add it in Supabase before managing products.</p>
    <button className="button button--secondary login-submit" onClick={onSignOut}>Sign out</button>
  </section></main>;
}

function CustomerRoute({ productId, onBack }) {
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    if (!supabase) {
      setProduct(null);
      setLoading(false);
      return () => { active = false; };
    }
    supabase.from('products').select('id,name,brand,model,category,price,description,image_url')
      .eq('id', productId).maybeSingle()
      .then(({ data }) => {
        if (!active) return;
        setProduct(data || null);
        setLoading(false);
      });
    return () => { active = false; };
  }, [productId]);
  return <CustomerPage product={product} loading={loading} onBack={onBack} />;
}

function ProductForm({ product, onClose, onSave }) {
  const [fields, setFields] = useState({
    id: product?.id || '', name: product?.name || '', brand: product?.brand || '', model: product?.model || '',
    category: product?.category || 'Screen', price: product?.price ?? '',
    description: product?.description || '', image_url: product?.image_url || '', image_path: product?.image_path || ''
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [imageFile, setImageFile] = useState(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [imagePreview, setImagePreview] = useState(product?.image_url || '');

  useEffect(() => {
    if (!imageFile) {
      setImagePreview(removeImage ? '' : product?.image_url || '');
      return undefined;
    }
    const previewUrl = URL.createObjectURL(imageFile);
    setImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [imageFile, removeImage, product?.image_url]);

  function change(field, value) {
    setFields((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '', form: '' }));
  }

  function selectImage(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const supportedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!supportedTypes.includes(file.type)) {
      setErrors((current) => ({ ...current, image: 'Choose a JPG, PNG, or WebP image.' }));
      event.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setErrors((current) => ({ ...current, image: 'Image must be 5 MB or smaller.' }));
      event.target.value = '';
      return;
    }
    setImageFile(file);
    setRemoveImage(false);
    setErrors((current) => ({ ...current, image: '', form: '' }));
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      setErrors(await onSave(fields, { imageFile, removeImage }));
    } catch {
      setErrors({ form: 'Could not save this part. Please try again.' });
    } finally {
      setSaving(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="form-modal" role="dialog" aria-modal="true" aria-labelledby="form-title">
      <div className="modal-head"><div><span className="modal-kicker">CATALOG ENTRY</span><h2 id="form-title">{product ? 'Edit part' : 'Add a part'}</h2><p>Enter the details customers should see.</p></div><button className="close-button" onClick={onClose} aria-label="Close dialog">×</button></div>
      <form onSubmit={submit} noValidate>
        {errors.form && <div className="catalog-error form-error" role="alert">{errors.form}</div>}
        <label className="field field--wide"><span>Part name <b>*</b></span><input autoFocus value={fields.name} onChange={(event) => change('name', event.target.value)} placeholder="e.g. iPhone 12 LCD display" />{errors.name && <small className="field-error">{errors.name}</small>}</label>
        <div className="field-grid">
          <label className="field"><span>Brand <b>*</b></span><input value={fields.brand} onChange={(event) => change('brand', event.target.value)} placeholder="e.g. Apple" />{errors.brand && <small className="field-error">{errors.brand}</small>}</label>
          <label className="field"><span>Model number <b>*</b></span><input value={fields.model} onChange={(event) => change('model', event.target.value)} placeholder="e.g. A2403" />{errors.model && <small className="field-error">{errors.model}</small>}</label>
          <label className="field"><span>Part type</span><select value={fields.category} onChange={(event) => change('category', event.target.value)}><option>Screen</option><option>Battery</option><option>Charging port</option><option>Camera</option><option>Other</option></select></label>
          <label className="field"><span>Price <b>*</b></span><div className="price-input"><span>RM</span><input type="number" inputMode="decimal" min="0" step="0.01" value={fields.price} onChange={(event) => change('price', event.target.value)} placeholder="0.00" /></div>{errors.price && <small className="field-error">{errors.price}</small>}</label>
        </div>
        <label className="field field--wide"><span>Customer note <small>(optional)</small></span><textarea rows="2" value={fields.description} onChange={(event) => change('description', event.target.value)} placeholder="Compatibility notes or other useful details" /></label>
        <div className="image-upload-row">
          {imagePreview && <img className="image-upload-preview" src={imagePreview} alt="Preview of the product" />}
          <div className="image-upload-controls">
            <label className="field image-file-field"><span>Product image <small>(optional)</small></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={selectImage} /></label>
            <p>JPG, PNG, or WebP · maximum 5 MB</p>
            {errors.image && <small className="field-error">{errors.image}</small>}
            {(imageFile || product?.image_url) && <button className="remove-image-button" type="button" onClick={() => { if (removeImage) setRemoveImage(false); else { setImageFile(null); if (product?.image_url) setRemoveImage(true); } }}>{removeImage ? 'Keep current image' : 'Remove image'}</button>}
          </div>
        </div>
        <div className="form-note"><span className="form-note-icon">↗</span><span>A unique customer page and QR code will be created when you save.</span></div>
        <div className="form-actions"><button className="button button--plain" type="button" onClick={onClose}>Cancel</button><button className="button button--primary" type="submit" disabled={saving}>{saving ? 'Saving…' : product ? 'Save changes' : 'Add part'} <ArrowIcon /></button></div>
      </form>
    </section>
  </div>;
}

function QrDialog({ product, copied, onClose, onCopy }) {
  const url = productUrl(publicProductBase(), product.id);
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

function CustomerPage({ product, loading, onBack }) {
  if (loading) return <main className="customer-page"><div className="customer-top"><a className="brand-lockup" href="#/"><Mark /><span className="brand-name">partwise<span className="brand-period">.</span></span></a></div><div className="customer-not-found"><span className="modal-kicker">CUSTOMER PRICE VIEW</span><h1>Loading part details…</h1><p>Checking the shared parts catalog.</p></div></main>;
  if (!product) return <main className="customer-page"><div className="customer-top"><a className="brand-lockup" href="#/" onClick={onBack}><Mark /><span className="brand-name">partwise<span className="brand-period">.</span></span></a></div><div className="customer-not-found"><div className="not-found-symbol">?</div><span className="modal-kicker">PART NOT FOUND</span><h1>This part isn’t available.</h1><p>The QR link may be out of date, or this part has been removed from the catalog.</p><button className="button button--secondary" onClick={onBack}>Back to catalog</button></div></main>;
  return <main className="customer-page">
    <header className="customer-top"><a className="brand-lockup" href="#/" onClick={onBack}><Mark /><span className="brand-name">partwise<span className="brand-period">.</span></span></a><span className="customer-view-tag"><span className="live-dot" /> CUSTOMER PRICE VIEW</span></header>
    <div className="customer-wrap">
      <div className="customer-breadcrumb"><span>PARTS CATALOG</span><span>/</span><span>{product.category || 'REPLACEMENT PART'}</span></div>
      <section className="customer-card">
        <div className="customer-visual">{product.image_url ? <img className="customer-product-image" src={product.image_url} alt={product.name} /> : <div className="customer-part-art"><div className="art-grid"><i/><i/><i/><i/><i/><i/><i/><i/><i/></div><span className="art-ring" /></div>}<span className="customer-category">{product.category || 'Replacement part'}</span></div>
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
