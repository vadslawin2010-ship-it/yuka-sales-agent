import "dotenv/config";
import { reviseScreenplay, writeScreenplay } from "../src/agent/director.js";

const input = { idea: "Я мчусь на мотоцикле по ночной трассе, а рядом бежит мой пёс", heroes: [{ id: "Вы", kind: "person", photo_hint: "ваше лицо крупно" }, { id: "Пёс Бобик", kind: "pet", photo_hint: "морда крупно" }], duration_s: 10, quality: "hd", shots: 1 };
let t = Date.now();
const sp = await writeScreenplay(input);
console.log(`write ${Date.now() - t} ms`, JSON.stringify(sp, null, 1).slice(0, 1800));
t = Date.now();
const r = await reviseScreenplay(input, sp, "пусть в конце мы останавливаемся у моря на рассвете");
console.log(`revise ${Date.now() - t} ms`, r.beats.map((b) => `${b.changed ? "*" : " "} ${b.t} ${b.action}`).join("\n"));
