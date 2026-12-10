document.querySelectorAll('form').forEach((form) => {
  const categorySelect = form.querySelector('[data-category-select]');
  const amountField = form.querySelector('[data-diamond-amount-field]');
  const amountInput = form.querySelector('[data-diamond-amount-input]');
  if (!categorySelect || !amountField || !amountInput) return;

  function syncDiamondAmountField() {
    const selectedSlug = categorySelect.selectedOptions[0]?.dataset.categorySlug;
    const isDiamonds = selectedSlug === 'free-fire-diamonds';
    amountField.hidden = !isDiamonds;
    amountInput.required = isDiamonds;
    if (!isDiamonds) amountInput.value = '';
  }

  categorySelect.addEventListener('change', syncDiamondAmountField);
  syncDiamondAmountField();
});
