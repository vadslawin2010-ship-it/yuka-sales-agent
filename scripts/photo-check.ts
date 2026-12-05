// npx tsx scripts/photo-check.ts <image>
import { readFileSync } from "node:fs";
import { ensureConversation } from "../src/db/db.js";
import { photoNote, savePhoto } from "../src/media/media.js";
const conv = ensureConversation("web");
const file = process.argv[2]!;
const t0 = Date.now();
const r = await savePhoto(conv.id, readFileSync(file), file.endsWith(".png") ? "image/png" : "image/jpeg");
console.log(Date.now() - t0, "ms", r.verdict, photoNote(r.n, r.verdict));
