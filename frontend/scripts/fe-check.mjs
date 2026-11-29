// Синтаксическая проверка всех .ts/.tsx: разбор через esbuild (тот же парсер, что у Vite), без типов.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { transformSync } from "esbuild";

const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = `${d}/${f}`;
  return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) ? [p] : [];
});
const files = [...walk("src"), ...walk("tests")];
let bad = 0;
for (const f of files) {
  try {
    transformSync(readFileSync(f, "utf8"), { loader: f.endsWith(".tsx") ? "tsx" : "ts", jsx: "preserve", format: "esm" });
  } catch (e) { bad++; console.log("FAIL", f, "—", e.message.split("\n")[0]); }
}
console.log(`${files.length} файлов, ошибок: ${bad}`);
process.exit(bad ? 1 : 0);
