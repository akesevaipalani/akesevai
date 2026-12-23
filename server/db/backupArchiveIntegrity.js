import fs from 'node:fs';
import { createHash, timingSafeEqual } from 'node:crypto';

export async function verifyBackupArchive({ backupFile, expectedSha256 }) {
  if (typeof backupFile !== 'string' || !backupFile.trim()) {
    throw new Error('Backup file path is required.');
  }
  const expectedHex = String(expectedSha256 || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expectedHex)) {
    throw new Error('Expected backup SHA-256 must be exactly 64 hexadecimal characters.');
  }

  const stat = await fs.promises.stat(backupFile);
  if (!stat.isFile() || stat.size <= 0) {
    throw new Error('Backup path must be a non-empty regular file.');
  }

  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(backupFile)) {
    hash.update(chunk);
  }
  const actualHex = hash.digest('hex');
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = Buffer.from(actualHex, 'hex');
  if (!timingSafeEqual(expected, actual)) {
    throw new Error('Production backup SHA-256 mismatch. Migration blocked; no database writes were attempted.');
  }
  return actualHex;
}
