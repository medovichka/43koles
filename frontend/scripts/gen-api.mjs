// Генерация типов контракта из OpenAPI FastAPI (раздел 7.5): npm run gen:api
// OPENAPI_URL=http://localhost:8000/api/openapi.json npm run gen:api
import { spawnSync } from "node:child_process";

const url = process.env.OPENAPI_URL ?? "http://localhost:8000/api/openapi.json";
const r = spawnSync("npx", ["openapi-typescript", url, "-o", "src/shared/api/schema.d.ts"], { stdio: "inherit" });
process.exit(r.status ?? 1);
