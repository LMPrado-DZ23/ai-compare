/**
 * Sobe o backend da Arena.
 *
 *   node server/index.js
 *   PORT=8787 DATA_FILE=./server/.data/arena.json node server/index.js
 */

import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createStore } from './store.js';

const port = Number(process.env.PORT) || 8787;
const dataFile = process.env.DATA_FILE || fileURLToPath(new URL('./.data/arena.json', import.meta.url));

const store = await createStore(dataFile);
const app = createApp({ store, version: '0.1.0' });
const server = createServer(app);

server.listen(port, () => {
  console.log(`arena backend em http://localhost:${port} (dados: ${dataFile})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
