import { createApp } from './src/app.js';
import { purgeExpiredSessions } from './src/auth.js';

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1';

purgeExpiredSessions();
setInterval(purgeExpiredSessions, 6 * 60 * 60 * 1000).unref();

createApp().listen(port, host, () => {
  console.log(`NutriPlan running at http://${host}:${port}`);
});
