import { createApp } from './app.js';
import { CONFIG, type Config } from './common/config.js';

const app = await createApp();
const { API_PORT, API_HOST } = app.get<Config>(CONFIG);
await app.listen(API_PORT, API_HOST);
console.log(`API: http://localhost:${API_PORT}/api/v1`);
