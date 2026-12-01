const { openDatabase } = require('./db');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;

const db = openDatabase();
const app = createApp({ db });

app.listen(PORT, () => {
  console.log(`Dashboard : http://localhost:${PORT}`);
  console.log(`API docs  : http://localhost:${PORT}/api-docs`);
});
