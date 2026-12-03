import test from 'node:test';
import assert from 'node:assert/strict';
import { averageLatency } from '../src/plus/core/latency.js';

test('média usa elapsedMs quando presente', () => {
  assert.equal(averageLatency([{ elapsedMs: 100 }, { elapsedMs: 200 }]), 150);
});

test('média cai para latencyMs (respostas de API)', () => {
  assert.equal(averageLatency([{ latencyMs: 300 }, { latencyMs: 500 }]), 400);
});

test('mistura elapsedMs e latencyMs por registro, preferindo elapsedMs', () => {
  assert.equal(averageLatency([{ elapsedMs: 100, latencyMs: 900 }, { latencyMs: 300 }]), 200);
});

test('ignora inválidos e devolve null sem dados', () => {
  assert.equal(averageLatency([{ elapsedMs: Number.NaN }, { latencyMs: -5 }, {}]), null);
  assert.equal(averageLatency([]), null);
  assert.equal(averageLatency(null), null);
});
