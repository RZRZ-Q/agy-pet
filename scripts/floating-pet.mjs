#!/usr/bin/env node
/**
 * Standalone launcher for the Codex-style macOS transparent floating Antigravity Pet.
 * Connects to the same real-time Antigravity Hooks + Codex Pets data directory.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const mainScript = resolve(rootDir, 'sidecars', 'pet', 'main.mjs');
const token = randomBytes(16).toString('hex');
const lang = process.argv.includes('--en') ? 'en' : 'zh';

const server = spawn(process.execPath, [mainScript], {
  env: {
    ...process.env,
    ANTIGRAVITY_SIDECAR_WEB_PORT: '0',
    ANTIGRAVITY_SIDECAR_UI_TOKEN: token,
    ANTIGRAVITY_PET_NO_AUTO_OVERLAY: '1',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});

server.stdout.on('data', async (chunk) => {
  const m = /http:\/\/127\.0\.0\.1:(\d+)/.exec(chunk.toString());
  if (!m) return;
  const port = Number(m[1]);
  const res = await fetch(`http://127.0.0.1:${port}/api/overlay/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': token },
    body: JSON.stringify({ lang }),
  });
  const st = await res.json();
  console.log(`[antigravity-pet] floating overlay started (pid=${st.pid}, port=${port})`);
  // Poll until user closes the floating pet via right-click menu
  const timer = setInterval(async () => {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/overlay/status`, {
        headers: { 'X-Sidecar-Token': token },
      });
      const cur = await r.json();
      if (!cur.running) {
        clearInterval(timer);
        server.kill('SIGTERM');
        process.exit(0);
      }
    } catch {
      clearInterval(timer);
      process.exit(0);
    }
  }, 1500);
});

process.on('SIGINT', () => { server.kill('SIGTERM'); process.exit(0); });
process.on('SIGTERM', () => { server.kill('SIGTERM'); process.exit(0); });
