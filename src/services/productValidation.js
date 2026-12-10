const DIAMONDS_CATEGORY_SLUG = 'free-fire-diamonds';
const MAX_DIAMOND_AMOUNT = 2147483647;

function resolveDiamondAmount(categorySlug, rawValue) {
  const isDiamondsCategory = categorySlug === DIAMONDS_CATEGORY_SLUG;
  const provided = rawValue !== undefined && rawValue !== null && String(rawValue).trim() !== '';

  if (!provided) {
    return isDiamondsCategory
      ? { valid: false, amount: null, error: 'required' }
      : { valid: true, amount: null };
  }

  const value = String(rawValue).trim();
  if (!/^\d+$/.test(value)) return { valid: false, amount: null, error: 'invalid' };

  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_DIAMOND_AMOUNT) {
    return { valid: false, amount: null, error: 'invalid' };
  }

  return { valid: true, amount: isDiamondsCategory ? amount : null };
}

function diamondAmountErrorText(locale, error) {
  const messages = {
    required: {
      kg: 'Алмаз санын толтуруңуз.',
      ru: 'Укажите количество алмазов.',
      en: 'Enter the diamond amount.'
    },
    invalid: {
      kg: 'Алмаз саны бүтүн оң сан болушу керек.',
      ru: 'Количество алмазов должно быть положительным целым числом.',
      en: 'Diamond amount must be a positive whole number.'
    }
  };
  return messages[error]?.[locale] || messages[error]?.ru;
}

module.exports = { DIAMONDS_CATEGORY_SLUG, MAX_DIAMOND_AMOUNT, resolveDiamondAmount, diamondAmountErrorText };
