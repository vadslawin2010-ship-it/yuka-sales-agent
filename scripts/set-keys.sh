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
  [ -z "$value" ] && { echo "  — оставила как было"; return; }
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

echo "Вставляй значение и жми Enter. Ключи на экране не видны. Пусто + Enter — пропустить."
ask YOOKASSA_MCP_TOKEN "1/4 Токен MCP хакатона ЮKassa"
ask LLM_BASE_URL       "2/4 Адрес API VseLLM (например https://.../v1)" no
ask LLM_API_KEY        "3/4 Ключ VseLLM"
ask TELEGRAM_BOT_TOKEN "4/4 Токен нового бота из BotFather"
echo "Готово. Напиши Клоду «готово»."
