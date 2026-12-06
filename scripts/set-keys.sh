#!/usr/bin/env bash
# Asks for secrets one by one (input hidden) and writes them into .env.
# Empty answer = keep the current value.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env

ask() {
  local key="$1" label="$2" hidden="${3:-yes}" value
  if [ "$hidden" = "yes" ]; then
    read -rsp "$label: " value; echo
  else
    read -rp "$label: " value
  fi
  [ -z "$value" ] && { echo "  — оставлено как было"; return; }
  KEY="$key" VALUE="$value" python3 - <<'PY'
import os, re
key, value = os.environ["KEY"], os.environ["VALUE"].strip()
lines = open(".env", encoding="utf-8").read().splitlines()
for i, line in enumerate(lines):
    if re.match(rf"^{key}=", line):
        lines[i] = f"{key}={value}"
        break
else:
    lines.append(f"{key}={value}")
open(".env", "w", encoding="utf-8").write("\n".join(lines) + "\n")
PY
  echo "  ✓ $key записан"
}

if [ "${1:-}" = "tts" ] || [ "${1:-}" = "yandex" ]; then
  echo "Вставь API-ключ из Yandex AI Studio и нажми Enter (на экране он не виден)."
  ask YANDEX_API_KEY "API-ключ Yandex AI Studio"
  echo "Проверяю голос…"
  if npx tsx scripts/tts-check.ts >/tmp/yuka-tts-check.log 2>&1; then
    echo "✓ Голос работает: $(tail -1 /tmp/yuka-tts-check.log)"
  else
    echo "✗ SpeechKit не принял ключ:"; tail -2 /tmp/yuka-tts-check.log
  fi
  rm -f /tmp/yuka-tts-check.log
  exit 0
fi

if [ "${1:-}" = "mcp" ]; then
  echo "Вставь токен MCP хакатона и нажми Enter (на экране он не виден)."
  ask YOOKASSA_MCP_TOKEN "Токен MCP хакатона ЮKassa"
  echo "Проверяю токен…"
  if npm run -s mcp:tools >/tmp/yuka-mcp-check.log 2>&1; then
    echo "✓ Токен работает. Инструменты MCP:"; grep -E '^(Инструментов|- )' /tmp/yuka-mcp-check.log | cut -d: -f1
  else
    echo "✗ ЮKassa не приняла токен:"; grep -oE '"description" ?: ?"[^"]+"' /tmp/yuka-mcp-check.log | head -1
  fi
  rm -f /tmp/yuka-mcp-check.log
  exit 0
fi
echo "Вставляй значение и жми Enter. Ключи на экране не видны. Пусто + Enter — пропустить."
ask YOOKASSA_MCP_TOKEN "1/4 Токен MCP хакатона ЮKassa"
ask LLM_BASE_URL       "2/4 Адрес API VseLLM (например https://.../v1)" no
ask LLM_API_KEY        "3/4 Ключ VseLLM"
ask TELEGRAM_BOT_TOKEN "4/4 Токен нового бота из BotFather"
echo "Готово. Напиши Клоду «готово»."
