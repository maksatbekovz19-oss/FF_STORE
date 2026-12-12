const locale = document.documentElement.lang;
const localeText = {
  ru: {cartAdded:'Товар добавлен в корзину',cartEmpty:'Корзина пуста.',start:'Начать покупки',remove:'Удалить',removeConfirm:'Удалить товар из корзины?',total:'Итого:',sending:'Отправка...',orderCreated:'Заказ оформлен',orderSuccess:'Заказ успешно оформлен',orderNumber:'Номер заказа',status:'Статус',checkStatus:'Проверить статус',checkout:'Оформить заказ'},
  kg: {cartAdded:'Товар корзинага кошулду',cartEmpty:'Корзина бош.',start:'Сатып алууну баштоо',remove:'Өчүрүү',removeConfirm:'Товарды корзинадан өчүрөсүзбү?',total:'Жалпы:',sending:'Жөнөтүлүүдө...',orderCreated:'Заказ түзүлдү',orderSuccess:'Заказ ийгиликтүү түзүлдү',orderNumber:'Заказ номери',status:'Статус',checkStatus:'Статусту текшерүү',checkout:'Заказ жасоо'},
  en: {cartAdded:'Added to cart',cartEmpty:'Your cart is empty.',start:'Start shopping',remove:'Remove',removeConfirm:'Remove this item from your cart?',total:'Total:',sending:'Sending...',orderCreated:'Order created',orderSuccess:'Your order was placed successfully',orderNumber:'Order number',status:'Status',checkStatus:'Check status',checkout:'Place order'}
};
const text = localeText[locale] || localeText.ru;
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

const diamondCards = [...document.querySelectorAll('.diamond-card')];
let diamondSelected = null;

function selectDiamondCard(card) {
  if (!card || card.disabled) return;
  diamondCards.forEach((item) => {
    const selected = item === card;
    item.classList.toggle('selected', selected);
    item.setAttribute('aria-pressed', String(selected));
  });
  diamondSelected = {
    id: card.dataset.productId,
    name: card.dataset.name,
    amount: Number(card.dataset.diamondAmount),
    price: Number(card.dataset.price),
    stock: Number(card.dataset.stock)
  };
  const name = document.querySelector('[data-selected-name]');
  const amount = document.querySelector('[data-selected-amount]');
  const price = document.querySelector('[data-selected-price]');
  const quantity = document.getElementById('diamondQuantity');
  const purchase = document.querySelector('[data-diamond-purchase]');
  const maxQuantity = Math.min(10, diamondSelected.stock);
  if (name) name.textContent = diamondSelected.name;
  if (amount) amount.textContent = `${diamondSelected.amount.toLocaleString(locale === 'en' ? 'en-US' : 'ru-RU')} ${DiamondCatalog.diamondUnit(diamondSelected.amount, locale)}`;
  if (price) price.textContent = DiamondCatalog.formatSom(DiamondCatalog.totalCents(diamondSelected.price, 1), locale);
  if (quantity) {
    quantity.max = String(maxQuantity);
    quantity.disabled = maxQuantity < 1;
    quantity.value = '1';
  }
  document.querySelectorAll('[data-qty-minus], [data-qty-plus]').forEach((button) => { button.disabled = maxQuantity < 1; });
  if (purchase) purchase.disabled = maxQuantity < 1;
  updateDiamondTotal();
}

function updateDiamondTotal() {
  const quantity = document.getElementById('diamondQuantity');
  const total = document.querySelector('[data-total]');
  if (!diamondSelected || !quantity || !total) return;
  const safeQuantity = DiamondCatalog.clampQuantity(quantity.value, diamondSelected.stock);
  if (!safeQuantity) return;
  quantity.value = safeQuantity;
  total.textContent = DiamondCatalog.formatSom(DiamondCatalog.totalCents(diamondSelected.price, safeQuantity), locale);
}

diamondCards.forEach((card) => card.addEventListener('click', () => selectDiamondCard(card)));
selectDiamondCard(diamondCards.find((card) => !card.disabled));

const quantityMinus = document.querySelector('[data-qty-minus]');
const quantityPlus = document.querySelector('[data-qty-plus]');
if (quantityMinus) quantityMinus.addEventListener('click', () => {
  const quantity = document.getElementById('diamondQuantity');
  quantity.value = DiamondCatalog.clampQuantity(Number(quantity.value) - 1, diamondSelected?.stock);
  updateDiamondTotal();
});
if (quantityPlus) quantityPlus.addEventListener('click', () => {
  const quantity = document.getElementById('diamondQuantity');
  quantity.value = DiamondCatalog.clampQuantity(Number(quantity.value) + 1, diamondSelected?.stock);
  updateDiamondTotal();
});
const diamondQuantity = document.getElementById('diamondQuantity');
if (diamondQuantity) diamondQuantity.addEventListener('input', updateDiamondTotal);

const diamondPurchase = document.querySelector('[data-diamond-purchase]');
if (diamondPurchase) diamondPurchase.addEventListener('click', async () => {
  const playerId = document.getElementById('playerId');
  const playerError = document.querySelector('[data-player-error]');
  const quantity = document.getElementById('diamondQuantity');
  if (!/^\d{5,12}$/.test(playerId?.value.trim() || '')) {
    if (playerError) playerError.textContent = locale === 'en' ? 'Enter a valid Player ID.' : locale === 'kg' ? 'Оюнчунун туура ID-н киргизиңиз.' : 'Введите корректный ID игрока.';
    playerId?.focus();
    return;
  }
  if (!diamondSelected) return;
  if (playerError) playerError.textContent = '';
  diamondPurchase.disabled = true;
  try {
    const playerIdValue = playerId.value.trim();
    await api('/api/cart/add', { method: 'POST', body: JSON.stringify({ productId: diamondSelected.id, quantity: Number(quantity.value), playerId: playerIdValue }) });
    window.location.href = '/checkout';
  } catch (error) { toast(error.message, 'error'); diamondPurchase.disabled = false; }
});

document.querySelectorAll('.product-delete-form').forEach((form) => {
  form.addEventListener('submit', (event) => {
    if (!window.confirm(locale === 'kg' ? 'Бул товарды өчүрөсүзбү? Заказ тарыхы сакталат.' : locale === 'en' ? 'Delete this product? Order history will remain.' : 'Удалить товар? История заказов сохранится.')) event.preventDefault();
  });
});

const languageSelect = document.getElementById('languageSelect');
if (languageSelect) languageSelect.addEventListener('change', (event) => {
  window.location.href = '/locale/' + event.target.value;
});

function toast(message, type='success') {
  const region = document.getElementById('toastRegion');
  if (!region) return;
  const item = document.createElement('div');
  item.className = `toast ${type}`;
  item.textContent = message;
  region.appendChild(item);
  setTimeout(() => item.remove(), 3800);
}

async function api(path, options={}) {
  if (!window.CSRF_TOKEN) {
    const csrfResponse = await fetch('/csrf-token', { credentials: 'same-origin' });
    const csrfData = await csrfResponse.json();
    window.CSRF_TOKEN = csrfData.csrfToken;
  }
  const response = await fetch(path, {
    ...options,
    headers: {'Content-Type':'application/json','X-CSRF-Token':window.CSRF_TOKEN,...(options.headers || {})}
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Произошла ошибка');
  return data;
}

const sortSelect = document.getElementById('sort');
if (sortSelect) sortSelect.addEventListener('change', () => {
  sortSelect.form.submit();
});

const accountSearch = document.querySelector('[name="accountSearch"]');
const accountRegion = document.getElementById('accountRegion');
function filterAccountCards() {
  const searchText = accountSearch?.value.toLowerCase() || '';
  document.querySelectorAll('.product-card').forEach((card) => {
    const text = card.textContent.toLowerCase();
    card.hidden = !text.includes(searchText);
  });
}
if (accountSearch) accountSearch.addEventListener('input', filterAccountCards);
if (accountRegion) accountRegion.addEventListener('change', () => {
  filterAccountCards();
});

const menu = document.querySelector('.menu-toggle');
const nav = document.querySelector('.primary-nav');
if (menu && nav) {
  const closeMenu = () => {
    nav.classList.remove('open');
    menu.setAttribute('aria-expanded', 'false');
  };
  menu.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menu.setAttribute('aria-expanded', String(open));
  });
  nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', closeMenu));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });
  document.addEventListener('click', (event) => {
    if (!nav.contains(event.target) && !menu.contains(event.target)) closeMenu();
  });
}

document.querySelectorAll('.add-cart').forEach((button) => button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const data = await api('/api/cart/add',{method:'POST',body:JSON.stringify({productId:button.dataset.productId,quantity:1})});
    document.querySelectorAll('#cartCount').forEach((node) => node.textContent = data.cartCount);
    toast(text.cartAdded);
  } catch (error) { toast(error.message, 'error'); }
  finally { button.disabled=false; }
}));

const detailAdd = document.querySelector('[data-detail-add]');
if (detailAdd) detailAdd.addEventListener('click', async () => {
  const quantity = document.querySelector('[name="quantity"]')?.value || 1;
  const playerIdField = document.getElementById('detailPlayerId');
  const playerError = document.querySelector('[data-detail-player-error]');
  const playerId = playerIdField?.value.trim();
  if (playerIdField && !/^\d{5,12}$/.test(playerId || '')) {
    if (playerError) playerError.textContent = locale === 'en' ? 'Enter a valid Player ID.' : locale === 'kg' ? 'Оюнчунун туура ID-син киргизиңиз.' : 'Введите корректный Player ID.';
    playerIdField.focus();
    return;
  }
  if (playerError) playerError.textContent = '';
  detailAdd.disabled = true;
  try {
    const payload = { productId: detailAdd.dataset.detailAdd, quantity: Number(quantity) };
    if (playerIdField) payload.playerId = playerId;
    const data = await api('/api/cart/add',{method:'POST',body:JSON.stringify(payload)});
    document.querySelectorAll('#cartCount').forEach((node) => node.textContent = data.cartCount);
    toast(text.cartAdded);
  } catch (error) { toast(error.message, 'error'); }
  finally { detailAdd.disabled = false; }
});

async function loadCart() {
  const root = document.querySelector('[data-cart-root]');
  if (!root) return;
  try {
    const data = await api('/api/cart');
    if (!data.items.length) {
      root.innerHTML=`<div class="empty-state cart-empty" role="status"><span class="empty-symbol" aria-hidden="true">◇</span><strong>${text.cartEmpty}</strong><p>${locale==='en'?'Explore the catalog and add a package to get started.':locale==='kg'?'Каталогдон товар тандап, корзинага кошуңуз.':'Выберите товар в каталоге и добавьте его в корзину.'}</p><a class="button button-primary" href="/category/free-fire-diamonds">${text.start}</a></div>`;
      return;
    }
    root.innerHTML=`<table class="cart-table"><thead><tr><th>${locale==='en'?'Product':locale==='kg'?'Товар':'Товар'}</th><th>${locale==='en'?'Price':locale==='kg'?'Баасы':'Цена'}</th><th>${locale==='en'?'Quantity':locale==='kg'?'Саны':'Количество'}</th><th>${locale==='en'?'Total':locale==='kg'?'Жыйынтык':'Итого'}</th><th></th></tr></thead><tbody>${data.items.map((item)=>`<tr><td data-label="${locale==='en'?'Product':locale==='kg'?'Товар':'Товар'}"><a href="/product/${encodeURIComponent(item.slug)}">${escapeHTML(item.name)}</a></td><td data-label="${locale==='en'?'Price':locale==='kg'?'Баасы':'Цена'}">${Number(item.price).toLocaleString(locale==='en'?'en-US':'ru-RU')} сом</td><td data-label="${locale==='en'?'Quantity':locale==='kg'?'Саны':'Количество'}"><input class="cart-quantity" aria-label="${locale==='en'?'Quantity':locale==='kg'?'Саны':'Количество'}" type="number" min="1" max="99" value="${Number(item.quantity)}" data-quantity="${escapeHTML(item.productId)}"></td><td data-label="${locale==='en'?'Total':locale==='kg'?'Жыйынтык':'Итого'}">${(Number(item.price)*Number(item.quantity)).toLocaleString(locale==='en'?'en-US':'ru-RU')} сом</td><td><button type="button" data-remove="${escapeHTML(item.productId)}">${text.remove}</button></td></tr>`).join('')}</tbody></table><div class="cart-summary"><strong>${text.total} ${Number(data.total).toLocaleString(locale==='en'?'en-US':'ru-RU')} сом</strong><br><br><a class="button button-primary" href="/checkout">${text.checkout}</a></div>`;
    root.querySelectorAll('[data-quantity]').forEach((input)=>input.addEventListener('change',async()=>{
      const quantity=Math.max(1,Math.min(99,Number(input.value)||1)); input.value=quantity;
      try{await api('/api/cart/update',{method:'POST',body:JSON.stringify({productId:input.dataset.quantity,quantity})});loadCart();}
      catch(error){toast(error.message,'error');loadCart();}
    }));
    root.querySelectorAll('[data-remove]').forEach((button)=>button.addEventListener('click',async()=>{
      if (!confirm(text.removeConfirm)) return;
      button.disabled=true;
      try{
        const removed=await api('/api/cart/remove',{method:'POST',body:JSON.stringify({productId:button.dataset.remove})});
        document.querySelectorAll('#cartCount').forEach((node)=>node.textContent=removed.cartCount);
        await loadCart();
      } catch(error){toast(error.message,'error');button.disabled=false;}
    }));
  } catch (error) {
    root.innerHTML=`<div class="empty-state cart-error" role="alert"><strong>${locale==='en'?'We could not load your cart':locale==='kg'?'Корзинаны жүктөө мүмкүн болгон жок':'Не удалось загрузить корзину'}</strong><p>${escapeHTML(error.message)}</p><button class="button" type="button" data-retry-cart>${locale==='en'?'Try again':locale==='kg'?'Кайра аракет кылуу':'Повторить'}</button></div>`;
    root.querySelector('[data-retry-cart]')?.addEventListener('click',loadCart);
  }
}
loadCart();

async function loadCheckoutSummary() {
  const itemsRoot = document.querySelector('[data-checkout-items]');
  const totalRoot = document.querySelector('[data-checkout-total]');
  const form = document.querySelector('[data-checkout-form]');
  const submit = form?.querySelector('[type="submit"]');
  if (!itemsRoot || !totalRoot || !submit) return;
  itemsRoot.textContent = locale==='en'?'Loading your cart…':locale==='kg'?'Корзина жүктөлүүдө…':'Загружаем корзину…';
  submit.disabled = true;
  try {
    const data = await api('/api/cart');
    if (!Array.isArray(data.items) || data.items.length === 0) {
      itemsRoot.innerHTML = `<p class="checkout-empty">${locale==='en'?'Your cart is empty.':locale==='kg'?'Корзина бош.':'Корзина пуста.'}</p><a class="text-link" href="/category/free-fire-diamonds">${locale==='en'?'Browse packages →':locale==='kg'?'Топтомдорду көрүү →':'Выбрать набор →'}</a>`;
      totalRoot.textContent = '0 сом';
      return;
    }
    itemsRoot.innerHTML = data.items.map((item) => `<div class="checkout-line"><span>${escapeHTML(item.name)} × ${Number(item.quantity)}</span><span>${(Number(item.price)*Number(item.quantity)).toLocaleString(locale==='en'?'en-US':'ru-RU')} сом</span></div>`).join('');
    totalRoot.textContent = `${Number(data.total).toLocaleString(locale==='en'?'en-US':'ru-RU')} сом`;
    submit.disabled = false;
  } catch (error) {
    itemsRoot.innerHTML = `<p class="checkout-load-error" role="alert">${escapeHTML(error.message)}</p><button class="button checkout-retry" type="button" data-retry-checkout>${locale==='en'?'Try again':locale==='kg'?'Кайра аракет кылуу':'Повторить'}</button>`;
    itemsRoot.querySelector('[data-retry-checkout]')?.addEventListener('click', loadCheckoutSummary);
    totalRoot.textContent = '—';
  }
}
loadCheckoutSummary();

const checkoutForm=document.querySelector('[data-checkout-form]');
if(checkoutForm) checkoutForm.addEventListener('submit',async(event)=>{
  event.preventDefault();
  const submit=checkoutForm.querySelector('[type="submit"]');
  if (!submit || submit.disabled) return;
  submit.disabled=true; submit.textContent=text.sending; checkoutForm.setAttribute('aria-busy','true');
  const form=new FormData(checkoutForm);
  try{
    const result=await api('/api/checkout',{method:'POST',body:JSON.stringify({name:form.get('name'),email:form.get('email'),phone:form.get('phone'),playerId:form.get('playerId'),idempotencyKey:form.get('idempotencyKey')})});
    window.location.href=`/order/confirmation/${encodeURIComponent(result.orderNumber)}`;
  }catch(error){toast(error.message,'error')}
  finally{submit.disabled=false;submit.innerHTML=`${escapeHTML(text.checkout)}<span aria-hidden="true">↗</span>`;checkoutForm.removeAttribute('aria-busy')}
});

const trackForm=document.querySelector('[data-track-form]');
if(trackForm) trackForm.addEventListener('submit',async(event)=>{
  event.preventDefault();
  const number=new FormData(trackForm).get('number')?.trim();
  const result=document.querySelector('[data-track-result]');
  if (!number || !result) return;
  const submit=trackForm.querySelector('[type="submit"]');
  if(submit){submit.disabled=true;submit.textContent=text.sending;}
  result.textContent=locale==='en'?'Checking order…':locale==='kg'?'Заказ текшерилүүдө…':'Проверяем заказ…';
  try{
    const order=await api(`/api/orders/${encodeURIComponent(number)}`);
    const heading=document.createElement('h2'); heading.textContent=`${locale==='en'?'Order':locale==='kg'?'Заказ':'Заказ'} ${order.order_number}`;
    const status=document.createElement('p'); status.textContent=`${text.status}: ${order.status}`;
    const total=document.createElement('p'); total.textContent=`${text.total} ${Number(order.total).toLocaleString(locale==='en'?'en-US':'ru-RU')} сом`;
    result.replaceChildren(heading,status,total);
  } catch(error){result.textContent=error.message;}
  finally{if(submit){submit.disabled=false;submit.innerHTML=`${escapeHTML(text.checkStatus)}<span aria-hidden="true">↗</span>`}}
});


// Reveal storefront sections as they enter the viewport. Keep content visible if motion is reduced.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!reduceMotion && 'IntersectionObserver' in window) {
  const revealItems = document.querySelectorAll('.marketplace-card, .product-card, .benefits > div, .trust, #faq details');
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -24px 0px' });
  revealItems.forEach((item, index) => {
    item.classList.add('reveal');
    item.style.transitionDelay = `${Math.min(index % 4, 3) * 70}ms`;
    revealObserver.observe(item);
  });
}
