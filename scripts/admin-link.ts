// Prints the admin link of the latest owner request (local use): npx tsx scripts/admin-link.ts
import { db } from "../src/db/db.js";
import { adminToken } from "../src/manager.js";
const r = db.prepare("SELECT id FROM requests ORDER BY created_at DESC LIMIT 1").get() as { id: string } | undefined;
console.log(r ? `http://localhost:8787/admin.html?r=${r.id}&t=${adminToken(r.id)}` : "запросов нет");
process.exit(0);
