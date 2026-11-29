import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, createApiClient } from "../src/shared/api/client.ts";

interface Call { url: string; method: string; headers: Record<string, string>; body?: string; credentials?: string }
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json", ...headers } });
const problem = (status: number, code: string, extra: Record<string, unknown> = {}) => json(status, { type: "x", title: code, status, code, detail: `detail ${code}`, request_id: "req_1", errors: [], ...extra });
const session = (token: string) => ({ access_token: token, token_type: "bearer", expires_in: 900, user: { id: "u1" } });

function harness(script: (call: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  let token: string | null = "old";
  let lost = 0;
  let sessions = 0;
  const fetchFn = (async (input: string, init: RequestInit) => {
    const call: Call = { url: String(input), method: init.method ?? "GET", headers: { ...(init.headers as Record<string, string>) }, body: init.body as string | undefined, credentials: init.credentials as string };
    calls.push(call);
    return script(call, calls.length);
  }) as unknown as typeof fetch;
  const client = createApiClient({
    fetch: fetchFn, getAccessToken: () => token, setAccessToken: (t) => { token = t; }, getCsrfToken: () => "csrf-1",
    onSession: () => { sessions++; }, onSessionLost: () => { lost++; },
  });
  return { client, calls, get token() { return token; }, get lost() { return lost; }, get sessions() { return sessions; } };
}

test("добавляет Bearer и сериализует query/body", async () => {
  const h = harness(() => json(200, { ok: true }));
  await h.client.post("/events", { a: 1 }, { query: { "discipline[]": ["road"], limit: 5 } });
  const c = h.calls[0]!;
  assert.equal(c.url, "/api/v1/events?discipline[]=road&limit=5");
  assert.equal(c.headers.Authorization, "Bearer old"); assert.equal(c.headers["Content-Type"], "application/json"); assert.equal(c.body, '{"a":1}');
});

test("auth:false не отправляет Authorization", async () => {
  const h = harness(() => json(200, {}));
  await h.client.get("/dictionaries", { auth: false });
  assert.equal(h.calls[0]!.headers.Authorization, undefined);
});

test("401 token_expired → один refresh → повтор исходного запроса с новым токеном", async () => {
  const h = harness((c) => {
    if (c.url.endsWith("/auth/refresh")) return json(200, session("new"));
    return c.headers.Authorization === "Bearer new" ? json(200, { me: 1 }) : problem(401, "token_expired");
  });
  assert.deepEqual(await h.client.get("/users/me"), { me: 1 });
  assert.deepEqual(h.calls.map((c) => c.url.replace("/api/v1", "")), ["/users/me", "/auth/refresh", "/users/me"]);
  assert.equal(h.token, "new"); assert.equal(h.sessions, 1); assert.equal(h.lost, 0);
  const refresh = h.calls[1]!;
  assert.equal(refresh.method, "POST"); assert.equal(refresh.headers["X-CSRF-Token"], "csrf-1"); assert.equal(refresh.credentials, "include");
  assert.equal(refresh.headers.Authorization, undefined);
});

test("параллельные 401 вызывают ровно один refresh (дедупликация)", async () => {
  let refreshes = 0;
  const h = harness(async (c) => {
    if (c.url.endsWith("/auth/refresh")) { refreshes++; await new Promise((r) => setTimeout(r, 20)); return json(200, session("new")); }
    return c.headers.Authorization === "Bearer new" ? json(200, { path: c.url }) : problem(401, "token_expired");
  });
  const res = await Promise.all([h.client.get<{ path: string }>("/a"), h.client.get<{ path: string }>("/b"), h.client.get<{ path: string }>("/c")]);
  assert.equal(refreshes, 1); assert.deepEqual(res.map((r) => r.path), ["/api/v1/a", "/api/v1/b", "/api/v1/c"]);
});

test("refresh отклонён → ApiError 401, токен сброшен, onSessionLost вызван", async () => {
  const h = harness((c) => (c.url.endsWith("/auth/refresh") ? problem(401, "refresh_reuse_detected") : problem(401, "token_expired")));
  await assert.rejects(h.client.get("/users/me"), (e: ApiError) => e instanceof ApiError && e.status === 401 && e.code === "token_expired");
  assert.equal(h.token, null); assert.equal(h.lost, 1);
  assert.equal(h.calls.filter((c) => c.url.endsWith("/auth/refresh")).length, 1);
});

test("падение сервера при refresh не разлогинивает пользователя", async () => {
  const h = harness((c) => (c.url.endsWith("/auth/refresh") ? problem(503, "service_unavailable") : problem(401, "token_expired")));
  await assert.rejects(h.client.get("/users/me"), (e: ApiError) => e.status === 503);
  assert.equal(h.token, "old"); assert.equal(h.lost, 0);
});

test("неверный пароль (401 invalid_credentials на /auth/login) не запускает refresh", async () => {
  const h = harness(() => problem(401, "invalid_credentials"));
  await assert.rejects(h.client.post("/auth/login", { email: "a@b.ru", password: "x" }, { auth: false }), (e: ApiError) => e.code === "invalid_credentials");
  assert.equal(h.calls.length, 1);
});

test("401 с кодом, не подлежащим обновлению (user_blocked/403), не запускает refresh", async () => {
  const h = harness(() => problem(403, "user_blocked"));
  await assert.rejects(h.client.get("/users/me"), (e: ApiError) => e.status === 403 && e.code === "user_blocked");
  assert.equal(h.calls.length, 1);
});

test("разбор problem+json: поля ошибок, request_id, Retry-After, дополнительные данные", async () => {
  const h = harness(() => json(422, { code: "validation_error", detail: "Некорректные даты", request_id: "req_9", errors: [{ field: "end_at", code: "before_start", message: "Окончание должно быть позже старта" }] }));
  try { await h.client.post("/organizer/events", {}); assert.fail("должно упасть"); } catch (e) {
    const err = e as ApiError;
    assert.equal(err.code, "validation_error"); assert.equal(err.requestId, "req_9"); assert.equal(err.fieldMessage("end_at"), "Окончание должно быть позже старта");
    assert.equal(err.fieldMessage("title"), undefined);
  }
  const h2 = harness(() => problem(429, "rate_limit_exceeded", {}));
  const r429 = await h2.client.get("/x").catch((e: ApiError) => e);
  assert.equal((r429 as ApiError).status, 429);
  const h3 = harness(() => json(429, { code: "rate_limit_exceeded", detail: "x" }, { "retry-after": "30" }));
  assert.equal(((await h3.client.get("/x").catch((e: ApiError) => e)) as ApiError).extra.retryAfter, 30);
  const h4 = harness(() => json(422, { code: "gpx_jump_detected", detail: "скачок", index: 10, lat: 58.5, lon: 49 }));
  assert.equal(((await h4.client.get("/x").catch((e: ApiError) => e)) as ApiError).extra.index, 10);
});

test("не-JSON ответ об ошибке и 204", async () => {
  const h = harness(() => new Response("Bad Gateway", { status: 502 }));
  const e = (await h.client.get("/x").catch((x: ApiError) => x)) as ApiError;
  assert.equal(e.status, 502); assert.equal(e.code, "http_502");
  const h2 = harness(() => new Response(null, { status: 204 }));
  assert.equal(await h2.client.delete("/users/me/avatar"), undefined);
});

test("сетевой сбой → ApiError(0, network_error); AbortError пробрасывается как есть", async () => {
  const h = harness(() => { throw new TypeError("fetch failed"); });
  const e = (await h.client.get("/x").catch((x: ApiError) => x)) as ApiError;
  assert.ok(e.isNetwork); assert.equal(e.code, "network_error");
  const h2 = harness(() => { throw new DOMException("aborted", "AbortError"); });
  await assert.rejects(h2.client.get("/x"), (x: Error) => x.name === "AbortError");
});

test("загрузка файла: FormData без ручного Content-Type", async () => {
  const h = harness(() => json(200, {}));
  const form = new FormData(); form.append("file", new Blob(["x"]), "a.gpx");
  await h.client.request("POST", "/organizer/routes/gpx", { form });
  assert.equal(h.calls[0]!.headers["Content-Type"], undefined);
});
