export default function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const { name, phone, address, items, goodsTotal, delivery, total, mode } = req.body || {};
  if (!name || !phone || !address || !Array.isArray(items) || items.length === 0 ||
      !Number.isFinite(goodsTotal) || !Number.isFinite(delivery) || !Number.isFinite(total) ||
      mode !== "demo") {
    return res.status(400).json({ error: "Некорректные данные заказа" });
  }
  // Demo confirmation only. No database, payment, Yandex request, or courier dispatch.
  const orderNumber = "TEST-" + Date.now().toString(36).toUpperCase();
  return res.status(200).json({
    orderNumber,
    status: "TEST_ACCEPTED",
    message: "Тестовый заказ принят интерфейсом. Он не передан продавцу или курьеру."
  });
}