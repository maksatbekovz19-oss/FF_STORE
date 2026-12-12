const app = require('./app');
const port = Number(process.env.PORT) || 3000;

app.listen(port, '0.0.0.0', () => {
  console.log(`FF STORE KG listening on http://0.0.0.0:${port}`);
});

const { startYupayWorker } = require('./services/yupayWorker');
const yupayWorker = startYupayWorker({
  onError: (message) => console.error(message)
});
if (yupayWorker.enabled) {
  const stopWorker = () => yupayWorker.stop().finally(() => process.exit(0));
  process.once('SIGTERM', stopWorker);
  process.once('SIGINT', stopWorker);
}
