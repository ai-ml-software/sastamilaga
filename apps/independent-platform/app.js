const $ = (selector) => document.querySelector(selector);
const state = { user: null, catalogue: new URLSearchParams(location.search).get('catalogue') === 'global' ? 'global' : 'local', products: [] };
const money = (minor, currency) => new Intl.NumberFormat('en', { style: 'currency', currency }).format(minor / 100);
const notice = (message) => { $('#notice').textContent = message; };
async function api(path, options = {}) {
  const response = await fetch(path, { credentials: 'same-origin', headers: { 'content-type': 'application/json' }, ...options });
  const body = await response.json();
  if (!response.ok) throw Error(body.message || body.error || `HTTP ${response.status}`);
  return body;
}
function panel(id) {
  document.querySelectorAll('.panel').forEach((element) => element.classList.toggle('open', element.id === id));
  if (matchMedia('(max-width:800px)').matches) document.getElementById(id).scrollIntoView({ behavior: 'smooth' });
}
document.querySelectorAll('[data-panel]').forEach((button) => button.addEventListener('click', () => panel(button.dataset.panel)));
function filters() {
  const params = new URLSearchParams(location.search);
  params.set('catalogue', $('#catalogue').value);
  for (const id of ['search', 'category', 'sort']) { const value = $(`#${id}`).value.trim(); if (value) params.set(id, value); else params.delete(id); }
  history.replaceState(null, '', `/?${params}`);
  state.catalogue = $('#catalogue').value;
  loadProducts(); loadCart();
}
$('#applyFilters').addEventListener('click', filters);
$('#catalogue').addEventListener('change', filters);
function card(product) {
  const article = document.createElement('article'); article.className = 'card';
  if (product.image_url?.startsWith('https://')) { const image = document.createElement('img'); image.src = product.image_url; image.alt = product.title; image.loading = 'lazy'; article.append(image); }
  else { const placeholder = document.createElement('div'); placeholder.className = 'placeholder'; placeholder.textContent = 'Product image pending'; article.append(placeholder); }
  const body = document.createElement('div'); body.className = 'cardbody';
  const heading = document.createElement('h2'); heading.textContent = product.title; body.append(heading);
  const meta = document.createElement('p'); meta.textContent = `${product.category} · ${product.brand || 'Brand unspecified'} · ${product.stock_qty} recorded`; body.append(meta);
  const foot = document.createElement('div'); foot.className = 'cardfoot';
  const price = document.createElement('strong'); price.textContent = money(product.price_minor, product.currency); foot.append(price);
  const add = document.createElement('button'); add.textContent = 'Add to cart'; add.disabled = product.stock_qty < 1;
  add.addEventListener('click', async () => { try { await api('/api/cart/items', { method: 'PUT', body: JSON.stringify({ catalogue: state.catalogue, product_id: product.id, qty: 1 }) }); notice(`${product.title} added to ${state.catalogue} cart.`); loadCart(); } catch (error) { notice(error.message); if (!state.user) panel('account'); } });
  foot.append(add); body.append(foot); article.append(body); return article;
}
async function loadProducts() {
  try {
    const query = new URLSearchParams(location.search); query.set('catalogue', state.catalogue);
    const result = await api(`/api/products?${query}`); state.products = result.items;
    const container = $('#catalogueItems'); container.replaceChildren(...result.items.map(card));
    $('#catalogueSummary').textContent = `${result.items.length} published ${state.catalogue} products · ${state.catalogue === 'local' ? 'PKR · unpaid COD requests' : 'USD · prepaid provider required'}`;
    if (!result.items.length) { const empty = document.createElement('p'); empty.textContent = 'No published products match. An admin can import or publish catalogue records.'; container.append(empty); }
  } catch (error) { notice(error.message); }
}
async function loadMe() {
  const { user } = await api('/api/me'); state.user = user;
  $('#identity').textContent = user ? `${user.email} · ${user.role}` : 'Sign in to view your cart and orders.';
  $('#authForm').hidden = !!user; $('#accountActions').hidden = !user; $('#adminButton').hidden = user?.role !== 'admin';
  if (user?.role !== 'admin' && $('#admin').classList.contains('open')) panel('shop');
}
$('#authForm').addEventListener('submit', async (event) => {
  event.preventDefault(); const form = event.currentTarget;
  const mode = event.submitter?.value || 'login';
  const email = form.elements.email.value, password = form.elements.password.value;
  try {
    if (mode === 'register') await api('/api/register', { method: 'POST', body: JSON.stringify({ email, password }) });
    await api('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    form.reset(); await loadMe(); await loadCart(); notice('Signed in.');
  } catch (error) { notice(error.message); }
});
$('#signOut').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); await loadMe(); await loadCart(); $('#orderList').replaceChildren(); notice('Signed out.'); });
$('#showOrders').addEventListener('click', async () => { try { const { items } = await api('/api/orders'); const list = $('#orderList'); list.replaceChildren(); if (!items.length) { list.textContent = 'No orders yet.'; return; } for (const order of items) { const row = document.createElement('div'); row.className = 'cart-item'; const label = document.createElement('span'); label.textContent = `${order.code} · ${order.status} · ${money(order.total_minor, order.currency)}`; const details = document.createElement('button'); details.className = 'secondary'; details.textContent = 'Track'; details.addEventListener('click', async () => { try { const { order: full } = await api(`/api/orders/${encodeURIComponent(order.code)}`); const history = full.events.map((event) => `${event.created_at}: ${event.status}${event.tracking_number ? ` · tracking ${event.tracking_number}` : ''}${event.note ? ` · ${event.note}` : ''}`).join('\n'); $('#orderDetail').textContent = `${full.code}\n${history}`; } catch (error) { notice(error.message); } }); row.append(label, details); list.append(row); } } catch (error) { notice(error.message); } });
async function loadCart() {
  if (!state.user) { $('#cartCount').textContent = '0'; $('#cartItems').textContent = 'Sign in to use your cart.'; $('#checkoutForm').hidden = true; return; }
  try {
    const cart = await api(`/api/cart?catalogue=${state.catalogue}`);
    $('#cartCount').textContent = String(cart.items.reduce((n, item) => n + item.qty, 0));
    const rows = cart.items.map((item) => {
      const row = document.createElement('div'); row.className = 'cart-item';
      const label = document.createElement('span'); label.textContent = `${item.qty} × ${item.title} · ${money(item.price_minor * item.qty, item.currency)}`;
      const remove = document.createElement('button'); remove.textContent = 'Remove'; remove.className = 'secondary';
      remove.addEventListener('click', async () => { await api(`/api/cart/items/${item.id}?catalogue=${state.catalogue}`, { method: 'DELETE' }); loadCart(); });
      row.append(label, remove); return row;
    });
    $('#cartItems').replaceChildren(...rows);
    $('#cartTotal').textContent = `Subtotal: ${money(cart.subtotal_minor, cart.currency)}. ${state.catalogue === 'local' ? 'Shipping: Rs 250, or free above Rs 5,000, confirmed at request.' : 'Shipping and payable total require a verified provider quote.'}`;
    $('#checkoutForm').hidden = state.catalogue !== 'local' || !cart.items.length;
    if (state.catalogue === 'global') $('#cartTotal').textContent += ' Global checkout is currently unavailable.';
  } catch (error) { notice(error.message); }
}
$('#cartButton').addEventListener('click', () => { $('#cartSection').hidden = false; loadCart(); $('#cartSection').scrollIntoView({ behavior: 'smooth' }); });
$('#closeCart').addEventListener('click', () => { $('#cartSection').hidden = true; });
$('#checkoutForm').addEventListener('submit', async (event) => {
  event.preventDefault(); const form = event.currentTarget;
  const address = { country: 'PK', name: form.elements.name.value, phone: form.elements.phone.value, line1: form.elements.line1.value };
  try { const { order } = await api('/api/checkout/local', { method: 'POST', body: JSON.stringify({ address }) }); notice(`Unpaid COD request ${order.code} received. Staff confirmation is still required.`); form.reset(); await loadCart(); } catch (error) { notice(error.message); }
});
$('#travelForm').addEventListener('submit', (event) => {
  event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
  localStorage.setItem('sm_travel_draft', JSON.stringify(data));
  $('#travelDraft').textContent = `Saved private draft: ${data.destination} on ${data.date}, ${data.style.toLowerCase()} style. Compare live travel options separately; no fare was generated.`;
});
const draft = localStorage.getItem('sm_travel_draft');
if (draft) { try { const data = JSON.parse(draft); for (const [key, value] of Object.entries(data)) if ($('#travelForm').elements[key]) $('#travelForm').elements[key].value = value; $('#travelDraft').textContent = 'Your saved draft is ready to edit.'; } catch { /* Invalid local draft is ignored. */ } }
$('#productForm').addEventListener('submit', async (event) => {
  event.preventDefault(); const form = event.currentTarget, data = Object.fromEntries(new FormData(form));
  data.price_minor = Number(data.price_minor); data.stock_qty = Number(data.stock_qty); data.published = !!data.published;
  data.currency = data.catalogue === 'local' ? 'PKR' : 'USD';
  try { const { product } = await api('/api/admin/products', { method: 'POST', body: JSON.stringify(data) }); $('#adminOutput').textContent = `Saved ${product.sku}`; form.reset(); loadProducts(); } catch (error) { $('#adminOutput').textContent = error.message; }
});
$('#adminOrders').addEventListener('click', async () => { try { const { items } = await api('/api/admin/orders'); $('#adminOutput').textContent = items.map((o) => `${o.code} · ${o.status}`).join('\n') || 'No requests.'; } catch (error) { notice(error.message); } });
$('#orderUpdateForm').addEventListener('submit', async (event) => { event.preventDefault(); const form = event.currentTarget; const data = Object.fromEntries(new FormData(form)); try { const { order } = await api(`/api/admin/orders/${encodeURIComponent(data.code.trim())}`, { method: 'PATCH', body: JSON.stringify(data) }); $('#adminOutput').textContent = `${order.code} · ${order.status}. Customer tracking history updated.`; form.reset(); } catch (error) { $('#adminOutput').textContent = error.message; } });
$('#askForm').addEventListener('submit', async (event) => {
  event.preventDefault(); $('#answer').textContent = '';
  try { const response = await fetch('/api/assistant', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: event.currentTarget.elements.message.value }) });
    if (!response.ok) throw Error(`Assistant HTTP ${response.status}`);
    const reader = response.body.getReader(), decoder = new TextDecoder();
    for (;;) { const { done, value } = await reader.read(); if (done) break; $('#answer').textContent += decoder.decode(value, { stream: true }); }
  } catch (error) { $('#answer').textContent = error.message; }
});
const params = new URLSearchParams(location.search);
for (const id of ['catalogue', 'search', 'category', 'sort']) if (params.get(id) && $(`#${id}`)) $(`#${id}`).value = params.get(id);
await loadMe(); await loadProducts(); await loadCart();
