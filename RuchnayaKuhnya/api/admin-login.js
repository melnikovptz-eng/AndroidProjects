import { json, method, db } from "../lib/db.js";
import { hashPassword, verifyPassword, issueSession, clearSession, getSession } from "../lib/auth.js";
import { audit } from "../lib/audit.js";

export default async function handler(req, res) {
  if (!method(req, res, ["GET", "POST", "DELETE"])) return;
  if (req.method === "GET") {
    const admin = await getSession(req);
    return json(res, 200, { authenticated: !!admin, admin: admin ? { id: admin.id, username: admin.username, displayName: admin.displayName, role: admin.role } : null });
  }
  if (req.method === "DELETE") {
    const admin = await getSession(req);
    clearSession(res);
    if (admin) await audit(admin, "logout", "admin", admin.id);
    return json(res, 200, { ok: true });
  }
  if (!process.env.ADMIN_SESSION_SECRET) return json(res, 503, { error: "Не настроен секрет сессии администратора." });
  try {
    const sql = db();
    let rows = await sql`SELECT id FROM admin_users LIMIT 1`;
    if (!rows.length) {
      const bootstrapPassword = process.env.ADMIN_PASSWORD;
      if (!bootstrapPassword) return json(res, 503, { error: "Первичный администратор не настроен. Задайте ADMIN_PASSWORD в Vercel." });
      const bootstrapHash = hashPassword(bootstrapPassword);
      await sql`INSERT INTO admin_users(username, display_name, password_hash, role)
        SELECT 'owner', 'Владелец', ${bootstrapHash}, 'owner'
        WHERE NOT EXISTS (SELECT 1 FROM admin_users)`;
    }
    const username = String(req.body?.username || "owner").trim().toLowerCase().slice(0,80);
    const password = String(req.body?.password || "");
    if (!username || !password || password.length > 200) return json(res, 400, { error: "Введите логин и пароль." });
    rows = await sql`SELECT id, username, display_name, password_hash, role, token_version, active
      FROM admin_users WHERE username = ${username} LIMIT 1`;
    const admin = rows[0];
    if (!admin || !admin.active || !verifyPassword(password, admin.password_hash)) {
      return json(res, 401, { error: "Неверный логин или пароль." });
    }
    await sql`UPDATE admin_users SET last_login_at = NOW() WHERE id = ${admin.id}`;
    issueSession(res, admin);
    await audit(admin, "login", "admin", admin.id);
    return json(res, 200, { ok: true, admin: { id: admin.id, username: admin.username, displayName: admin.display_name, role: admin.role } });
  } catch (error) {
    console.error("admin login", error);
    return json(res, 500, { error: "Не удалось выполнить вход." });
  }
}
