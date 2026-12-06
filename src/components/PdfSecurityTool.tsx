import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  LockOpen,
  Minimize2,
  ShieldCheck,
} from 'lucide-react';
import { downloadBlob, formatBytes, replaceExtension } from '../utils/format';
import {
  inspectPdfSecurity,
  lockPdfWithPassword,
  unlockPdfWithPassword,
  type PdfCipherAlgorithm,
  type PdfPrintPermission,
  type PdfSecurityInspection,
} from '../utils/pdfSecurity';
import { DropZone } from './DropZone';

interface PdfSecurityToolProps {
  onSendPdfToCompress: (file: File) => void;
}

type SecurityMode = 'lock' | 'unlock';

export const PdfSecurityTool: React.FC<PdfSecurityToolProps> = ({
  onSendPdfToCompress,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [inspection, setInspection] = useState<PdfSecurityInspection | null>(null);
  const [mode, setMode] = useState<SecurityMode>('lock');

  // Lock form state
  const [userPassword, setUserPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [existingPasswordForRelock, setExistingPasswordForRelock] = useState('');
  const [algorithm, setAlgorithm] = useState<PdfCipherAlgorithm>('AES-256');
  const [printing, setPrinting] = useState<PdfPrintPermission>('highResolution');
  const [allowCopy, setAllowCopy] = useState(true);
  const [allowModify, setAllowModify] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Unlock form state
  const [unlockPassword, setUnlockPassword] = useState('');

  // Visibility toggles
  const [showLockPw, setShowLockPw] = useState(false);
  const [showUnlockPw, setShowUnlockPw] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    blob: Blob;
    name: string;
    pageCount: number;
    action: SecurityMode;
  } | null>(null);

  const handleFiles = async (files: File[]) => {
    const candidate = files.find(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (!candidate) {
      setErrorMsg('Please select a valid PDF file.');
      return;
    }

    setErrorMsg(null);
    setResult(null);
    setUserPassword('');
    setConfirmPassword('');
    setOwnerPassword('');
    setExistingPasswordForRelock('');
    setUnlockPassword('');

    try {
      const bytes = new Uint8Array(await candidate.arrayBuffer());
      const info = await inspectPdfSecurity(bytes);
      setFile(candidate);
      setFileBytes(bytes);
      setInspection(info);
      setMode(info.isEncrypted ? 'unlock' : 'lock');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to read the selected PDF file.',
      );
    }
  };

  const resetFile = () => {
    setFile(null);
    setFileBytes(null);
    setInspection(null);
    setResult(null);
    setErrorMsg(null);
  };

  const handleLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !fileBytes) return;

    setErrorMsg(null);
    if (userPassword && userPassword !== confirmPassword) {
      setErrorMsg('Open password and confirmation password do not match.');
      return;
    }
    if (!userPassword.trim() && !ownerPassword.trim()) {
      setErrorMsg('Enter an open password (or an owner password in Advanced options).');
      return;
    }
    if (inspection?.requiresOpenPassword && !existingPasswordForRelock) {
      setErrorMsg('Enter the current password to re-encrypt this already-locked PDF.');
      return;
    }

    setProcessing(true);
    try {
      const res = await lockPdfWithPassword(
        fileBytes,
        {
          userPassword,
          ownerPassword,
          algorithm,
          printing,
          allowCopy,
          allowModify,
        },
        inspection?.isEncrypted ? existingPasswordForRelock : undefined,
      );
      const blob = new Blob([res.bytes], { type: 'application/pdf' });
      const outName = replaceExtension(file.name, '-locked.pdf');
      setResult({
        blob,
        name: outName,
        pageCount: res.pageCount,
        action: 'lock',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to encrypt PDF.');
    } finally {
      setProcessing(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !fileBytes) return;

    setErrorMsg(null);
    if (inspection?.requiresOpenPassword && !unlockPassword) {
      setErrorMsg('Please enter the PDF password to unlock it.');
      return;
    }

    setProcessing(true);
    try {
      const res = await unlockPdfWithPassword(fileBytes, unlockPassword);
      const blob = new Blob([res.bytes], { type: 'application/pdf' });
      const outName = replaceExtension(file.name, '-unlocked.pdf');
      setResult({
        blob,
        name: outName,
        pageCount: res.pageCount,
        action: 'unlock',
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to decrypt PDF. Verify the password and try again.',
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <DropZone
        accept="application/pdf,.pdf"
        multiple={false}
        compact={Boolean(file)}
        onFiles={handleFiles}
        title={
          file
            ? 'Drop another PDF to lock or unlock'
            : 'Drop a PDF here to password-protect or unlock'
        }
        subtitle="Encrypt PDFs with AES-256/AES-128 passwords and permissions, or decrypt locked PDFs 100% locally."
      />

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {file && inspection && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: File Status & Mode Switcher */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{file.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatBytes(file.size)}
                      {inspection.pageCount !== null
                        ? ` • ${inspection.pageCount} page${inspection.pageCount === 1 ? '' : 's'}`
                        : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={resetFile}
                  className="text-xs font-medium text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
                >
                  Clear
                </button>
              </div>

              <div
                className={[
                  'rounded-xl border px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-medium',
                  inspection.isEncrypted
                    ? 'border-amber-200 dark:border-amber-800/80 bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
                    : 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200',
                ].join(' ')}
              >
                {inspection.isEncrypted ? (
                  <>
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>
                      {inspection.requiresOpenPassword
                        ? 'Encrypted — requires an open password'
                        : 'Owner-locked — has permission restrictions'}
                    </span>
                  </>
                ) : (
                  <>
                    <LockOpen className="w-4 h-4 shrink-0" />
                    <span>Unencrypted PDF — ready to password-protect</span>
                  </>
                )}
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Action
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('lock');
                      setErrorMsg(null);
                      setResult(null);
                    }}
                    className={[
                      'inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold border transition-colors cursor-pointer',
                      mode === 'lock'
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
                    ].join(' ')}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Lock (Encrypt)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('unlock');
                      setErrorMsg(null);
                      setResult(null);
                    }}
                    className={[
                      'inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold border transition-colors cursor-pointer',
                      mode === 'unlock'
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
                    ].join(' ')}
                  >
                    <LockOpen className="w-3.5 h-3.5" />
                    Unlock (Decrypt)
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Lock or Unlock Form + Result Card */}
          <div className="lg:col-span-7 space-y-4">
            {mode === 'lock' ? (
              <form
                onSubmit={handleLock}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4"
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h3 className="text-sm font-semibold">Encrypt PDF with Password</h3>
                </div>

                {inspection.isEncrypted && (
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                      Current PDF Password (required to re-encrypt)
                    </span>
                    <input
                      type={showLockPw ? 'text' : 'password'}
                      value={existingPasswordForRelock}
                      onChange={(e) => setExistingPasswordForRelock(e.target.value)}
                      placeholder="Enter current password"
                      className="w-full rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </label>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Open Password
                    </span>
                    <div className="relative">
                      <input
                        type={showLockPw ? 'text' : 'password'}
                        value={userPassword}
                        onChange={(e) => setUserPassword(e.target.value)}
                        placeholder="Password to view PDF"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLockPw((s) => !s)}
                        aria-label={showLockPw ? 'Hide passwords' : 'Show passwords'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showLockPw ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Confirm Open Password
                    </span>
                    <input
                      type={showLockPw ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </label>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {showAdvanced
                      ? 'Hide permissions & cipher options'
                      : 'Configure permissions, owner password & encryption cipher'}
                  </button>
                </div>

                {showAdvanced && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          Owner Password (optional)
                        </span>
                        <input
                          type={showLockPw ? 'text' : 'password'}
                          value={ownerPassword}
                          onChange={(e) => setOwnerPassword(e.target.value)}
                          placeholder="Defaults to open password"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          Encryption Cipher
                        </span>
                        <select
                          value={algorithm}
                          onChange={(e) =>
                            setAlgorithm(e.target.value as PdfCipherAlgorithm)
                          }
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
                        >
                          <option value="AES-256">AES-256 (Recommended)</option>
                          <option value="AES-128">AES-128 (Older readers)</option>
                        </select>
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                        Printing Permission
                      </span>
                      <select
                        value={printing}
                        onChange={(e) =>
                          setPrinting(e.target.value as PdfPrintPermission)
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
                      >
                        <option value="highResolution">Allow High-Quality Printing</option>
                        <option value="lowResolution">Allow Low-Resolution Printing</option>
                        <option value="none">Disallow Printing</option>
                      </select>
                    </label>

                    <div className="flex flex-wrap gap-4 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowCopy}
                          onChange={(e) => setAllowCopy(e.target.checked)}
                          className="rounded accent-blue-600"
                        />
                        Allow copying text & images
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowModify}
                          onChange={(e) => setAllowModify(e.target.checked)}
                          className="rounded accent-blue-600"
                        />
                        Allow editing & annotations
                      </label>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={processing}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  {processing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Encrypting PDF...
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      Lock & Encrypt PDF
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form
                onSubmit={handleUnlock}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4"
              >
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h3 className="text-sm font-semibold">Unlock & Remove PDF Password</h3>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    {inspection.requiresOpenPassword
                      ? 'PDF Password'
                      : 'Owner Password (optional for permission-only locks)'}
                  </span>
                  <div className="relative">
                    <input
                      type={showUnlockPw ? 'text' : 'password'}
                      value={unlockPassword}
                      onChange={(e) => setUnlockPassword(e.target.value)}
                      placeholder={
                        inspection.requiresOpenPassword
                          ? 'Enter password to decrypt'
                          : 'Leave blank or enter owner password'
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUnlockPw((s) => !s)}
                      aria-label={showUnlockPw ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showUnlockPw ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </label>

                <button
                  type="submit"
                  disabled={processing}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  {processing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Decrypting PDF...
                    </>
                  ) : (
                    <>
                      <LockOpen className="w-4 h-4" />
                      Unlock & Decrypt PDF
                    </>
                  )}
                </button>
              </form>
            )}

            {result && (
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
                      {result.action === 'lock'
                        ? `PDF encrypted (${algorithm})`
                        : 'PDF unlocked cleanly'}
                    </p>
                    <p className="text-xs text-emerald-700 dark:text-emerald-300">
                      {result.name} • {result.pageCount} page
                      {result.pageCount === 1 ? '' : 's'} • {formatBytes(result.blob.size)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {result.action === 'unlock' && (
                    <button
                      type="button"
                      onClick={() =>
                        onSendPdfToCompress(
                          new File([result.blob], result.name, {
                            type: 'application/pdf',
                          }),
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-medium cursor-pointer"
                    >
                      <Minimize2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Compress this PDF
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => downloadBlob(result.blob, result.name)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-semibold shadow-xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download {result.action === 'lock' ? 'Locked' : 'Unlocked'} PDF
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
