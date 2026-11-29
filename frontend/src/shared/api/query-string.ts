/** Сериализация query-параметров под FastAPI: массивы — повторяющийся ключ (`discipline[]=a&discipline[]=b`). */
export type QueryValue = string | number | boolean | Date | null | undefined | ReadonlyArray<string | number>;

export function buildQuery(params: Record<string, QueryValue> | undefined): string {
  if (!params) return "";
  const parts: string[] = [];
  const enc = (s: string) => encodeURIComponent(s).replace(/%5B/gi, "[").replace(/%5D/gi, "]");
  for (const key of Object.keys(params).sort()) {
    const v = params[key];
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) {
      for (const item of v) parts.push(`${enc(key)}=${encodeURIComponent(String(item))}`);
    } else if (v instanceof Date) {
      parts.push(`${enc(key)}=${encodeURIComponent(v.toISOString())}`);
    } else {
      parts.push(`${enc(key)}=${encodeURIComponent(String(v))}`);
    }
  }
  return parts.length ? `?${parts.join("&")}` : "";
}
