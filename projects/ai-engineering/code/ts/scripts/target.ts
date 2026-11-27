import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Import `<module>.ts` from the folder `pnpm ex` / `pnpm lab` selected (starter or solution). */
export async function load<T>(module: string): Promise<T> {
  const dir = process.env.BOOK_TARGET;
  if (!dir) {
    throw new Error(
      "BOOK_TARGET is not set: run this through pnpm ex or pnpm lab",
    );
  }
  return (await import(pathToFileURL(join(dir, `${module}.ts`)).href)) as T;
}
