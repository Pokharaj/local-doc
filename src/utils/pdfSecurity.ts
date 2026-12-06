import { PDFDocument } from '@cantoo/pdf-lib';

export type PdfCipherAlgorithm = 'AES-256' | 'AES-128';
export type PdfPrintPermission = 'highResolution' | 'lowResolution' | 'none';

export interface PdfLockOptions {
  userPassword?: string;
  ownerPassword?: string;
  algorithm: PdfCipherAlgorithm;
  printing: PdfPrintPermission;
  allowCopy: boolean;
  allowModify: boolean;
}

export interface PdfSecurityInspection {
  isEncrypted: boolean;
  requiresOpenPassword: boolean;
  pageCount: number | null;
}

/**
 * Inspects whether a PDF buffer is already encrypted or requires an open password.
 */
export async function inspectPdfSecurity(
  bytes: Uint8Array,
): Promise<PdfSecurityInspection> {
  try {
    const doc = await PDFDocument.load(bytes);
    return {
      isEncrypted: doc.isEncrypted,
      requiresOpenPassword: false,
      pageCount: doc.getPageCount(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (
      msg.includes('encrypt') ||
      msg.includes('password') ||
      err?.constructor?.name === 'EncryptedPDFError'
    ) {
      // Check if an empty user password opens it (owner-only permission lock)
      try {
        const ownerLockedDoc = await PDFDocument.load(bytes, { password: '' });
        return {
          isEncrypted: true,
          requiresOpenPassword: false,
          pageCount: ownerLockedDoc.getPageCount(),
        };
      } catch {
        return {
          isEncrypted: true,
          requiresOpenPassword: true,
          pageCount: null,
        };
      }
    }
    throw err;
  }
}

/**
 * Encrypts a PDF with user/owner passwords and permissions (AES-256 by default).
 */
export async function lockPdfWithPassword(
  bytes: Uint8Array,
  options: PdfLockOptions,
  existingPassword?: string,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const userPw = options.userPassword?.trim() || '';
  const ownerPw = options.ownerPassword?.trim() || '';

  if (!userPw && !ownerPw) {
    throw new Error('Please provide at least one password to lock the PDF.');
  }

  const pdfDoc = await PDFDocument.load(
    bytes,
    existingPassword ? { password: existingPassword } : undefined,
  );

  const printingPerm: boolean | 'lowResolution' | 'highResolution' =
    options.printing === 'none' ? false : options.printing;

  pdfDoc.encrypt({
    userPassword: userPw || undefined,
    ownerPassword: ownerPw || userPw,
    algorithm: options.algorithm,
    permissions: {
      printing: printingPerm,
      copying: options.allowCopy,
      contentAccessibility: options.allowCopy,
      modifying: options.allowModify,
      annotating: options.allowModify,
      fillingForms: options.allowModify,
      documentAssembly: options.allowModify,
    },
  });

  const saved = await pdfDoc.save({ useObjectStreams: false });
  return { bytes: saved, pageCount: pdfDoc.getPageCount() };
}

/**
 * Decrypts a password-protected PDF and returns an unlocked copy preserving text/vectors.
 */
export async function unlockPdfWithPassword(
  bytes: Uint8Array,
  password: string,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(bytes, { password });
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (msg.includes('password') || msg.includes('encrypt') || msg.includes('decrypt')) {
      throw new Error('Incorrect password or unsupported encryption format.');
    }
    throw err;
  }

  const saved = await pdfDoc.save({ useObjectStreams: true });
  return { bytes: saved, pageCount: pdfDoc.getPageCount() };
}
