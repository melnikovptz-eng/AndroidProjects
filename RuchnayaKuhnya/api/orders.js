import { db, json, method } from "../lib/db.js";
import { requireAdmin } from "../lib/auth.js";

const ORDER_STATUSES = [
  "awaiting_confirmation", "confirmed", "preparing", "ready",
  "delivering", "completed", "cancelled"
];

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST", "PATCH"])) return;

  try {
    const sql = db();

    if (req.method === "GET") {
      if (!requireAdmin(req, res)) return;
      const rows = await sql`SELECT
        o.id, o.customer_name AS name, o.phone, o.address, o.comment,
        o.goods_total AS "goodsTotal", o.delivery_total AS delivery, o.total,
        o.status, o.payment_status AS "paymentStatus", o.created_at AS "createdAt",
        COALESCE(json_agg(json_build_object(
          'name', i.product_name, 'quantity', i.quantity,
          'unit', i.unit, 'price', i.line_total
        )) FILTER (WHERE i.id IS NOT NULL), '[]') AS items
        FROM orders o
        LEFT JOIN order_items i ON i.order_id = o.id
        GROUP BY o.id ORDER BY o.created_at DESC LIMIT 300`;
      return json(res, 200, { orders: rows });
    }

    if (req.method === "PATCH") {
      if (!requireAdmin(req, res)) return;
      const { id, status } = req.body || {};
      if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0 || !ORDER_STATUSES.includes(status)) {
        return json(res, 400, { error: "Недопустимый статус" });
      }
      const rows = await sql`UPDATE orders SET status = ${status}, updated_at = NOW()
        WHERE id = ${Number(id)} RETURNING id`;
      return rows.length
        ? json(res, 200, { ok: true })
        : json(res, 404, { error: "Заказ не найден" });
    }

    const body = req.body || {};
    if (!body.name || !body.phone || !body.address ||
        !Array.isArray(body.items) || !body.items.length || body.items.length > 80) {
      return json(res, 400, { error: "Заполните контакты и добавьте товары" });
    }

    // The storefront sends name + weightGrams; productId is also accepted for API clients.
    const requested = body.items.map((item) => {
      const quantity = Number(item.weightGrams) > 0
        ? Number(item.weightGrams) / 1000
        : Number(item.quantity);
      return {
        productId: Number.isSafeInteger(Number(item.productId)) ? Number(item.productId) : null,
        name: String(item.name || "").trim().slice(0, 180),
        quantity
      };
    });

    if (requested.some((item) =>
      (!item.productId && !item.name) || !Number.isFinite(item.quantity) ||
      item.quantity <= 0 || item.quantity > 100
    )) {
      return json(res, 400, { error: "Проверьте товары и количество" });
    }

    const ids = requested.map((item) => item.productId).filter(Boolean);
    const names = requested.map((item) => item.name).filter(Boolean);
    const catalog = await sql`SELECT id, name, price_rub, unit FROM products
      WHERE active = TRUE AND (
        id = ANY(${ids.length ? ids : [0]}::bigint[]) OR
        name = ANY(${names.length ? names : [""]}::text[])
      )`;
    const byId = new Map(catalog.map((product) => [Number(product.id), product]));
    const byName = new Map(catalog.map((product) => [product.name, product]));

    const normalized = requested.map((item) => {
      const product = (item.productId && byId.get(item.productId)) || byName.get(item.name);
      if (!product) throw new Error("PRODUCT_NOT_FOUND");
      return {
        productId: Number(product.id),
        name: product.name,
        quantity: item.quantity,
        unit: product.unit,
        unitPrice: Number(product.price_rub),
        lineTotal: Math.round(Number(product.price_rub) * item.quantity)
      };
    });

    const goodsTotal = normalized.reduce((sum, item) => sum + item.lineTotal, 0);
    const rawDelivery = Number(body.deliveryTotal ?? body.delivery ?? 0);
    const deliveryTotal = Number.isFinite(rawDelivery)
      ? Math.max(0, Math.min(50000, Math.round(rawDelivery)))
      : 0;

    // One SQL statement keeps the order and all line items atomic.
    const created = await sql`WITH new_order AS (
      INSERT INTO orders (
        customer_name, phone, address, comment,
        goods_total, delivery_total, total
      ) VALUES (
        ${String(body.name).trim().slice(0, 120)},
        ${String(body.phone).trim().slice(0, 40)},
        ${String(body.address).trim().slice(0, 500)},
        ${String(body.comment || "").slice(0, 1000)},
        ${goodsTotal}, ${deliveryTotal}, ${goodsTotal + deliveryTotal}
      ) RETURNING id
    ), inserted_items AS (
      INSERT INTO order_items (
        order_id, product_id, product_name, quantity, unit, unit_price, line_total
      )
      SELECT new_order.id, item.product_id, item.name, item.quantity,
        item.unit, item.unit_price, item.line_total
      FROM new_order
      CROSS JOIN jsonb_to_recordset(${JSON.stringify(normalized)}::jsonb) AS item(
        product_id bigint, name text, quantity numeric,
        unit text, unit_price integer, line_total integer
      )
      RETURNING id
    )
    SELECT new_order.id FROM new_order`;
    return json(res, 201, {
      orderNumber: String(created[0].id),
      status: "awaiting_confirmation",
      paymentStatus: "unpaid",
      total: goodsTotal + deliveryTotal
    });
  } catch (error) {
    if (error.message === "PRODUCT_NOT_FOUND") {
      return json(res, 400, { error: "Один из товаров больше недоступен. Обновите корзину." });
    }
    console.error("orders API", error);
    return json(res, 500, { error: "Не удалось сохранить заказ" });
  }
}
