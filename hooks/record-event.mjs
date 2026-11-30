#!/usr/bin/env node
/**
 * Ultra-fast (<15ms), read-only Antigravity lifecycle hook recorder for Antigravity Pet.
 * Reads hook event JSON from stdin, atomically updates PLUGIN_DATA/hook_state.json,
 * and always outputs `{}` (never modifies tool execution or permissions).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function getDataDir() {
  return (
    process.env.PLUGIN_DATA ||
    join(homedir(), '.gemini', 'antigravity', 'sidecar_data', 'antigravity-pet', 'pet', 'data')
  );
}

function processPayload(raw) {
  try {
    const ev = raw.trim() ? JSON.parse(raw) : {};
    const convId = String(ev.conversationId || 'global');
    const eventName = String(ev.hookEventName || '');
    const dataDir = getDataDir();
    mkdirSync(dataDir, { recursive: true });
    const stateFile = join(dataDir, 'hook_state.json');

    let store = { conversations: {} };
    try {
      store = JSON.parse(readFileSync(stateFile, 'utf8'));
      if (!store || typeof store !== 'object') store = { conversations: {} };
      if (!store.conversations) store.conversations = {};
    } catch {
      store = { conversations: {} };
    }

    const prev = store.conversations[convId] || { toolCount: 0, errorCount: 0, turns: 0 };
    const now = Date.now();
    let mood = prev.mood || 'idle';
    let activity = prev.activity || '';
    let lastTool = prev.lastTool || '';

    if (eventName === 'SessionStart') {
      mood = 'waving';
      activity = 'Session started!';
    } else if (eventName === 'PreInvocation') {
      mood = 'waiting';
      activity = 'Thinking...';
    } else if (eventName === 'PostToolUse') {
      const toolName = String(ev.toolCall?.name || '');
      lastTool = toolName;
      prev.toolCount = (prev.toolCount || 0) + 1;
      if (ev.error) {
        mood = 'failed';
        prev.errorCount = (prev.errorCount || 0) + 1;
        activity = `${toolName || 'tool'} failed`;
      } else if (/read|search|outline|list|view|browser|grep/i.test(toolName)) {
        mood = 'review';
        activity = `Inspecting (${toolName})`;
      } else {
        mood = 'working';
        activity = `Ran ${toolName || 'tool'}`;
      }
    } else if (eventName === 'PostInvocation') {
      mood = 'working';
    } else if (eventName === 'Stop') {
      prev.turns = (prev.turns || 0) + 1;
      const reason = String(ev.terminationReason || '');
      if (reason === 'ERROR') {
        mood = 'failed';
        activity = 'Hit an error';
      } else if (reason === 'MAX_TOKEN_BUDGET_EXCEEDED') {
        mood = 'sleeping';
        activity = 'Budget nap...';
      } else if (reason === 'USER_CANCELED') {
        mood = 'idle';
        activity = 'Paused';
      } else {
        mood = 'jumping';
        activity = 'Turn complete!';
      }
    }

    store.conversations[convId] = {
      ...prev,
      mood,
      activity,
      lastTool,
      lastEvent: eventName,
      updatedAt: now,
    };

    // Prune stale conversations (keep newest 30)
    const entries = Object.entries(store.conversations);
    if (entries.length > 30) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      store.conversations = Object.fromEntries(entries.slice(0, 30));
    }

    const tmp = `${stateFile}.tmp.${process.pid}`;
    writeFileSync(tmp, JSON.stringify(store), 'utf8');
    renameSync(tmp, stateFile);
  } catch {
    // Never fail or block the agent loop
  }
  process.stdout.write('{}\n');
}

if (typeof globalThis.__PET_HOOK_RAW === 'string') {
  processPayload(globalThis.__PET_HOOK_RAW);
} else {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => processPayload(raw));
}
