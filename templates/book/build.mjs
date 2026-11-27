// Thin wrapper: keep this file when you copy the template to projects/<book-id>/.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBook } from '../../packages/book-kit/build.mjs';

await buildBook({ root: path.dirname(fileURLToPath(import.meta.url)) });
