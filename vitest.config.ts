import { defineConfig } from "vitest/config";
export default defineConfig({ test: { env: { YUKA_DB: ":memory:" } } });
