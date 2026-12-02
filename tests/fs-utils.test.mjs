import test from 'node:test';
import assert from 'node:assert/strict';
import { removeDir } from '../scripts/fs-utils.mjs';

const err = (code) => Object.assign(new Error(code), { code });

test('removeDir remove com sucesso e nao chama rename', async () => {
  let renamed = false;
  const result = await removeDir('dist', {
    rmFn: async () => undefined,
    renameFn: async () => {
      renamed = true;
    },
  });
  assert.equal(result, true);
  assert.equal(renamed, false);
});

test('removeDir tenta rename em EPERM e limpa o lado', async () => {
  const calls = [];
  const result = await removeDir('dist', {
    rmFn: async (path) => {
      calls.push(path);
      if (!String(path).includes('.old-')) throw err('EPERM');
    },
    renameFn: async () => undefined,
  });
  assert.equal(result, true);
  assert.equal(calls.length, 2);
  assert.ok(String(calls[0]).includes('dist'));
  assert.ok(String(calls[1]).includes('.old-'));
});

test('removeDir desiste com aviso quando rm e rename sao negados', async () => {
  const warnings = [];
  const result = await removeDir('dist', {
    rmFn: async () => {
      throw err('EPERM');
    },
    renameFn: async () => {
      throw err('EBUSY');
    },
    warn: (message) => warnings.push(message),
  });
  assert.equal(result, false);
  assert.equal(warnings.length, 1);
});

test('removeDir propaga erros diferentes de EPERM/EBUSY', async () => {
  await assert.rejects(
    () => removeDir('dist', { rmFn: async () => { throw err('EACCES'); } }),
    /EACCES/,
  );
  await assert.rejects(
    () => removeDir('dist', {
      rmFn: async () => { throw err('EPERM'); },
      renameFn: async () => { throw err('EACCES'); },
    }),
    /EACCES/,
  );
});
