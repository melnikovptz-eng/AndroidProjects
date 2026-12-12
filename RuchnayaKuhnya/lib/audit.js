import { db } from "./db.js";
export async function audit(admin, action, entityType = null, entityId = null, details = {}) {
  try {
    const sql = db();
    await sql`INSERT INTO admin_audit_logs(admin_id, action, entity_type, entity_id, details)
      VALUES(${admin?.id || null}, ${String(action).slice(0,100)}, ${entityType}, ${entityId == null ? null : String(entityId)}, ${JSON.stringify(details)}::jsonb)`;
  } catch (error) {
    console.error("audit log failed", error);
  }
}
