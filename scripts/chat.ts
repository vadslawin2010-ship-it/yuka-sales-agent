// Drives a conversation through the local chat API: npx tsx scripts/chat.ts "msg1" "msg2" ...
let conversationId: string | undefined = process.env.CONV;
for (const text of process.argv.slice(2)) {
  const t0 = Date.now();
  const r = await fetch(`http://localhost:${process.env.PORT ?? 8787}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId, text }) });
  const j = (await r.json()) as { conversationId: string; reply: string };
  conversationId = j.conversationId;
  console.log(`\n> ${text}\nЮка (${((Date.now() - t0) / 1000).toFixed(1)} с): ${j.reply}`);
}
console.log(`\nconversation: ${conversationId}`);
