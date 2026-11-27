// Thin wrapper: the shared build lives in packages/book-kit/build.mjs.
// CLI options (--out, --only, --strict) and SITE_URL are read there from argv/env.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBook } from '../../packages/book-kit/build.mjs';

await buildBook({ root: path.dirname(fileURLToPath(import.meta.url)) });
