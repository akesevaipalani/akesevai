import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { verifyBackupArchive } from './backupArchiveIntegrity.js';

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'akesevai-backup-check-'));
  try { await fn(dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

test('backup verifier accepts a non-empty archive with matching SHA-256', async () => {
  await withTempDir(async (dir) => {
    const archive = path.join(dir, 'fresh.archive.gz');
    const bytes = Buffer.from('test mongodump archive bytes');
    await fs.writeFile(archive, bytes);
    assert.equal(await verifyBackupArchive({ backupFile: archive, expectedSha256: sha256(bytes) }), sha256(bytes));
  });
});

test('backup verifier rejects missing backup path', async () => {
  await assert.rejects(
    verifyBackupArchive({ backupFile: '', expectedSha256: 'a'.repeat(64) }),
    /file path is required/
  );
});

test('backup verifier rejects a missing or unreadable archive before database access', async () => {
  await withTempDir(async (dir) => {
    await assert.rejects(
      verifyBackupArchive({ backupFile: path.join(dir, 'missing.archive.gz'), expectedSha256: 'a'.repeat(64) }),
      /ENOENT/
    );
  });
});

test('backup verifier rejects empty files', async () => {
  await withTempDir(async (dir) => {
    const archive = path.join(dir, 'empty.archive.gz');
    await fs.writeFile(archive, '');
    await assert.rejects(
      verifyBackupArchive({ backupFile: archive, expectedSha256: sha256(Buffer.alloc(0)) }),
      /non-empty regular file/
    );
  });
});

test('backup verifier rejects malformed and mismatched SHA-256 values', async () => {
  await withTempDir(async (dir) => {
    const archive = path.join(dir, 'archive.gz');
    await fs.writeFile(archive, 'real archive');
    await assert.rejects(
      verifyBackupArchive({ backupFile: archive, expectedSha256: 'not-a-sha' }),
      /exactly 64 hexadecimal/
    );
    await assert.rejects(
      verifyBackupArchive({ backupFile: archive, expectedSha256: '0'.repeat(64) }),
      /SHA-256 mismatch/
    );
  });
});
