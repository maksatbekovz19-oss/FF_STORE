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
if (menu && nav) menu.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  menu.setAttribute('aria-expanded', String(open));
});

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
  try {
    const data = await api('/api/cart/add',{method:'POST',body:JSON.stringify({productId:detailAdd.dataset.detailAdd,quantity:Number(quantity)})});
    document.querySelectorAll('#cartCount').forEach((node) => node.textContent = data.cartCount);
    toast(text.cartAdded);
  } catch (error) { toast(error.message, 'error'); }
});

async function loadCart() {
  const root = document.querySelector('[data-cart-root]');
  if (!root) return;
  try {
    const data = await api('/api/cart');
    if (!data.items.length) {
      root.innerHTML=`<div class="empty-state">${text.cartEmpty}<br><br><a class="button button-primary" href="/">${text.start}</a></div>`;
      return;
    }
    root.innerHTML=`<table class="cart-table"><thead><tr><th>${locale==='en'?'Product':locale==='kg'?'Товар':'Товар'}</th><th>${locale==='en'?'Price':locale==='kg'?'Баасы':'Цена'}</th><th>${locale==='en'?'Quantity':locale==='kg'?'Саны':'Количество'}</th><th>${locale==='en'?'Total':locale==='kg'?'Жыйынтык':'Итого'}</th><th></th></tr></thead><tbody>${data.items.map((item)=>`<tr><td><a href="/product/${encodeURIComponent(item.slug)}">${escapeHTML(item.name)}</a></td><td>${Number(item.price).toLocaleString('ru-RU')} сом</td><td><input aria-label="${locale==='en'?'Quantity':locale==='kg'?'Саны':'Количество'}" type="number" min="1" max="99" value="${item.quantity}" data-quantity="${item.productId}" style="width:76px"></td><td>${(item.price*item.quantity).toLocaleString('ru-RU')} сом</td><td><button type="button" data-remove="${item.productId}">${text.remove}</button></td></tr>`).join('')}</tbody></table><div class="cart-summary"><strong>${text.total} ${Number(data.total).toLocaleString('ru-RU')} сом</strong><br><br><a class="button button-primary" href="/checkout">${text.checkout}</a></div>`;
    root.querySelectorAll('[data-quantity]').forEach((input)=>input.addEventListener('change',async()=>{
      const quantity=Math.max(1,Math.min(99,Number(input.value)||1)); input.value=quantity;
      try{await api('/api/cart/update',{method:'POST',body:JSON.stringify({productId:input.dataset.quantity,quantity})});loadCart();}
      catch(error){toast(error.message,'error');loadCart();}
    }));
    document.querySelectorAll('[data-remove]').forEach((button)=>button.addEventListener('click',async()=>{
      if (!confirm(text.removeConfirm)) return;
      const removed=await api('/api/cart/remove',{method:'POST',body:JSON.stringify({productId:button.dataset.remove})});
      document.querySelectorAll('#cartCount').forEach((node)=>node.textContent=removed.cartCount);
      loadCart();
    }));
  } catch (error) { toast(error.message,'error'); }
}
loadCart();

const checkoutForm=document.querySelector('[data-checkout-form]');
if(checkoutForm) checkoutForm.addEventListener('submit',async(event)=>{
  event.preventDefault();
  const submit=checkoutForm.querySelector('[type="submit"]');
  submit.disabled=true; submit.textContent=text.sending;
  const form=new FormData(checkoutForm);
  try{
    const result=await api('/api/checkout',{method:'POST',body:JSON.stringify({name:form.get('name'),email:form.get('email'),phone:form.get('phone'),playerId:form.get('playerId')})});
    window.location.href=`/order/confirmation/${encodeURIComponent(result.orderNumber)}`;
  }catch(error){toast(error.message,'error')}
  finally{submit.disabled=false;submit.textContent=text.checkout }
});

const trackForm=document.querySelector('[data-track-form]');
if(trackForm) trackForm.addEventListener('submit',async(event)=>{
  event.preventDefault();
  const number=new FormData(trackForm).get('number')?.trim();
  const result=document.querySelector('[data-track-result]');
  try{const order=await api(`/api/orders/${encodeURIComponent(number)}`); result.innerHTML=`<h3>${locale==='en'?'Order':locale==='kg'?'Заказ':'Заказ'} ${order.order_number}</h3><p>${text.status}: <strong>${order.status}</strong></p><p>${text.total} ${Number(order.total).toLocaleString('ru-RU')} сом</p>`;}
  catch(error){result.innerHTML=`<p>${error.message}</p>`}
});
