#!/usr/bin/env node
// DGX monitor agent: samples this machine every few seconds and POSTs it to
// the monitor server. Needs Node 18.15+ and nvidia-smi; no npm install.
//
//   DGX_SERVER=http://192.168.22.51:5601 DGX_AGENT_TOKEN=... node dgx-agent.mjs
//
// Settings (environment, or a .env file next to this script):
//   DGX_SERVER              monitor server URL (required)
//   DGX_AGENT_TOKEN         must match DGX_AGENT_TOKEN on the server (required)
//   DGX_AGENT_NAME          name shown on the dashboard (default: hostname)
//   DGX_SAMPLE_INTERVAL_MS  default 5000
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collect } from "./metrics.mjs";

const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), ".env");
if (existsSync(envFile) && process.loadEnvFile) process.loadEnvFile(envFile);

const SERVER = process.env.DGX_SERVER?.replace(/\/+$/, "");
const TOKEN = process.env.DGX_AGENT_TOKEN;
const NAME = process.env.DGX_AGENT_NAME || os.hostname();
const INTERVAL_MS = Number(process.env.DGX_SAMPLE_INTERVAL_MS ?? 5000);

if (!SERVER || !TOKEN) {
  console.error("[dgx-agent] set DGX_SERVER and DGX_AGENT_TOKEN");
  process.exit(1);
}

let busy = false;
let failing = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const sample = await collect();
    const res = await fetch(`${SERVER}/api/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ host: NAME, ...sample }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    if (failing) console.log("[dgx-agent] sending again");
    failing = false;
  } catch (e) {
    // Log the first failure of a streak only, so an outage doesn't flood the journal.
    if (!failing) console.error("[dgx-agent] send failed:", e.message);
    failing = true;
  } finally {
    busy = false;
  }
}

console.log(`[dgx-agent] ${NAME} -> ${SERVER} every ${INTERVAL_MS} ms`);
void tick();
setInterval(tick, INTERVAL_MS);
