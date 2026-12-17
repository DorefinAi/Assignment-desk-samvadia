// Lets `node --test` run the desk's TypeScript unit tests with no extra test library: resolves the "@/" alias
// and extensionless imports to src/ files, and turns .ts/.tsx into JS with the project's own TypeScript
// (type-only imports are dropped, as Next does). Used by `npm test`; never part of the app build.
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const EXTS = [".ts", ".tsx", "/index.ts", "/index.tsx"];

/** The .ts file an extensionless path means, or null */
function findTs(base) {
  if (/\.(ts|tsx|mjs|js|json)$/.test(base) && existsSync(base)) return base;
  for (const ext of EXTS) if (existsSync(base + ext)) return base + ext;
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    let base = null;
    if (specifier.startsWith("@/")) base = path.join(SRC, specifier.slice(2));
    else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    const file = base && findTs(base);
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (!/\.tsx?$/.test(url)) return nextLoad(url, context);
    const file = fileURLToPath(url);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, isolatedModules: true },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
