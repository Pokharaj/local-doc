import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  inspectPdfSecurity,
  lockPdfWithPassword,
  unlockPdfWithPassword,
} from '../pdfSecurity';

async function createSamplePdfBytes(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  page.drawText('LocalDoc Confidential Test', { x: 40, y: 200, size: 18 });
  return doc.save();
}

describe('pdfSecurity lock and unlock', () => {
  it('detects unencrypted PDF as unlocked', async () => {
    const raw = await createSamplePdfBytes();
    const info = await inspectPdfSecurity(raw);
    expect(info.isEncrypted).toBe(false);
    expect(info.requiresOpenPassword).toBe(false);
    expect(info.pageCount).toBe(1);
  });

  it('encrypts with AES-256, rejects wrong password, and unlocks with right password', async () => {
    const raw = await createSamplePdfBytes();

    const locked = await lockPdfWithPassword(raw, {
      userPassword: 'open-secret-123',
      ownerPassword: 'owner-secret-456',
      algorithm: 'AES-256',
      printing: 'highResolution',
      allowCopy: false,
      allowModify: false,
    });
    expect(locked.pageCount).toBe(1);

    const lockedInfo = await inspectPdfSecurity(locked.bytes);
    expect(lockedInfo.isEncrypted).toBe(true);
    expect(lockedInfo.requiresOpenPassword).toBe(true);

    await expect(
      unlockPdfWithPassword(locked.bytes, 'wrong-password'),
    ).rejects.toThrow(/incorrect password/i);

    const unlocked = await unlockPdfWithPassword(locked.bytes, 'open-secret-123');
    expect(unlocked.pageCount).toBe(1);

    const unlockedInfo = await inspectPdfSecurity(unlocked.bytes);
    expect(unlockedInfo.isEncrypted).toBe(false);
    expect(unlockedInfo.requiresOpenPassword).toBe(false);
    expect(unlockedInfo.pageCount).toBe(1);
  });

  it('supports owner-only permission lock with AES-128 and unlocks cleanly', async () => {
    const raw = await createSamplePdfBytes();

    const locked = await lockPdfWithPassword(raw, {
      ownerPassword: 'admin-only-pw',
      algorithm: 'AES-128',
      printing: 'none',
      allowCopy: false,
      allowModify: false,
    });

    const info = await inspectPdfSecurity(locked.bytes);
    expect(info.isEncrypted).toBe(true);
    expect(info.requiresOpenPassword).toBe(false);

    const unlocked = await unlockPdfWithPassword(locked.bytes, 'admin-only-pw');
    const unlockedInfo = await inspectPdfSecurity(unlocked.bytes);
    expect(unlockedInfo.isEncrypted).toBe(false);
  });
});
