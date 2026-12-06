import { describe, expect, it } from 'vitest';
import { formatPageImageFilename } from '../pdfToImagesCore';
import {
  buildExtractedMarkdown,
  buildExtractedPlainText,
  reconstructPageText,
} from '../textExtractCore';

describe('formatPageImageFilename', () => {
  it('formats zero-padded filenames across image formats', () => {
    expect(formatPageImageFilename('doc.pdf', 1, 5, 'image/png')).toBe('doc-page-01.png');
    expect(formatPageImageFilename('doc.pdf', 2, 12, 'image/jpeg')).toBe('doc-page-02.jpg');
    expect(formatPageImageFilename('doc.pdf', 12, 12, 'image/webp')).toBe('doc-page-12.webp');
  });

  it('scales zero-padding width for 100+ and 1000+ page documents', () => {
    expect(formatPageImageFilename('manual.pdf', 7, 120, 'image/png')).toBe('manual-page-007.png');
    expect(formatPageImageFilename('manual.pdf', 42, 1000, 'image/jpeg')).toBe(
      'manual-page-0042.jpg',
    );
  });

  it('sanitizes invalid characters and handles edge-case inputs', () => {
    expect(formatPageImageFilename('Q1: Report/2026.PDF', 3, 9, 'image/png')).toBe(
      'Q1- Report-2026-page-03.png',
    );
    expect(formatPageImageFilename('notes', 1, 1, 'image/webp')).toBe('notes-page-01.webp');
    expect(formatPageImageFilename('   ', 1, 1, 'image/png')).toBe('document-page-01.png');
    expect(formatPageImageFilename('.pdf', 0, 0, 'image/png')).toBe('document-page-01.png');
  });
});

describe('buildExtractedPlainText', () => {
  it('returns an empty string for empty page lists', () => {
    expect(buildExtractedPlainText([])).toBe('');
  });

  it('returns trimmed text directly for a single page', () => {
    expect(
      buildExtractedPlainText([{ pageNumber: 1, text: '  Hello LocalDoc  ', charCount: 13 }]),
    ).toBe('Hello LocalDoc');
    expect(buildExtractedPlainText([{ pageNumber: 1, text: '   ', charCount: 0 }])).toBe('');
  });

  it('adds page headers for multi-page documents and marks empty pages', () => {
    const out = buildExtractedPlainText([
      { pageNumber: 1, text: 'First page body', charCount: 13 },
      { pageNumber: 2, text: '   ', charCount: 0 },
      { pageNumber: 3, text: 'Third page body', charCount: 13 },
    ]);

    expect(out).toBe(
      [
        '--- Page 1 ---\nFirst page body',
        '--- Page 2 ---\n[No extractable text]',
        '--- Page 3 ---\nThird page body',
      ].join('\n\n'),
    );
  });
});

describe('buildExtractedMarkdown', () => {
  it('returns an empty string when there are no pages', () => {
    expect(buildExtractedMarkdown([], 'report.pdf')).toBe('');
  });

  it('formats title and per-page markdown sections cleanly', () => {
    const md = buildExtractedMarkdown(
      [
        { pageNumber: 1, text: 'Executive Summary', charCount: 16 },
        { pageNumber: 2, text: '', charCount: 0 },
      ],
      'Annual Report.PDF',
    );

    expect(md).toBe(
      [
        '# Annual Report',
        '## Page 1\n\nExecutive Summary',
        '## Page 2\n\n_No extractable text on this page._',
      ].join('\n\n'),
    );
  });

  it('falls back to a default heading when filename is blank', () => {
    const md = buildExtractedMarkdown(
      [{ pageNumber: 1, text: 'Sample', charCount: 6 }],
      '   ',
    );
    expect(md).toBe('# Extracted Document\n\n## Page 1\n\nSample');
  });
});

describe('reconstructPageText', () => {
  it('returns empty string for empty or marked-content-only items', () => {
    expect(reconstructPageText([])).toBe('');
    expect(reconstructPageText([{ type: 'beginMarkedContent' }, { type: 'endMarkedContent' }])).toBe(
      '',
    );
  });

  it('joins adjacent glyph chunks without extra spaces and separates spaced words', () => {
    const text = reconstructPageText([
      { str: 'Loc', transform: [1, 0, 0, 1, 10, 700], width: 18, height: 12, hasEOL: false },
      { str: 'alDoc', transform: [1, 0, 0, 1, 28, 700], width: 30, height: 12, hasEOL: false },
      { str: 'PDF', transform: [1, 0, 0, 1, 64, 700], width: 20, height: 12, hasEOL: true },
    ]);
    expect(text).toBe('LocalDoc PDF');
  });

  it('detects line breaks and paragraph breaks from Y coordinates and hasEOL', () => {
    const text = reconstructPageText([
      { str: 'Line one', transform: [1, 0, 0, 1, 40, 700], width: 45, height: 12, hasEOL: false },
      { str: 'Line two', transform: [1, 0, 0, 1, 40, 686], width: 45, height: 12, hasEOL: true },
      { str: 'New paragraph', transform: [1, 0, 0, 1, 40, 656], width: 70, height: 12, hasEOL: false },
    ]);
    expect(text).toBe('Line one\nLine two\n\nNew paragraph');
  });
});
