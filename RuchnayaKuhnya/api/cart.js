import { db, json, method } from "../lib/db.js";

export default async function handler(req, res) {
  if (!method(req, res, ["POST"])) return;

  try {
    const body = req.body || {};
    const sessionId = String(body.sessionId || "").trim().slice(0, 80);
    if (!sessionId || !Array.isArray(body.items) || body.items.length > 80) {
      return json(res, 400, { error: "Некорректная корзина" });
    }

    // Keep only the fields needed for the LIVE panel; never store arbitrary client payloads.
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

    if (!rows.length) {
      return json(res, 409, { error: "Сессия посетителя не найдена" });
    }
    return json(res, 200, { ok: true });
  } catch (error) {
    console.error("cart API", error);
    return json(res, 500, { error: "Не удалось обновить корзину" });
  }
}
