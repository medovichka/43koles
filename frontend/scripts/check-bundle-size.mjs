// Бюджет производительности (раздел 7.5): стартовый JS первого экрана ≤ 150 КБ gzip.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const LIMIT = 150 * 1024;
const dist = join(process.cwd(), "dist");
const html = readFileSync(join(dist, "index.html"), "utf8");
const entry = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
let total = 0;
for (const file of new Set(entry)) {
  const size = gzipSync(readFileSync(join(dist, file))).length;
  total += size;
  console.log(`${file}: ${(size / 1024).toFixed(1)} КБ gzip`);
}
console.log(`ИТОГО стартовый JS: ${(total / 1024).toFixed(1)} КБ gzip (лимит ${LIMIT / 1024} КБ)`);
const lazy = readdirSync(join(dist, "assets")).filter((f) => f.endsWith(".js") && !entry.some((e) => e.endsWith(f)));
console.log(`Ленивые чанки: ${lazy.length}`);
if (total > LIMIT) { console.error("Превышен бюджет стартового JS"); process.exit(1); }
