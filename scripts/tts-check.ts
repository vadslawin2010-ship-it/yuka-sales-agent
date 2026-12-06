// Checks the SpeechKit key and voice: npx tsx scripts/tts-check.ts (writes data/tts-check.mp3)
import { writeFileSync } from "node:fs";
import { config } from "../src/config.js";
import { synthesize } from "../src/tts.js";

const t = Date.now();
const audio = await synthesize("Здравствуйте! Я ЮKа. Расскажите, какой ролик хотите, — я напишу сценарий и сразу назову цену.");
writeFileSync("data/tts-check.mp3", audio);
console.log(`голос ${config.YANDEX_TTS_VOICE}, ${Math.round(audio.length / 1024)} КБ за ${Date.now() - t} мс, файл data/tts-check.mp3`);
process.exit(0);
