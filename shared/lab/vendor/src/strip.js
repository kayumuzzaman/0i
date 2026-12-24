// Source of shared/lab/vendor/strip-types.js: TypeScript in, JavaScript out, same line numbers.
import { transform } from 'sucrase';
export function stripTypes(code) { return transform(code, { transforms: ['typescript'], disableESTransforms: true, keepUnusedImports: true }).code; }
