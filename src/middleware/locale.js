const translations = {
  ru: {
    menu: 'МЕНЮ', search: 'Поиск', cart: 'Корзина', accessories: 'Аксессуары', services: 'Услуги', design: 'Дизайн', montage: 'Монтаж', main: 'Главная', track: 'Отследить заказ', info: 'Информация', security: 'Безопасность', checkout: 'Оформление заказа', checkoutButton: 'Оформить заказ', quantity: 'Количество', addToCart: 'Добавить в корзину', sort: 'Сортировка', newest: 'Сначала новые', priceAsc: 'Сначала дешёвые', priceDesc: 'Сначала дорогие', noProducts: 'В этой категории пока нет товаров.', inCart: 'В корзину', cartEmpty: 'Корзина пуста.', startShopping: 'Начать покупки', remove: 'Удалить', removeConfirm: 'Удалить товар из корзины?', total: 'Итого:', sending: 'Отправка...', orderCreated: 'Заказ оформлен', orderSuccess: 'Заказ успешно оформлен', orderNumber: 'Номер заказа', status: 'Статус', checkStatus: 'Проверить статус', name: 'Имя и фамилия', phone: 'Телефон', trackTitle: 'Отследить заказ', trackButton: 'Проверить', safePurchase: 'Безопасная покупка', fastProcessing: 'Быстрая обработка', support: 'Профессиональная поддержка', popular: 'Популярные товары', categories: 'КАТЕГОРИИ', see: 'Смотреть', footerText: 'Надёжная премиальная игровая платформа.'
  },
  kg: {
    menu: 'МЕНЮ', search: 'Издөө', cart: 'Корзина', accessories: 'Аксессуарлар', services: 'Кызматтар', design: 'Дизайн', montage: 'Монтаж', main: 'Башкы бет', track: 'Заказды текшерүү', info: 'Маалымат', security: 'Коопсуздук', checkout: 'Заказ берүү', checkoutButton: 'Заказ жасоо', quantity: 'Саны', addToCart: 'Корзинага кошуу', sort: 'Сорттоо', newest: 'Жаңылар биринчи', priceAsc: 'Арзандан кымбатка', priceDesc: 'Кымбаттан арзанга', noProducts: 'Бул категорияда азыр товар жок.', inCart: 'Корзинага', cartEmpty: 'Корзина бош.', startShopping: 'Сатып алууну баштоо', remove: 'Өчүрүү', removeConfirm: 'Товарды корзинадан өчүрөсүзбү?', total: 'Жалпы:', sending: 'Жөнөтүлүүдө...', orderCreated: 'Заказ түзүлдү', orderSuccess: 'Заказ ийгиликтүү түзүлдү', orderNumber: 'Заказ номери', status: 'Статус', checkStatus: 'Статусту текшерүү', name: 'Аты-жөнү', phone: 'Телефон', trackTitle: 'Заказды текшерүү', trackButton: 'Текшерүү', safePurchase: 'Коопсуз сатып алуу', fastProcessing: 'Тез жеткирүү', support: 'Кесипкөй колдоо', popular: 'Көп тандалган товарлар', categories: 'КАТЕГОРИЯЛАР', see: 'Көрүү', footerText: 'Коопсуз жана премиум digital gaming платформасы.'
  },
  en: {
    menu: 'MENU', search: 'Search', cart: 'Cart', accessories: 'Accessories', services: 'Services', design: 'Graphic Design', montage: 'Video Montage', main: 'Home', track: 'Track order', info: 'Information', security: 'Security', checkout: 'Checkout', checkoutButton: 'Place order', quantity: 'Quantity', addToCart: 'Add to cart', sort: 'Sort', newest: 'Newest first', priceAsc: 'Price: low to high', priceDesc: 'Price: high to low', noProducts: 'There are no products in this category yet.', inCart: 'Add to cart', cartEmpty: 'Your cart is empty.', startShopping: 'Start shopping', remove: 'Remove', removeConfirm: 'Remove this item from your cart?', total: 'Total:', sending: 'Sending...', orderCreated: 'Order created', orderSuccess: 'Your order was placed successfully', orderNumber: 'Order number', status: 'Status', checkStatus: 'Check status', name: 'Full name', phone: 'Phone', trackTitle: 'Track order', trackButton: 'Check', safePurchase: 'Secure purchase', fastProcessing: 'Fast processing', support: 'Professional support', popular: 'Popular products', categories: 'CATEGORIES', see: 'View', footerText: 'A secure premium gaming platform.'
  }
};

const categoryLabels = {
  'free-fire-diamonds': { ru: 'Алмазы Free Fire', kg: 'Free Fire Diamonds', en: 'Free Fire Diamonds' },
  'gaming-accessories': { ru: 'Игровые аксессуары', kg: 'Оюн аксессуарлары', en: 'Gaming Accessories' },
  'gaming-services': { ru: 'Игровые услуги', kg: 'Оюн кызматтары', en: 'Gaming Services' },
  'graphic-design': { ru: 'Графический дизайн', kg: 'Графикалык дизайн', en: 'Graphic Design' },
  'video-montage': { ru: 'Монтаж видео', kg: 'Видео монтаж', en: 'Video Montage' },
  'membership': { ru: 'Членство', kg: 'Мүчөлүк', en: 'Membership' },
  'accounts': { ru: 'Аккаунты', kg: 'Аккаунттар', en: 'Accounts' },
  'special-offers': { ru: 'Спецпредложения', kg: 'Атайын сунуштар', en: 'Special Offers' },
  'gift-cards': { ru: 'Подарочные карты', kg: 'Белек карттары', en: 'Gift Cards' },
  'vip-club': { ru: 'VIP-клуб', kg: 'VIP клуб', en: 'VIP Club' },
  'tournaments': { ru: 'Турниры', kg: 'Турнирлер', en: 'Tournaments' },
  'ff-market': { ru: 'FF Market', kg: 'FF Market', en: 'FF Market' }
};

function localeMiddleware(req, res, next) {
  const requested = req.query.lang;
  if (requested && translations[requested] && req.session) req.session.locale = requested;
  const locale = translations[req.session?.locale]
    ? req.session.locale
    : translations[requested]
      ? requested
      : 'ru';
  res.locals.locale = locale;
  res.locals.t = translations[locale];
  res.locals.categoryLabel = (category) => categoryLabels[category.slug]?.[locale] || category.name;
  res.locals.langOptions = { ru: 'Русский', kg: 'Кыргызча', en: 'English' };
  next();
}

module.exports = { localeMiddleware, translations, categoryLabels };
