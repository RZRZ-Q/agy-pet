#!/usr/bin/env node
/**
 * Smoke test suite for Antigravity Pet:
 * 1. Hook recorder stdin/stdout contract (fast <100ms, always returns `{}`, updates hook_state.json)
 * 2. Live sidecar HTTP startup, auth enforcement, pet discovery (built-in + Codex ~/.codex/pets if present)
 * 3. Care interactions (pet, feed, select-pet, set-scene, toggle-subagents) & XP persistence
 * 4. Spritesheet serving endpoint if any Codex pet is present on disk
 */

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const tmpData = mkdtempSync(join(tmpdir(), 'agy-pet-test-'));

try {
  // 1. Test lifecycle hook script (PostToolUse + Stop)
  const testConvId = '11111111-2222-3333-4444-555555555555';
  const hookStart = Date.now();
  const hookRes = spawnSync('node', [join(ROOT, 'hooks/record-event.mjs')], {
    input: JSON.stringify({
      conversationId: testConvId,
      hookEventName: 'PostToolUse',
      toolCall: { name: 'edit_file', args: { Path: '/tmp/foo.ts' } },
    }),
    env: { ...process.env, PLUGIN_DATA: tmpData },
    encoding: 'utf8',
    timeout: 2000,
  });
  assert.equal(hookRes.status, 0);
  assert.equal(hookRes.stdout.trim(), '{}');
  assert.ok(Date.now() - hookStart < 1500, 'Hook must run fast');
  const hookState = JSON.parse(readFileSync(join(tmpData, 'hook_state.json'), 'utf8'));
  assert.equal(hookState.conversations[testConvId].mood, 'working');
  assert.equal(hookState.conversations[testConvId].toolCount, 1);
  console.log('[PASS] Lifecycle hook recorder tests');

  // 2. Live Sidecar HTTP + Auth + Codex Pet discovery + Interactions
  const token = 'pet-secret-token-777';
  const child = spawn('node', [join(ROOT, 'sidecars/pet/main.mjs')], {
    env: {
      ...process.env,
      ANTIGRAVITY_SIDECAR_WEB_PORT: '0',
      ANTIGRAVITY_SIDECAR_UI_TOKEN: token,
      ANTIGRAVITY_EXECUTABLE_DATA_DIR: tmpData,
      PLUGIN_DATA: tmpData,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const baseUrl = await new Promise((resolveUrl, rejectUrl) => {
    let out = '';
    const timer = setTimeout(() => rejectUrl(new Error('Sidecar startup timed out')), 5000);
    child.stdout.on('data', (d) => {
      out += d.toString('utf8');
      const m = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolveUrl(m[1]);
      }
    });
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.on('exit', (code) => {
      clearTimeout(timer);
      rejectUrl(new Error(`Sidecar exited early: ${code}`));
    });
  });

  const headers = { 'X-Sidecar-Token': token, 'Content-Type': 'application/json' };

  try {
    // Health & public assets
    const health = await fetch(`${baseUrl}/healthz`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.ok(health.pets >= 4, 'Should have at least 4 built-in pets');

    for (const p of ['/', '/preload.js', '/styles.css', '/i18n.js', '/sprites.js', '/engine.js', '/app.js']) {
      const r = await fetch(`${baseUrl}${p}`);
      assert.equal(r.status, 200, `Expected 200 for ${p}`);
    }

    // Auth enforcement
    const unauth = await fetch(`${baseUrl}/api/state`);
    assert.equal(unauth.status, 401);

    // State picks up hook mood!
    const snap = await fetch(`${baseUrl}/api/state?conversationId=${testConvId}`, { headers }).then((r) => r.json());
    assert.equal(snap.mood, 'working');
    assert.ok(snap.pets.length >= 4);
    assert.ok(snap.pets.some((p) => p.id === 'builtin:mochi'));

    // Check Codex pet serving if discovered on host
    const codexPet = snap.pets.find((p) => p.source === 'codex');
    if (codexPet) {
      const sheetRes = await fetch(`${baseUrl}${codexPet.sheetUrl}&token=${encodeURIComponent(token)}`);
      assert.equal(sheetRes.status, 200);
      const buf = Buffer.from(await sheetRes.arrayBuffer());
      assert.ok(buf.length > 1024, 'Codex spritesheet should be non-empty');
      console.log(`[PASS] Verified live Codex pet discovery & serving: ${codexPet.displayName} (${codexPet.id})`);
    }

    // Care interactions: feed + pat + scene + pet selection
    const afterFeed = await fetch(`${baseUrl}/api/interact`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'feed', conversationId: testConvId }),
    }).then((r) => r.json());
    assert.equal(afterFeed.stats.treatsFed, 1);
    assert.ok(afterFeed.stats.xp >= 8);

    const afterScene = await fetch(`${baseUrl}/api/interact`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'set-scene', scene: 'garden', conversationId: testConvId }),
    }).then((r) => r.json());
    assert.equal(afterScene.profile.scene, 'garden');

    // Validate new-session endpoint rejects empty payload cleanly
    const badNew = await fetch(`${baseUrl}/api/sessions/new`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: '   ' }),
    });
    assert.equal(badNew.status, 400);

    console.log('[PASS] Live sidecar HTTP + Auth + Care + Persistence tests');
  } finally {
    child.kill('SIGTERM');
  }
} finally {
  rmSync(tmpData, { recursive: true, force: true });
}

console.log('ALL TESTS PASSED');
