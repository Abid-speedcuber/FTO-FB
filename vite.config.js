import { defineConfig } from "vite";
import { readFile } from "node:fs/promises";
import { resolve, dirname, sep, extname } from "node:path";
import { fileURLToPath } from "node:url";

const shared = resolve(dirname(fileURLToPath(import.meta.url)), '../ftoers/public/shared');
const sharedAccounts = { name: 'ftoers-shared-accounts', configureServer(server) {
  server.middlewares.use('/shared', async (request, response, next) => {
    try {
      const path = resolve(shared, `.${decodeURIComponent(new URL(request.url, 'http://localhost').pathname)}`);
      if (!path.startsWith(shared + sep)) { response.statusCode = 403; response.end(); return; }
      const data = await readFile(path);
      response.setHeader('Content-Type', extname(path) === '.js' ? 'text/javascript' : extname(path) === '.css' ? 'text/css' : 'application/octet-stream');
      response.end(data);
    } catch { next(); }
  });
} };

// The same build runs standalone or under the FTOers /FB/ subdirectory.
export default defineConfig({ base: "./", plugins: [sharedAccounts] });
