import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONSENSUS_MODES } from '../src/data/policy.js';
import { DEBATE_MODES } from '../src/core/debate.js';
import { PROVIDERS } from '../src/data/providers.js';

test('politica expoe os dez modos e eles existem no motor', () => {
  assert.equal(CONSENSUS_MODES.length, 10, `tem ${CONSENSUS_MODES.length}`);
  const ids = CONSENSUS_MODES.map((mode) => mode.id);
  assert.equal(new Set(ids).size, 10);
  assert.deepEqual([...ids].sort(), [...DEBATE_MODES].sort());
  for (const mode of CONSENSUS_MODES) {
    assert.ok(mode.label && mode.hint, `modo ${mode.id} sem rotulo/dica`);
  }
});

test('catalogo, config da extensao e manifest nao divergem', () => {
  const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
  const config = JSON.parse(readFileSync(`${root}/extension/config/providers.json`, 'utf8'));
  const manifest = JSON.parse(readFileSync(`${root}/extension/manifest.json`, 'utf8'));
  const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
  const ids = PROVIDERS.map((provider) => provider.id);
  const configIds = config.providers.map((provider) => provider.id);
  assert.equal(new Set(ids).size, ids.length, 'ids duplicados no catalogo');
  assert.deepEqual(configIds, ids, 'config da extensao fora de sincronia');
  assert.equal(manifest.host_permissions.length, PROVIDERS.length, 'host permissions divergem do catalogo');
  assert.equal(manifest.version, pkg.version, 'manifest fora da versao');
  assert.equal(config.version, pkg.version, 'config fora da versao');
});
