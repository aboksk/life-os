/** Сохраняет описание API в docs/openapi.json. */
import { writeFileSync } from 'node:fs';
import { createApp, openApi } from './app.js';

const app = await createApp({ logger: false });
const doc = openApi(app);
writeFileSync('../../docs/openapi.json', `${JSON.stringify(doc, null, 2)}\n`);
await app.close();
console.log(`Маршрутов: ${Object.values(doc.paths).reduce((n, p) => n + Object.keys(p).length, 0)}`);
