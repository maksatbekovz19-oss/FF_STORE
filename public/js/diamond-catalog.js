(function attachDiamondCatalog(root, factory) {
  const catalog = factory();
  if (typeof module === 'object' && module.exports) module.exports = catalog;
  if (root) root.DiamondCatalog = catalog;
}(typeof window !== 'undefined' ? window : globalThis, function createDiamondCatalog() {
  function clampQuantity(value, stock, maxPerOrder = 10) {
    const available = Math.max(0, Number(stock) || 0);
    const upperBound = Math.min(maxPerOrder, available);
    if (upperBound < 1) return 0;
    const parsed = Number.parseInt(value, 10);
    return Math.max(1, Math.min(upperBound, Number.isFinite(parsed) ? parsed : 1));
  }

  function totalCents(unitPrice, quantity) {
    const priceCents = Math.round(Number(unitPrice) * 100);
    const count = Number(quantity);
    if (!Number.isSafeInteger(priceCents) || priceCents < 0 || !Number.isSafeInteger(count) || count < 0) return 0;
    return priceCents * count;
  }

  function formatSom(cents, locale = 'ru') {
    const displayLocale = locale === 'en' ? 'en-US' : 'ru-RU';
    return (Number(cents) / 100).toLocaleString(displayLocale, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }) + ' сом';
  }

  function diamondUnit(amount, locale = 'ru') {
    if (locale === 'kg') return 'алмаз';
    if (locale === 'en') return 'diamonds';
    const number = Math.abs(Number(amount)) % 100;
    const lastDigit = number % 10;
    if (number > 10 && number < 20) return 'алмазов';
    if (lastDigit > 1 && lastDigit < 5) return 'алмаза';
    if (lastDigit === 1) return 'алмаз';
    return 'алмазов';
  }

  return Object.freeze({ clampQuantity, totalCents, formatSom, diamondUnit });
}));
