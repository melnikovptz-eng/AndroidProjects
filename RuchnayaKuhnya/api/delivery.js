export default function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const { address, items } = req.body || {};
  if (typeof address !== "string" || address.trim().length < 5 || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Укажите адрес и товары" });
  }
  // Demo-only quote. This endpoint deliberately does not call Yandex or dispatch a courier.
  return res.status(200).json({
    provider: "demo",
    price: 390,
    currency: "RUB",
    eta: "Демонстрационный расчёт",
    message: "Тестовый тариф 390 ₽. Это имитация расчёта, запрос в Яндекс Доставку не отправлялся."
  });
}