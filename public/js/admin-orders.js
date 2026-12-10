document.querySelectorAll('[data-order-status-form]').forEach((form) => {
  const statusSelect = form.querySelector('[name="status"]');
  if (!statusSelect) return;

  statusSelect.addEventListener('change', () => {
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.submit();
  });
});
