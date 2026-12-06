// How many came by the jury link and how far they got: npx tsx scripts/jury-stats.ts
import { juryFunnel } from "../src/db/db.js";
const f = juryFunnel();
console.log(`Пришли по ссылке: ${f.came} · открыли ЮKу: ${f.opened} · рассказали идею: ${f.idea} · получили цену: ${f.price} · оплатили (тест): ${f.paid}`);
for (const p of f.people) console.log(`- ${p.name ?? "без имени"}${p.username ? ` @${p.username}` : ""} · визитов ${p.visits} · с ${new Date(p.first_at).toLocaleTimeString("ru-RU")}`);
process.exit(0);
