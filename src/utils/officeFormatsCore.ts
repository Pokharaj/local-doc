export type OfficeKind = 'document' | 'presentation';

export type OfficeFormatSubkind =
  | 'docx'
  | 'doc'
  | 'odt'
  | 'rtf'
  | 'markdown'
  | 'html'
  | 'txt'
  | 'pptx'
  | 'ppt'
  | 'odp';

export interface ClassifiedOfficeFile {
  kind: OfficeKind;
  format: OfficeFormatSubkind;
  extLabel: string;
}

const DOC_EXT_MAP: Record<string, OfficeFormatSubkind> = {
  docx: 'docx',
  docm: 'docx',
  dotx: 'docx',
  dotm: 'docx',
  doc: 'doc',
  dot: 'doc',
  odt: 'odt',
  ott: 'odt',
  rtf: 'rtf',
  md: 'markdown',
  markdown: 'markdown',
  html: 'html',
  htm: 'html',
  txt: 'txt',
};

const PRES_EXT_MAP: Record<string, OfficeFormatSubkind> = {
  pptx: 'pptx',
  pptm: 'pptx',
  ppsx: 'pptx',
  ppsm: 'pptx',
  potx: 'pptx',
  potm: 'pptx',
  ppt: 'ppt',
  pps: 'ppt',
  pot: 'ppt',
  odp: 'odp',
  otp: 'odp',
};

export const ALL_WORD_EXTENSIONS = Object.keys(DOC_EXT_MAP).map((e) => `.${e}`);
export const ALL_PRESENTATION_EXTENSIONS = Object.keys(PRES_EXT_MAP).map((e) => `.${e}`);
export const ALL_OFFICE_EXTENSIONS = [
  ...ALL_WORD_EXTENSIONS,
  ...ALL_PRESENTATION_EXTENSIONS,
];

export const OFFICE_ACCEPT_ATTR = [
  ...ALL_OFFICE_EXTENSIONS,
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
  'application/rtf',
  'text/rtf',
  'text/markdown',
  'text/plain',
  'text/html',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.presentation',
].join(',');

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

export function classifyOfficeFile(filename: string): ClassifiedOfficeFile | null {
  const ext = getFileExtension(filename);
  if (!ext) return null;
  if (DOC_EXT_MAP[ext]) {
    return {
      kind: 'document',
      format: DOC_EXT_MAP[ext],
      extLabel: ext.toUpperCase(),
    };
  }
  if (PRES_EXT_MAP[ext]) {
    return {
      kind: 'presentation',
      format: PRES_EXT_MAP[ext],
      extLabel: ext.toUpperCase(),
    };
  }
  return null;
}

export function isOfficeDocumentExtension(filename: string): boolean {
  return classifyOfficeFile(filename) !== null;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Converts plain text into readable HTML paragraphs.
 */
export function plainTextToHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split('\n').map((l) => escapeHtml(l));
      return `<p style="margin:0 0 10px 0;line-height:1.55;white-space:pre-wrap;">${lines.join('<br />')}</p>`;
    })
    .join('\n');
}

function formatInlineMarkdown(raw: string): string {
  let out = escapeHtml(raw);
  out = out.replace(/`([^`]+)`/g, '<code style="background:#f1f5f9;padding:1px 5px;border-radius:4px;font-family:ui-monospace,monospace;font-size:0.9em;">$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/_([^_]+)_/g, '<em>$1</em>');
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" style="color:#2563eb;text-decoration:underline;">$1</a>');
  return out;
}

/**
 * Lightweight, safe Markdown-to-HTML renderer supporting headings, lists, blockquotes,
 * fenced code blocks, horizontal rules, and inline formatting.
 */
export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const htmlParts: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];
  let listType: 'ul' | 'ol' | null = null;

  const closeList = () => {
    if (listType) {
      htmlParts.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      closeList();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLines = [];
      } else {
        inCodeBlock = false;
        htmlParts.push(
          `<pre style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px;overflow:auto;font-family:ui-monospace,monospace;font-size:12px;line-height:1.5;margin:10px 0;"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`,
        );
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeList();
      htmlParts.push('<hr style="border:none;border-top:1px solid #cbd5e1;margin:16px 0;" />');
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const level = headingMatch[1].length;
      const sizes = [26, 21, 17, 15, 13.5, 12.5];
      const sz = sizes[level - 1] ?? 13;
      htmlParts.push(
        `<h${level} style="font-size:${sz}px;font-weight:700;margin:16px 0 8px 0;line-height:1.3;color:#0f172a;">${formatInlineMarkdown(headingMatch[2])}</h${level}>`,
      );
      continue;
    }

    const quoteMatch = trimmed.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      closeList();
      htmlParts.push(
        `<blockquote style="border-left:3px solid #94a3b8;padding:4px 12px;margin:8px 0;color:#475569;">${formatInlineMarkdown(quoteMatch[1])}</blockquote>`,
      );
      continue;
    }

    const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (ulMatch) {
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        htmlParts.push('<ul style="margin:6px 0 10px 22px;list-style:disc;">');
      }
      htmlParts.push(`<li style="margin:3px 0;line-height:1.5;">${formatInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        htmlParts.push('<ol style="margin:6px 0 10px 22px;list-style:decimal;">');
      }
      htmlParts.push(`<li style="margin:3px 0;line-height:1.5;">${formatInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    closeList();
    htmlParts.push(
      `<p style="margin:0 0 10px 0;line-height:1.6;">${formatInlineMarkdown(trimmed)}</p>`,
    );
  }

  closeList();
  if (inCodeBlock && codeLines.length > 0) {
    htmlParts.push(
      `<pre style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px;font-family:ui-monospace,monospace;font-size:12px;"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`,
    );
  }

  return htmlParts.join('\n');
}

const SKIP_RTF_DESTINATIONS = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'object',
  'fldinst',
  'header',
  'footer',
  'headerl',
  'headerr',
  'headerf',
  'footerl',
  'footerr',
  'footerf',
  'xmlopen',
  'datastore',
  'themedata',
  'colorschememapping',
  'latentstyles',
  'listtable',
  'listoverridetable',
  'rsidtbl',
  'generator',
]);

/**
 * Pure-TS Rich Text Format (RTF) to clean HTML converter supporting bold, italic,
 * underline, font sizes, paragraphs, tabs, hex escapes, and Unicode escapes.
 */
export function rtfToHtml(rtf: string): string {
  interface RtfState {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    fontSizePt: number;
    skip: boolean;
    ucSkipCount: number;
  }

  const stack: RtfState[] = [];
  let state: RtfState = {
    bold: false,
    italic: false,
    underline: false,
    fontSizePt: 12,
    skip: false,
    ucSkipCount: 1,
  };

  const paragraphs: string[] = [];
  let currentRuns: string[] = [];
  let skipChars = 0;

  const pushText = (text: string) => {
    if (!text || state.skip) return;
    const styles: string[] = [];
    if (state.fontSizePt !== 12) styles.push(`font-size:${state.fontSizePt}pt`);
    if (state.bold) styles.push('font-weight:700');
    if (state.italic) styles.push('font-style:italic');
    if (state.underline) styles.push('text-decoration:underline');
    const escaped = escapeHtml(text);
    if (styles.length > 0) {
      currentRuns.push(`<span style="${styles.join(';')}">${escaped}</span>`);
    } else {
      currentRuns.push(escaped);
    }
  };

  const flushParagraph = () => {
    const content = currentRuns.join('');
    paragraphs.push(
      content
        ? `<p style="margin:0 0 8px 0;line-height:1.55;">${content}</p>`
        : '<p style="margin:0 0 8px 0;line-height:1.55;">&nbsp;</p>',
    );
    currentRuns = [];
  };

  let i = 0;
  const len = rtf.length;
  while (i < len) {
    const ch = rtf[i];

    if (ch === '{') {
      stack.push({ ...state });
      i += 1;
      continue;
    }

    if (ch === '}') {
      state = stack.pop() ?? state;
      skipChars = 0;
      i += 1;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }

    if (ch === '\\') {
      i += 1;
      if (i >= len) break;
      const next = rtf[i];

      // Ignorable destination marker \*
      if (next === '*') {
        state.skip = true;
        i += 1;
        continue;
      }

      // Escaped literal characters
      if (next === '\\' || next === '{' || next === '}') {
        if (skipChars > 0) skipChars -= 1;
        else pushText(next);
        i += 1;
        continue;
      }

      if (next === '~') {
        pushText('\u00A0');
        i += 1;
        continue;
      }

      if (next === '-' || next === '_') {
        pushText('-');
        i += 1;
        continue;
      }

      // Hex escape \'hh
      if (next === "'") {
        const hex = rtf.slice(i + 1, i + 3);
        i += 3;
        if (skipChars > 0) {
          skipChars -= 1;
        } else if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          const code = parseInt(hex, 16);
          pushText(String.fromCharCode(code));
        }
        continue;
      }

      // Control word
      const wordMatch = rtf.slice(i).match(/^([a-zA-Z]+)(-?\d+)? ?/);
      if (!wordMatch) {
        i += 1;
        continue;
      }

      const word = wordMatch[1];
      const paramStr = wordMatch[2];
      const param = paramStr !== undefined ? Number(paramStr) : undefined;
      i += wordMatch[0].length;

      if (SKIP_RTF_DESTINATIONS.has(word)) {
        state.skip = true;
        continue;
      }

      if (state.skip) continue;

      if (word === 'par' || word === 'line') {
        if (word === 'par') flushParagraph();
        else currentRuns.push('<br />');
      } else if (word === 'tab') {
        pushText('    ');
      } else if (word === 'b') {
        state.bold = param !== 0;
      } else if (word === 'i') {
        state.italic = param !== 0;
      } else if (word === 'ul') {
        state.underline = param !== 0;
      } else if (word === 'ulnone') {
        state.underline = false;
      } else if (word === 'fs' && param !== undefined && param > 0) {
        state.fontSizePt = Math.max(8, Math.min(72, Math.round(param / 2)));
      } else if (word === 'pard' || word === 'plain') {
        state.bold = false;
        state.italic = false;
        state.underline = false;
        state.fontSizePt = 12;
      } else if (word === 'uc' && param !== undefined) {
        state.ucSkipCount = Math.max(0, param);
      } else if (word === 'u' && param !== undefined) {
        const codePoint = param < 0 ? param + 65536 : param;
        pushText(String.fromCharCode(codePoint));
        skipChars = state.ucSkipCount;
      }
      continue;
    }

    if (skipChars > 0) {
      skipChars -= 1;
      i += 1;
      continue;
    }

    // Read contiguous plain text run
    let end = i + 1;
    while (
      end < len &&
      rtf[end] !== '{' &&
      rtf[end] !== '}' &&
      rtf[end] !== '\\' &&
      rtf[end] !== '\r' &&
      rtf[end] !== '\n'
    ) {
      end += 1;
    }
    pushText(rtf.slice(i, end));
    i = end;
  }

  if (currentRuns.length > 0) {
    flushParagraph();
  }

  return paragraphs.join('\n') || '<p style="margin:0;">(Empty RTF document)</p>';
}

/**
 * Parses an OpenDocument length string (e.g. "12.5cm", "4in", "150mm", "360pt")
 * into CSS pixels at 96 DPI.
 */
export function parseOdfLengthToPx(raw: string | null | undefined, fallbackPx = 0): number {
  if (!raw) return fallbackPx;
  const match = raw.trim().match(/^(-?\d+(?:\.\d+)?)\s*(cm|mm|in|pt|px)?$/i);
  if (!match) return fallbackPx;
  const value = Number(match[1]);
  const unit = (match[2] || 'cm').toLowerCase();
  switch (unit) {
    case 'in':
      return value * 96;
    case 'cm':
      return (value / 2.54) * 96;
    case 'mm':
      return (value / 25.4) * 96;
    case 'pt':
      return (value / 72) * 96;
    case 'px':
      return value;
    default:
      return fallbackPx;
  }
}
