import { describe, expect, it } from 'vitest';
import {
  classifyOfficeFile,
  markdownToHtml,
  parseOdfLengthToPx,
  plainTextToHtml,
  rtfToHtml,
} from '../officeFormatsCore';

describe('classifyOfficeFile', () => {
  it('classifies all Word & document formats as document', () => {
    for (const name of [
      'report.docx',
      'macro.docm',
      'template.dotx',
      'legacy.doc',
      'legacy.dot',
      'writer.odt',
      'notes.rtf',
      'readme.md',
      'guide.markdown',
      'page.html',
      'plain.txt',
    ]) {
      expect(classifyOfficeFile(name)?.kind).toBe('document');
    }
  });

  it('classifies all Presentation formats as presentation', () => {
    for (const name of [
      'deck.pptx',
      'macro.pptm',
      'show.ppsx',
      'template.potx',
      'legacy.ppt',
      'show.pps',
      'impress.odp',
      'template.otp',
    ]) {
      expect(classifyOfficeFile(name)?.kind).toBe('presentation');
    }
  });

  it('returns null for unrelated extensions', () => {
    expect(classifyOfficeFile('photo.png')).toBeNull();
    expect(classifyOfficeFile('sheet.pdf')).toBeNull();
  });
});

describe('document text/markup converters', () => {
  it('converts RTF formatting and skips font tables', () => {
    const sample =
      '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}Hello \\b Bold\\b0  and \\i Italic\\i0\\par Second line}';
    const html = rtfToHtml(sample);
    expect(html).not.toContain('Arial');
    expect(html).toContain('font-weight:700');
    expect(html).toContain('Bold');
    expect(html).toContain('font-style:italic');
    expect(html).toContain('Second line');
  });

  it('converts Markdown safely and escapes raw HTML tags', () => {
    const html = markdownToHtml('# Title\n\n- **Item** <script>alert(1)</script>');
    expect(html).toContain('<h1');
    expect(html).toContain('<strong>Item</strong>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('converts plain text into escaped paragraphs', () => {
    const html = plainTextToHtml('Line 1\nLine 2\n\nPara 2 <tag>');
    expect(html).toContain('Line 1<br />Line 2');
    expect(html).toContain('&lt;tag&gt;');
  });

  it('parses OpenDocument unit lengths accurately', () => {
    expect(parseOdfLengthToPx('1in')).toBeCloseTo(96, 1);
    expect(parseOdfLengthToPx('2.54cm')).toBeCloseTo(96, 1);
    expect(parseOdfLengthToPx('72pt')).toBeCloseTo(96, 1);
  });
});
