import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveAndPinPublicIp,
  createPinnedLookup
} from '../server/ingestion/fetchHelper.js';

test('DNS pinning rejects a hostname when any answer is a private or metadata IP', async () => {
  const unsafeAnswers = [
    { address: '8.8.8.8', family: 4 },
    { address: '169.254.169.254', family: 4 }
  ];
  await assert.rejects(
    resolveAndPinPublicIp('official.example', async (_host, options) => {
      assert.equal(options.all, true);
      return unsafeAnswers;
    }),
    (error) => error.code === 'SSRF_BLOCKED_IP'
  );
});

test('DNS pinning selects a public IPv4 address when all answers are safe', async () => {
  const pin = await resolveAndPinPublicIp('official.example', async () => [
    { address: '2001:4860:4860::8888', family: 6 },
    { address: '8.8.8.8', family: 4 }
  ]);
  assert.deepEqual(pin, { address: '8.8.8.8', family: 4 });
});

test('DNS pinning fails closed when the resolver returns no addresses', async () => {
  await assert.rejects(
    resolveAndPinPublicIp('official.example', async () => []),
    (error) => error.code === 'DNS_EMPTY'
  );
});

test('pinned lookup rejects a socket hostname different from the validated hostname', async () => {
  const lookup = createPinnedLookup('official.example', { address: '8.8.8.8', family: 4 });
  await new Promise((resolve, reject) => {
    lookup('attacker.example', {}, (error) => {
      try {
        assert.equal(error.code, 'SSRF_HOST_MISMATCH');
        resolve();
      } catch (assertionError) {
        reject(assertionError);
      }
    });
  });
});

test('pinned lookup returns only the prevalidated address for both lookup callback forms', async () => {
  const lookup = createPinnedLookup('official.example', { address: '8.8.4.4', family: 4 });
  const single = await new Promise((resolve, reject) => {
    lookup('official.example', {}, (error, address, family) => {
      if (error) return reject(error);
      resolve({ address, family });
    });
  });
  assert.deepEqual(single, { address: '8.8.4.4', family: 4 });

  const all = await new Promise((resolve, reject) => {
    lookup('official.example', { all: true }, (error, addresses) => {
      if (error) return reject(error);
      resolve(addresses);
    });
  });
  assert.deepEqual(all, [{ address: '8.8.4.4', family: 4 }]);
});
