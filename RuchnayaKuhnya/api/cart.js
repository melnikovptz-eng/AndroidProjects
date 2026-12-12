import { db, json, method } from "../lib/db.js";
import { createRemoteJWKSet, jwtVerify } from "jose";

const AUTH_JWKS = new URL("https://ep-frosty-snow-bh6kccn6.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth/.well-known/jwks.json");
const jwks = createRemoteJWKSet(AUTH_JWKS);

async function proxyNeonAuth(req, res) {
  const base = "https://ep-frosty-snow-bh6kccn6.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth";
  const pathValue = Array.isArray(req.query?.path) ? req.query.path.join("/") : String(req.query?.path || "");
  const safePath = pathValue.split("/").filter(Boolean).map(encodeURIComponent).join("/");
  const incoming = new URL(req.url, "https://storefront.invalid");
  const target = new URL(base + (safePath ? "/" + safePath : ""));
  for (const [key, value] of incoming.searchParams) {
    if (key !== "action" && key !== "path") target.searchParams.append(key, value);
  }
  const headers = new Headers();
  for (const key of ["content-type", "accept", "cookie", "authorization", "origin", "user-agent"]) {
    const value = req.headers[key];
    if (value) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
  }
  const options = { method: req.method, headers, redirect: "manual" };
  if (!["GET", "HEAD"].includes(req.method)) {
    options.body = typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
  }
  const upstream = await fetch(target, options);
  res.statusCode = upstream.status;
  for (const key of ["content-type", "cache-control", "location", "retry-after", "www-authenticate"]) {
    const value = upstream.headers.get(key);
    if (value) res.setHeader(key, value);
  }
  const cookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
  if (cookies.length) {
    res.setHeader("Set-Cookie", cookies.map(cookie => cookie.replace(/;\\s*Domain=[^;]+/i, "")));
  }
  const bytes = Buffer.from(await upstream.arrayBuffer());
  return res.end(bytes);
}

async function accountUser(req) {
  const header = String(req.headers.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw new Error("Требуется вход в аккаунт");
  const { payload } = await jwtVerify(token, jwks);
  if (!payload.sub) throw new Error("Некорректная сессия");
  return String(payload.sub);
}

export default async function handler(req, res) {
  const action = String(req.query?.action || "");
  if (action === "auth") {\n    try { return await proxyNeonAuth(req, res); }\n    catch (error) { console.error("Neon Auth proxy", error); return json(res, 502, { error: "Сервис авторизации временно недоступен" }); }\n  }\n  if (action === "account") {
    try {
      const userId = await accountUser(req);
      const sql = db();
      if (req.method === "GET") {
        const rows = await sql`SELECT cart FROM customer_carts WHERE user_id = ${userId} LIMIT 1`;
        return json(res, 200, { ok: true, cart: rows[0]?.cart || {} });
      }
      if (req.method === "PUT") {
        const input = req.body?.cart;
        if (!input || typeof input !== "object" || Array.isArray(input)) return json(res, 400, { error: "Некорректная корзина" });
        const cart = Object.fromEntries(Object.entries(input).filter(([key, value]) =>
          /^[a-zA-Z0-9_-]{1,80}$/.test(key) && Number.isFinite(Number(value)) && Number(value) > 0 && Number(value) <= 100000
        ).slice(0, 80).map(([key, value]) => [key, Number(value)]));
        await sql`INSERT INTO customer_carts (user_id, cart, updated_at)
          VALUES (${userId}, ${JSON.stringify(cart)}::jsonb, NOW())
          ON CONFLICT (user_id) DO UPDATE SET cart = EXCLUDED.cart, updated_at = NOW()`;
        return json(res, 200, { ok: true });
      }
      res.setHeader("Allow", "GET, PUT");
      return json(res, 405, { error: "Method not allowed" });
    } catch (error) {
      const status = /Требуется вход|Некорректная сессия|JWT|signature|token/i.test(error.message) ? 401 : 500;
      return json(res, status, { error: status === 401 ? "Войдите в аккаунт для синхронизации корзины" : "Не удалось синхронизировать корзину" });
    }
  }

  if (!method(req, res, ["POST"])) return;
  try {
    const body = req.body || {};
    const sessionId = String(body.sessionId || "").trim().slice(0, 80);
    if (!sessionId || !Array.isArray(body.items) || body.items.length > 80) {
      return json(res, 400, { error: "Некорректная корзина" });
    }
    const items = body.items.map((item) => ({
      name: String(item?.name || "").trim().slice(0, 180),
      quantity: Number(item?.quantity),
      unit: String(item?.unit || "").slice(0, 20),
      weightGrams: Number(item?.weightGrams)
    })).filter((item) =>
      item.name &&
      Number.isFinite(item.quantity) && item.quantity > 0 && item.quantity <= 100 &&
      Number.isFinite(item.weightGrams) && item.weightGrams > 0 && item.weightGrams <= 100000
    );
    const sql = db();
    const rows = await sql`INSERT INTO live_carts (session_id, items, updated_at)
      SELECT v.id, ${JSON.stringify(items)}::jsonb, NOW()
      FROM visitor_sessions v WHERE v.id = ${sessionId}
      ON CONFLICT (session_id) DO UPDATE
      SET items = EXCLUDED.items, updated_at = NOW()
      RETURNING session_id`;
    if (!rows.length) return json(res, 409, { error: "Сессия посетителя не найдена" });
    return json(res, 200, { ok: true });
  } catch (error) {
    console.error("cart API", error);
    return json(res, 500, { error: "Не удалось обновить корзину" });
  }
}
