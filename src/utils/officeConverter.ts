import { renderAsync } from 'docx-preview';
import html2canvas from 'html2canvas';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import {
  classifyOfficeFile,
  escapeHtml,
  markdownToHtml,
  parseOdfLengthToPx,
  plainTextToHtml,
  rtfToHtml,
} from './officeFormatsCore';

export * from './officeFormatsCore';

export interface PptxTextRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fontSizePt: number;
  color: string;
}

export interface PptxParagraph {
  align: 'left' | 'center' | 'right' | 'justify';
  bullet?: string;
  runs: PptxTextRun[];
}

export interface PptxShapeElement {
  kind: 'shape';
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  fillColor: string | null;
  strokeColor: string | null;
  strokeWidthPx: number;
  borderRadiusPct: number;
  verticalAlign: 'top' | 'middle' | 'bottom';
  paragraphs: PptxParagraph[];
}

export interface PptxImageElement {
  kind: 'image';
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  dataUrl: string;
}

export interface PptxTableCell {
  text: string;
  fillColor: string | null;
  bold: boolean;
  color: string;
}

export interface PptxTableElement {
  kind: 'table';
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  rows: PptxTableCell[][];
}

export type PptxElement = PptxShapeElement | PptxImageElement | PptxTableElement;

export interface PptxSlideData {
  index: number;
  backgroundColor: string;
  backgroundGradient: string | null;
  elements: PptxElement[];
}

export interface ParsedPptxDeck {
  slideWidthEmu: number;
  slideHeightEmu: number;
  aspectRatio: number;
  slides: PptxSlideData[];
}

const DEFAULT_THEME_COLORS: Record<string, string> = {
  dk1: '#111827',
  tx1: '#111827',
  lt1: '#ffffff',
  bg1: '#ffffff',
  dk2: '#1f2937',
  tx2: '#374151',
  lt2: '#f3f4f6',
  bg2: '#f3f4f6',
  accent1: '#2563eb',
  accent2: '#dc2626',
  accent3: '#16a34a',
  accent4: '#9333ea',
  accent5: '#0891b2',
  accent6: '#ea580c',
  hlink: '#2563eb',
};

function getElementsByLocalName(parent: Element | Document, localName: string): Element[] {
  const result: Element[] = [];
  const all = parent.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el.localName === localName) {
      result.push(el);
    }
  }
  return result;
}

function getDirectChildrenByLocalName(parent: Element, localName: string): Element[] {
  const result: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) {
      result.push(child);
    }
  }
  return result;
}

function findFirstByLocalName(parent: Element | Document, localName: string): Element | null {
  const all = parent.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) return all[i];
  }
  return null;
}

function parseColorFromFill(
  fillParent: Element | null,
  themeColors: Record<string, string>,
): string | null {
  if (!fillParent) return null;
  if (findFirstByLocalName(fillParent, 'noFill')) return null;

  const solidFill =
    fillParent.localName === 'solidFill'
      ? fillParent
      : findFirstByLocalName(fillParent, 'solidFill');
  if (!solidFill) return null;

  const srgb = findFirstByLocalName(solidFill, 'srgbClr');
  if (srgb) {
    const val = srgb.getAttribute('val');
    if (val) return `#${val}`;
  }

  const scheme = findFirstByLocalName(solidFill, 'schemeClr');
  if (scheme) {
    const val = scheme.getAttribute('val');
    if (val && themeColors[val]) return themeColors[val];
  }

  return null;
}

function parseThemeColors(xmlText: string | null): Record<string, string> {
  const colors = { ...DEFAULT_THEME_COLORS };
  if (!xmlText) return colors;

  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const clrScheme = findFirstByLocalName(doc, 'clrScheme');
  if (!clrScheme) return colors;

  for (let i = 0; i < clrScheme.children.length; i++) {
    const node = clrScheme.children[i];
    const key = node.localName;
    const srgb = findFirstByLocalName(node, 'srgbClr');
    const sysClr = findFirstByLocalName(node, 'sysClr');
    const hex = srgb?.getAttribute('val') || sysClr?.getAttribute('lastClr');
    if (hex) {
      colors[key] = `#${hex}`;
    }
  }
  colors.tx1 = colors.dk1;
  colors.bg1 = colors.lt1;
  colors.tx2 = colors.dk2;
  colors.bg2 = colors.lt2;
  return colors;
}

function resolveRelativeZipPath(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (baseDir ? `${baseDir}/${target}` : target).split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

function guessMimeFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/png';
}

function parsePlaceholderFallbackBox(
  phType: string | null,
  slideW: number,
  slideH: number,
): { x: number; y: number; w: number; h: number } | null {
  if (!phType) return null;
  if (phType === 'ctrTitle' || phType === 'title') {
    return {
      x: slideW * 0.08,
      y: phType === 'ctrTitle' ? slideH * 0.28 : slideH * 0.06,
      w: slideW * 0.84,
      h: slideH * 0.18,
    };
  }
  if (phType === 'subTitle') {
    return {
      x: slideW * 0.12,
      y: slideH * 0.5,
      w: slideW * 0.76,
      h: slideH * 0.2,
    };
  }
  if (phType === 'body' || phType === 'obj') {
    return {
      x: slideW * 0.08,
      y: slideH * 0.26,
      w: slideW * 0.84,
      h: slideH * 0.64,
    };
  }
  return null;
}

function parseParagraphs(
  txBody: Element | null,
  themeColors: Record<string, string>,
  defaultFontSizePt: number,
): PptxParagraph[] {
  if (!txBody) return [];
  const pNodes = getDirectChildrenByLocalName(txBody, 'p');
  const paragraphs: PptxParagraph[] = [];

  for (const pNode of pNodes) {
    const pPr = getDirectChildrenByLocalName(pNode, 'pPr')[0] ?? null;
    const algnAttr = pPr?.getAttribute('algn');
    const align: PptxParagraph['align'] =
      algnAttr === 'ctr'
        ? 'center'
        : algnAttr === 'r'
          ? 'right'
          : algnAttr === 'just'
            ? 'justify'
            : 'left';

    let bullet: string | undefined;
    if (pPr) {
      const buChar = findFirstByLocalName(pPr, 'buChar');
      const buAutoNum = findFirstByLocalName(pPr, 'buAutoNum');
      if (buChar) bullet = buChar.getAttribute('char') || '•';
      else if (buAutoNum) bullet = '•';
    }

    const runs: PptxTextRun[] = [];
    for (let i = 0; i < pNode.children.length; i++) {
      const child = pNode.children[i];
      if (child.localName === 'r') {
        const rPr = getDirectChildrenByLocalName(child, 'rPr')[0] ?? null;
        const tNode = getDirectChildrenByLocalName(child, 't')[0] ?? null;
        const text = tNode?.textContent ?? '';
        if (!text) continue;

        const szAttr = rPr?.getAttribute('sz');
        const fontSizePt = szAttr ? Math.max(8, Number(szAttr) / 100) : defaultFontSizePt;
        const bold = rPr?.getAttribute('b') === '1';
        const italic = rPr?.getAttribute('i') === '1';
        const uAttr = rPr?.getAttribute('u');
        const underline = Boolean(uAttr && uAttr !== 'none');
        const color =
          parseColorFromFill(rPr, themeColors) ?? themeColors.dk1 ?? '#111827';

        runs.push({ text, bold, italic, underline, fontSizePt, color });
      } else if (child.localName === 'br') {
        runs.push({
          text: '\n',
          bold: false,
          italic: false,
          underline: false,
          fontSizePt: defaultFontSizePt,
          color: themeColors.dk1 ?? '#111827',
        });
      }
    }

    paragraphs.push({ align, bullet, runs });
  }

  return paragraphs;
}

export async function parsePptxFile(file: File): Promise<ParsedPptxDeck> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const presXmlText = await zip.file('ppt/presentation.xml')?.async('text');
  if (!presXmlText) {
    throw new Error('Invalid PPTX file: missing ppt/presentation.xml');
  }

  const presDoc = new DOMParser().parseFromString(presXmlText, 'application/xml');
  const sldSz = findFirstByLocalName(presDoc, 'sldSz');
  const slideW = Number(sldSz?.getAttribute('cx')) || 12192000;
  const slideH = Number(sldSz?.getAttribute('cy')) || 6858000;

  const themeXmlText = (await zip.file('ppt/theme/theme1.xml')?.async('text')) ?? null;
  const themeColors = parseThemeColors(themeXmlText);

  const presRelsText = await zip.file('ppt/_rels/presentation.xml.rels')?.async('text');
  const presRelsMap = new Map<string, string>();
  if (presRelsText) {
    const relDoc = new DOMParser().parseFromString(presRelsText, 'application/xml');
    for (const rel of getElementsByLocalName(relDoc, 'Relationship')) {
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (id && target) {
        presRelsMap.set(id, resolveRelativeZipPath('ppt', target));
      }
    }
  }

  const slidePaths: string[] = [];
  for (const sldId of getElementsByLocalName(presDoc, 'sldId')) {
    const rId = sldId.getAttribute('r:id') || sldId.getAttribute('id');
    if (rId && presRelsMap.has(rId)) {
      slidePaths.push(presRelsMap.get(rId)!);
    }
  }

  if (slidePaths.length === 0) {
    // Fallback: sort slideN.xml numerically
    const found = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        return na - nb;
      });
    slidePaths.push(...found);
  }

  const mediaCache = new Map<string, string>();
  const slides: PptxSlideData[] = [];

  for (let sIdx = 0; sIdx < slidePaths.length; sIdx++) {
    const slidePath = slidePaths[sIdx];
    const slideXml = await zip.file(slidePath)?.async('text');
    if (!slideXml) continue;

    const slideDoc = new DOMParser().parseFromString(slideXml, 'application/xml');
    const slideDir = slidePath.slice(0, slidePath.lastIndexOf('/'));
    const slideFileName = slidePath.slice(slidePath.lastIndexOf('/') + 1);
    const relsPath = `${slideDir}/_rels/${slideFileName}.rels`;

    const slideRels = new Map<string, string>();
    const relsXml = await zip.file(relsPath)?.async('text');
    if (relsXml) {
      const relDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
      for (const rel of getElementsByLocalName(relDoc, 'Relationship')) {
        const id = rel.getAttribute('Id');
        const target = rel.getAttribute('Target');
        if (id && target) {
          slideRels.set(id, resolveRelativeZipPath(slideDir, target));
        }
      }
    }

    // Background
    let backgroundColor = '#ffffff';
    let backgroundGradient: string | null = null;
    const bgPr = findFirstByLocalName(slideDoc, 'bgPr');
    if (bgPr) {
      const solidBg = parseColorFromFill(bgPr, themeColors);
      if (solidBg) {
        backgroundColor = solidBg;
      } else {
        const gradFill = findFirstByLocalName(bgPr, 'gradFill');
        if (gradFill) {
          const stops = getElementsByLocalName(gradFill, 'gs')
            .map((gs) => parseColorFromFill(gs, themeColors))
            .filter((c): c is string => Boolean(c));
          if (stops.length >= 2) {
            backgroundGradient = `linear-gradient(135deg, ${stops.join(', ')})`;
          } else if (stops.length === 1) {
            backgroundColor = stops[0];
          }
        }
      }
    }

    const elements: PptxElement[] = [];
    const spTree = findFirstByLocalName(slideDoc, 'spTree');
    if (spTree) {
      for (let i = 0; i < spTree.children.length; i++) {
        const node = spTree.children[i];

        if (node.localName === 'pic') {
          const xfrm = findFirstByLocalName(node, 'xfrm');
          const off = xfrm ? findFirstByLocalName(xfrm, 'off') : null;
          const ext = xfrm ? findFirstByLocalName(xfrm, 'ext') : null;
          const blip = findFirstByLocalName(node, 'blip');
          const embedId = blip?.getAttribute('r:embed') || blip?.getAttribute('embed');
          if (!off || !ext || !embedId) continue;

          const mediaPath = slideRels.get(embedId);
          if (!mediaPath) continue;

          let dataUrl = mediaCache.get(mediaPath);
          if (!dataUrl) {
            const mediaFile = zip.file(mediaPath);
            if (!mediaFile) continue;
            const base64 = await mediaFile.async('base64');
            dataUrl = `data:${guessMimeFromPath(mediaPath)};base64,${base64}`;
            mediaCache.set(mediaPath, dataUrl);
          }

          const x = Number(off.getAttribute('x')) || 0;
          const y = Number(off.getAttribute('y')) || 0;
          const w = Number(ext.getAttribute('cx')) || 0;
          const h = Number(ext.getAttribute('cy')) || 0;

          elements.push({
            kind: 'image',
            xPct: (x / slideW) * 100,
            yPct: (y / slideH) * 100,
            wPct: (w / slideW) * 100,
            hPct: (h / slideH) * 100,
            dataUrl,
          });
        } else if (node.localName === 'sp') {
          const spPr = getDirectChildrenByLocalName(node, 'spPr')[0] ?? null;
          const xfrm = spPr ? findFirstByLocalName(spPr, 'xfrm') : null;
          const off = xfrm ? findFirstByLocalName(xfrm, 'off') : null;
          const ext = xfrm ? findFirstByLocalName(xfrm, 'ext') : null;

          const phNode = findFirstByLocalName(node, 'ph');
          const phType = phNode?.getAttribute('type') ?? null;

          let box: { x: number; y: number; w: number; h: number } | null = null;
          if (off && ext) {
            box = {
              x: Number(off.getAttribute('x')) || 0,
              y: Number(off.getAttribute('y')) || 0,
              w: Number(ext.getAttribute('cx')) || 0,
              h: Number(ext.getAttribute('cy')) || 0,
            };
          } else {
            box = parsePlaceholderFallbackBox(phType, slideW, slideH);
          }
          if (!box || box.w <= 0 || box.h <= 0) continue;

          const prstGeom = spPr ? findFirstByLocalName(spPr, 'prstGeom') : null;
          const geomType = prstGeom?.getAttribute('prst');
          const borderRadiusPct =
            geomType === 'ellipse' ? 50 : geomType === 'roundRect' ? 6 : 0;

          // Direct fill color on spPr (avoid capturing ln's solidFill)
          let fillColor: string | null = null;
          let strokeColor: string | null = null;
          let strokeWidthPx = 0;

          if (spPr) {
            for (let c = 0; c < spPr.children.length; c++) {
              const spChild = spPr.children[c];
              if (spChild.localName === 'solidFill') {
                fillColor = parseColorFromFill(spChild, themeColors);
              } else if (spChild.localName === 'ln') {
                strokeColor = parseColorFromFill(spChild, themeColors);
                const wEmu = Number(spChild.getAttribute('w')) || 12700;
                if (strokeColor) {
                  strokeWidthPx = Math.max(1, Math.round(wEmu / 12700));
                }
              }
            }
          }

          const txBody = getDirectChildrenByLocalName(node, 'txBody')[0] ?? null;
          const bodyPr = txBody ? getDirectChildrenByLocalName(txBody, 'bodyPr')[0] : null;
          const anchor = bodyPr?.getAttribute('anchor');
          const verticalAlign: PptxShapeElement['verticalAlign'] =
            anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top';

          const defaultPt =
            phType === 'ctrTitle'
              ? 36
              : phType === 'title'
                ? 28
                : phType === 'subTitle'
                  ? 18
                  : 15;
          const paragraphs = parseParagraphs(txBody, themeColors, defaultPt);

          if (!fillColor && !strokeColor && paragraphs.every((p) => p.runs.length === 0)) {
            continue;
          }

          elements.push({
            kind: 'shape',
            xPct: (box.x / slideW) * 100,
            yPct: (box.y / slideH) * 100,
            wPct: (box.w / slideW) * 100,
            hPct: (box.h / slideH) * 100,
            fillColor,
            strokeColor,
            strokeWidthPx,
            borderRadiusPct,
            verticalAlign,
            paragraphs,
          });
        } else if (node.localName === 'graphicFrame') {
          const xfrm = findFirstByLocalName(node, 'xfrm');
          const off = xfrm ? findFirstByLocalName(xfrm, 'off') : null;
          const ext = xfrm ? findFirstByLocalName(xfrm, 'ext') : null;
          const tbl = findFirstByLocalName(node, 'tbl');
          if (!off || !ext || !tbl) continue;

          const x = Number(off.getAttribute('x')) || 0;
          const y = Number(off.getAttribute('y')) || 0;
          const w = Number(ext.getAttribute('cx')) || 0;
          const h = Number(ext.getAttribute('cy')) || 0;

          const rows: PptxTableCell[][] = [];
          for (const tr of getDirectChildrenByLocalName(tbl, 'tr')) {
            const cells: PptxTableCell[] = [];
            for (const tc of getDirectChildrenByLocalName(tr, 'tc')) {
              const tcPr = getDirectChildrenByLocalName(tc, 'tcPr')[0] ?? null;
              const cellFill = parseColorFromFill(tcPr, themeColors);
              const txBody = getDirectChildrenByLocalName(tc, 'txBody')[0] ?? null;
              const paragraphs = parseParagraphs(txBody, themeColors, 12);
              const text = paragraphs
                .map((p) => p.runs.map((r) => r.text).join(''))
                .join('\n')
                .trim();
              const firstRun = paragraphs[0]?.runs[0];
              cells.push({
                text,
                fillColor: cellFill,
                bold: firstRun?.bold ?? false,
                color: firstRun?.color ?? '#111827',
              });
            }
            if (cells.length > 0) rows.push(cells);
          }

          if (rows.length > 0) {
            elements.push({
              kind: 'table',
              xPct: (x / slideW) * 100,
              yPct: (y / slideH) * 100,
              wPct: (w / slideW) * 100,
              hPct: (h / slideH) * 100,
              rows,
            });
          }
        }
      }
    }

    slides.push({
      index: sIdx + 1,
      backgroundColor,
      backgroundGradient,
      elements,
    });
  }

  return {
    slideWidthEmu: slideW,
    slideHeightEmu: slideH,
    aspectRatio: slideW / slideH,
    slides,
  };
}

export type ParsedPresentationDeck =
  | {
      mode: 'elements';
      aspectRatio: number;
      slides: PptxSlideData[];
    }
  | {
      mode: 'svg';
      aspectRatio: number;
      svgSlides: string[];
    };

function sanitizeUserHtml(rawHtml: string): string {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  doc
    .querySelectorAll('script, iframe, object, embed, link[rel="import"], meta')
    .forEach((el) => el.remove());

  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || val.startsWith('javascript:')) {
        el.removeAttribute(attr.name);
      }
    }
  });

  const bodyHtml = doc.body?.innerHTML || '';
  const headStyles = Array.from(doc.head?.querySelectorAll('style') ?? [])
    .map((s) => `<style data-office-export-style="true">${s.textContent || ''}</style>`)
    .join('\n');
  return `${headStyles}${bodyHtml}`;
}

function mountStyledDocumentSections(
  bodyContainer: HTMLElement,
  styleContainer: HTMLElement,
  pagesHtml: string[],
  extraCss = '',
): void {
  const baseCss = `
    .localdoc-docx-wrapper {
      background: transparent;
      padding: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 20px;
    }
    section.localdoc-docx {
      width: 794px;
      min-height: 1123px;
      background: #ffffff;
      color: #111827;
      padding: 64px 68px;
      box-sizing: border-box;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.12);
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 14px;
      line-height: 1.6;
      overflow-wrap: break-word;
    }
    section.localdoc-docx img {
      max-width: 100%;
      height: auto;
    }
    section.localdoc-docx table {
      border-collapse: collapse;
      width: 100%;
      margin: 12px 0;
    }
    section.localdoc-docx th,
    section.localdoc-docx td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      text-align: left;
    }
    ${extraCss}
  `;

  styleContainer.innerHTML = `<style data-office-export-style="true">${baseCss}</style>`;
  const wrapper = document.createElement('div');
  wrapper.className = 'localdoc-docx-wrapper';

  for (const html of pagesHtml) {
    const section = document.createElement('section');
    section.className = 'localdoc-docx';
    section.innerHTML = html;
    wrapper.appendChild(section);
  }
  bodyContainer.innerHTML = '';
  bodyContainer.appendChild(wrapper);
}

async function renderOdtIntoElement(
  file: File,
  bodyContainer: HTMLElement,
  styleContainer: HTMLElement,
): Promise<void> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const contentXml = await zip.file('content.xml')?.async('text');
  if (!contentXml) {
    throw new Error('Invalid ODT file: missing content.xml');
  }

  const doc = new DOMParser().parseFromString(contentXml, 'application/xml');
  const mediaCache = new Map<string, string>();

  const loadMediaDataUrl = async (href: string): Promise<string | null> => {
    const cleanPath = href.replace(/^\.?\//, '');
    if (mediaCache.has(cleanPath)) return mediaCache.get(cleanPath)!;
    const entry = zip.file(cleanPath);
    if (!entry) return null;
    const b64 = await entry.async('base64');
    const url = `data:${guessMimeFromPath(cleanPath)};base64,${b64}`;
    mediaCache.set(cleanPath, url);
    return url;
  };

  // Collect automatic text styles (bold/italic/underline/font-size)
  const autoStyles = new Map<string, { bold?: boolean; italic?: boolean; underline?: boolean }>();
  for (const styleEl of getElementsByLocalName(doc, 'style')) {
    const name = styleEl.getAttribute('style:name');
    if (!name) continue;
    const textProps = findFirstByLocalName(styleEl, 'text-properties');
    if (!textProps) continue;
    autoStyles.set(name, {
      bold: textProps.getAttribute('fo:font-weight') === 'bold',
      italic: textProps.getAttribute('fo:font-style') === 'italic',
      underline:
        Boolean(textProps.getAttribute('style:text-underline-style')) &&
        textProps.getAttribute('style:text-underline-style') !== 'none',
    });
  }

  const renderInlineNodes = async (node: Element): Promise<string> => {
    const chunks: string[] = [];
    for (let i = 0; i < node.childNodes.length; i++) {
      const child = node.childNodes[i];
      if (child.nodeType === Node.TEXT_NODE) {
        chunks.push(escapeHtml(child.textContent || ''));
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as Element;
        if (el.localName === 's') {
          const count = Math.max(1, Number(el.getAttribute('text:c')) || 1);
          chunks.push('&nbsp;'.repeat(count));
        } else if (el.localName === 'tab') {
          chunks.push('&nbsp;&nbsp;&nbsp;&nbsp;');
        } else if (el.localName === 'line-break') {
          chunks.push('<br />');
        } else if (el.localName === 'span') {
          const stName = el.getAttribute('text:style-name') || '';
          const st = autoStyles.get(stName);
          const inner = await renderInlineNodes(el);
          const css: string[] = [];
          if (st?.bold) css.push('font-weight:700');
          if (st?.italic) css.push('font-style:italic');
          if (st?.underline) css.push('text-decoration:underline');
          chunks.push(css.length ? `<span style="${css.join(';')}">${inner}</span>` : inner);
        } else if (el.localName === 'a') {
          const inner = await renderInlineNodes(el);
          const href = el.getAttribute('xlink:href') || '#';
          chunks.push(`<a href="${escapeHtml(href)}" style="color:#2563eb;text-decoration:underline;">${inner}</a>`);
        } else if (el.localName === 'frame') {
          const imgEl = findFirstByLocalName(el, 'image');
          const href = imgEl?.getAttribute('xlink:href');
          if (href) {
            const dataUrl = await loadMediaDataUrl(href);
            if (dataUrl) {
              chunks.push(`<img src="${dataUrl}" alt="" style="max-width:100%;margin:8px 0;display:block;" />`);
            }
          }
        } else {
          chunks.push(await renderInlineNodes(el));
        }
      }
    }
    return chunks.join('');
  };

  const officeText = findFirstByLocalName(doc, 'text');
  const htmlBlocks: string[] = [];
  if (officeText) {
    for (let i = 0; i < officeText.children.length; i++) {
      const child = officeText.children[i];
      if (child.localName === 'h') {
        const level = Math.min(6, Math.max(1, Number(child.getAttribute('text:outline-level')) || 1));
        const sizes = [24, 20, 17, 15, 14, 13];
        const inner = await renderInlineNodes(child);
        htmlBlocks.push(`<h${level} style="font-size:${sizes[level - 1]}px;font-weight:700;margin:14px 0 8px 0;">${inner}</h${level}>`);
      } else if (child.localName === 'p') {
        const inner = await renderInlineNodes(child);
        htmlBlocks.push(`<p style="margin:0 0 10px 0;line-height:1.55;">${inner || '&nbsp;'}</p>`);
      } else if (child.localName === 'list') {
        const items: string[] = [];
        for (const li of getDirectChildrenByLocalName(child, 'list-item')) {
          const pNodes = getDirectChildrenByLocalName(li, 'p');
          const inner = (await Promise.all(pNodes.map((p) => renderInlineNodes(p)))).join('<br />');
          items.push(`<li style="margin:4px 0;">${inner}</li>`);
        }
        htmlBlocks.push(`<ul style="margin:6px 0 12px 22px;list-style:disc;">${items.join('')}</ul>`);
      } else if (child.localName === 'table') {
        const rowsHtml: string[] = [];
        for (const tr of getDirectChildrenByLocalName(child, 'table-row')) {
          const cellsHtml: string[] = [];
          for (const tc of getDirectChildrenByLocalName(tr, 'table-cell')) {
            const pNodes = getDirectChildrenByLocalName(tc, 'p');
            const inner = (await Promise.all(pNodes.map((p) => renderInlineNodes(p)))).join('<br />');
            cellsHtml.push(`<td>${inner}</td>`);
          }
          rowsHtml.push(`<tr>${cellsHtml.join('')}</tr>`);
        }
        htmlBlocks.push(`<table><tbody>${rowsHtml.join('')}</tbody></table>`);
      }
    }
  }

  mountStyledDocumentSections(bodyContainer, styleContainer, [
    htmlBlocks.join('\n') || '<p>(Empty ODT document)</p>',
  ]);
}

async function parseOdpFile(file: File): Promise<ParsedPresentationDeck> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const contentXml = await zip.file('content.xml')?.async('text');
  if (!contentXml) {
    throw new Error('Invalid ODP file: missing content.xml');
  }

  const contentDoc = new DOMParser().parseFromString(contentXml, 'application/xml');
  const stylesXml = await zip.file('styles.xml')?.async('text');

  let slideW = 960;
  let slideH = 540;
  if (stylesXml) {
    const stylesDoc = new DOMParser().parseFromString(stylesXml, 'application/xml');
    const pageProps = findFirstByLocalName(stylesDoc, 'page-layout-properties');
    if (pageProps) {
      const wPx = parseOdfLengthToPx(pageProps.getAttribute('fo:page-width'), 0);
      const hPx = parseOdfLengthToPx(pageProps.getAttribute('fo:page-height'), 0);
      if (wPx > 100 && hPx > 100) {
        slideW = wPx;
        slideH = hPx;
      }
    }
  }

  const mediaCache = new Map<string, string>();
  const loadMedia = async (href: string): Promise<string | null> => {
    const clean = href.replace(/^\.?\//, '');
    if (mediaCache.has(clean)) return mediaCache.get(clean)!;
    const entry = zip.file(clean);
    if (!entry) return null;
    const b64 = await entry.async('base64');
    const url = `data:${guessMimeFromPath(clean)};base64,${b64}`;
    mediaCache.set(clean, url);
    return url;
  };

  const slides: PptxSlideData[] = [];
  const pages = getElementsByLocalName(contentDoc, 'page');

  for (let i = 0; i < pages.length; i++) {
    const pageEl = pages[i];
    const elements: PptxElement[] = [];

    for (const frame of getDirectChildrenByLocalName(pageEl, 'frame')) {
      const x = parseOdfLengthToPx(frame.getAttribute('svg:x'), 40);
      const y = parseOdfLengthToPx(frame.getAttribute('svg:y'), 40);
      const w = parseOdfLengthToPx(frame.getAttribute('svg:width'), slideW * 0.8);
      const h = parseOdfLengthToPx(frame.getAttribute('svg:height'), slideH * 0.25);

      const xPct = (x / slideW) * 100;
      const yPct = (y / slideH) * 100;
      const wPct = Math.max(2, (w / slideW) * 100);
      const hPct = Math.max(2, (h / slideH) * 100);

      const imgEl = findFirstByLocalName(frame, 'image');
      if (imgEl) {
        const href = imgEl.getAttribute('xlink:href');
        if (href) {
          const dataUrl = await loadMedia(href);
          if (dataUrl) {
            elements.push({ kind: 'image', xPct, yPct, wPct, hPct, dataUrl });
            continue;
          }
        }
      }

      const tblEl = findFirstByLocalName(frame, 'table');
      if (tblEl) {
        const rows: PptxTableCell[][] = [];
        for (const tr of getDirectChildrenByLocalName(tblEl, 'table-row')) {
          const cells: PptxTableCell[] = [];
          for (const tc of getDirectChildrenByLocalName(tr, 'table-cell')) {
            cells.push({
              text: (tc.textContent || '').trim(),
              fillColor: null,
              bold: false,
              color: '#111827',
            });
          }
          if (cells.length > 0) rows.push(cells);
        }
        if (rows.length > 0) {
          elements.push({ kind: 'table', xPct, yPct, wPct, hPct, rows });
          continue;
        }
      }

      const textBox = findFirstByLocalName(frame, 'text-box');
      if (textBox) {
        const presClass = frame.getAttribute('presentation:class');
        const fontPt = presClass === 'title' ? 28 : presClass === 'subtitle' ? 18 : 15;
        const paragraphs: PptxParagraph[] = [];

        const collectParagraphs = (parent: Element, isList = false) => {
          for (let c = 0; c < parent.children.length; c++) {
            const child = parent.children[c];
            if (child.localName === 'p' || child.localName === 'h') {
              const txt = (child.textContent || '').trim();
              if (!txt) continue;
              paragraphs.push({
                align: presClass === 'title' ? 'center' : 'left',
                bullet: isList ? '•' : undefined,
                runs: [
                  {
                    text: txt,
                    bold: presClass === 'title' || child.localName === 'h',
                    italic: false,
                    underline: false,
                    fontSizePt: fontPt,
                    color: '#111827',
                  },
                ],
              });
            } else if (child.localName === 'list') {
              for (const li of getDirectChildrenByLocalName(child, 'list-item')) {
                collectParagraphs(li, true);
              }
            }
          }
        };

        collectParagraphs(textBox);
        if (paragraphs.length > 0) {
          elements.push({
            kind: 'shape',
            xPct,
            yPct,
            wPct,
            hPct,
            fillColor: null,
            strokeColor: null,
            strokeWidthPx: 0,
            borderRadiusPct: 0,
            verticalAlign: presClass === 'title' ? 'middle' : 'top',
            paragraphs,
          });
        }
      }
    }

    slides.push({
      index: i + 1,
      backgroundColor: '#ffffff',
      backgroundGradient: null,
      elements,
    });
  }

  return {
    mode: 'elements',
    aspectRatio: slideW / slideH,
    slides,
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function parseLegacyPptFile(file: File): Promise<ParsedPresentationDeck> {
  const [{ parsePpt, renderSlideSvg, createCanvasTextMeasurer }] = await Promise.all([
    import('@file-viewer/ppt'),
  ]);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const doc = parsePpt(bytes);
  const measurer = createCanvasTextMeasurer(document);
  const dataUrlCache = new Map<string, string>();

  const svgSlides = doc.slides.map((_, idx) =>
    renderSlideSvg(doc, idx, {
      textLayout: 'measured',
      textMeasurer: measurer,
      assetUrl: (asset) => {
        const cached = dataUrlCache.get(asset.id);
        if (cached) return cached;
        const url = `data:${asset.mimeType};base64,${uint8ToBase64(asset.bytes)}`;
        dataUrlCache.set(asset.id, url);
        return url;
      },
    }),
  );

  const aspectRatio =
    doc.size.width > 0 && doc.size.height > 0
      ? doc.size.width / doc.size.height
      : 16 / 9;

  return {
    mode: 'svg',
    aspectRatio,
    svgSlides,
  };
}

export async function parsePresentationFile(
  file: File,
): Promise<ParsedPresentationDeck> {
  const classified = classifyOfficeFile(file.name);
  if (!classified || classified.kind !== 'presentation') {
    throw new Error(`Unsupported presentation format: ${file.name}`);
  }

  if (classified.format === 'ppt') {
    return parseLegacyPptFile(file);
  }
  if (classified.format === 'odp') {
    return parseOdpFile(file);
  }

  const deck = await parsePptxFile(file);
  return {
    mode: 'elements',
    aspectRatio: deck.aspectRatio,
    slides: deck.slides,
  };
}

export async function renderDocumentIntoElement(
  file: File,
  bodyContainer: HTMLElement,
  styleContainer: HTMLElement,
): Promise<void> {
  const classified = classifyOfficeFile(file.name);
  if (!classified || classified.kind !== 'document') {
    throw new Error(`Unsupported document format: ${file.name}`);
  }

  if (classified.format === 'docx') {
    await renderDocxIntoElement(file, bodyContainer, styleContainer);
    return;
  }

  if (classified.format === 'doc') {
    const { parseMsDocToHtml, defaultMsDocCss } = await import('@file-viewer/doc');
    const rendered = await parseMsDocToHtml(await file.arrayBuffer());
    const pages =
      rendered.layoutPages && rendered.layoutPages.length > 0
        ? rendered.layoutPages.map((p) => p.html)
        : [rendered.html];
    mountStyledDocumentSections(
      bodyContainer,
      styleContainer,
      pages,
      `${defaultMsDocCss}\n${rendered.css || ''}`,
    );
    return;
  }

  if (classified.format === 'odt') {
    await renderOdtIntoElement(file, bodyContainer, styleContainer);
    return;
  }

  const text = await file.text();
  if (classified.format === 'rtf') {
    mountStyledDocumentSections(bodyContainer, styleContainer, [rtfToHtml(text)]);
    return;
  }
  if (classified.format === 'markdown') {
    mountStyledDocumentSections(bodyContainer, styleContainer, [markdownToHtml(text)]);
    return;
  }
  if (classified.format === 'html') {
    mountStyledDocumentSections(bodyContainer, styleContainer, [sanitizeUserHtml(text)]);
    return;
  }

  // Plain text (.txt)
  mountStyledDocumentSections(bodyContainer, styleContainer, [plainTextToHtml(text)], `
    section.localdoc-docx {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12.5px;
    }
  `);
}

export async function exportSvgSlidesToPdf(
  svgSlides: string[],
  aspectRatio: number,
  onProgress?: (current: number, total: number) => void,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('PDF & Image Tools Presentation Converter');
  pdfDoc.setProducer('PDF & Image Tools');

  const pageWidthPt = 720;
  const pageHeightPt = pageWidthPt / Math.max(0.5, aspectRatio);
  const canvasW = 1440;
  const canvasH = Math.max(100, Math.round(canvasW / Math.max(0.5, aspectRatio)));

  for (let i = 0; i < svgSlides.length; i++) {
    onProgress?.(i + 1, svgSlides.length);
    const svgBlob = new Blob([svgSlides[i]], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const svgUrl = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to render presentation slide SVG'));
        el.src = svgUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvasW, canvasH);
      ctx.drawImage(img, 0, 0, canvasW, canvasH);

      const jpgBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Slide JPEG encoding failed'))),
          'image/jpeg',
          0.92,
        );
      });
      const bytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const jpg = await pdfDoc.embedJpg(bytes);
      const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
      page.drawImage(jpg, { x: 0, y: 0, width: pageWidthPt, height: pageHeightPt });
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  }

  return pdfDoc.save({ useObjectStreams: true });
}

/**
 * Cleans Tailwind v4 oklch() CSS rules in html2canvas's cloned document
 * so html2canvas doesn't throw on unsupported color functions.
 */
function sanitizeClonedDocumentForHtml2Canvas(clonedDoc: Document): void {
  clonedDoc.documentElement.classList.remove('dark');
  clonedDoc.documentElement.style.backgroundColor = '#ffffff';
  clonedDoc.documentElement.style.color = '#111827';
  clonedDoc.body.style.backgroundColor = '#ffffff';
  clonedDoc.body.style.color = '#111827';

  // Remove external/Tailwind stylesheets in the clone that use oklch() outside our target node
  const styleNodes = clonedDoc.querySelectorAll('style, link[rel="stylesheet"]');
  styleNodes.forEach((node) => {
    if (node.hasAttribute('data-office-export-style')) return;
    const text = node.textContent || '';
    if (text.includes('oklch(') || node.tagName.toLowerCase() === 'link') {
      node.remove();
    }
  });
}

export async function renderDocxIntoElement(
  file: File,
  bodyContainer: HTMLElement,
  styleContainer: HTMLElement,
): Promise<void> {
  bodyContainer.innerHTML = '';
  styleContainer.innerHTML = '';
  const buffer = await file.arrayBuffer();
  await renderAsync(buffer, bodyContainer, styleContainer, {
    className: 'localdoc-docx',
    inWrapper: true,
    ignoreWidth: false,
    ignoreHeight: false,
    ignoreFonts: false,
    breakPages: true,
    ignoreLastRenderedPageBreak: false,
    useBase64URL: true,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
  });

  // Tag docx-preview generated <style> nodes so html2canvas preserves them
  styleContainer.querySelectorAll('style').forEach((s) => {
    s.setAttribute('data-office-export-style', 'true');
  });
  bodyContainer.querySelectorAll('style').forEach((s) => {
    s.setAttribute('data-office-export-style', 'true');
  });
}

export async function exportDocxContainerToPdf(
  bodyContainer: HTMLElement,
  onProgress?: (current: number, total: number) => void,
): Promise<Uint8Array> {
  const sections = Array.from(
    bodyContainer.querySelectorAll<HTMLElement>('section.localdoc-docx, section'),
  );
  const targets = sections.length > 0 ? sections : [bodyContainer];

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('PDF & Image Tools Office Converter');
  pdfDoc.setProducer('PDF & Image Tools');

  for (let i = 0; i < targets.length; i++) {
    onProgress?.(i + 1, targets.length);
    const el = targets[i];
    const canvas = await html2canvas(el, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      onclone: sanitizeClonedDocumentForHtml2Canvas,
    });

    // If a single section expanded vertically well beyond A4 proportions, slice cleanly
    const a4Ratio = 841.89 / 595.28;
    const slicePxH = Math.round(canvas.width * a4Ratio);

    if (canvas.height > slicePxH * 1.15) {
      let yOffset = 0;
      while (yOffset < canvas.height) {
        const chunkH = Math.min(slicePxH, canvas.height - yOffset);
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = chunkH;
        const sCtx = sliceCanvas.getContext('2d');
        if (sCtx) {
          sCtx.fillStyle = '#ffffff';
          sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          sCtx.drawImage(
            canvas,
            0,
            yOffset,
            canvas.width,
            chunkH,
            0,
            0,
            canvas.width,
            chunkH,
          );
        }
        await appendCanvasToPdf(pdfDoc, sliceCanvas);
        yOffset += chunkH;
      }
    } else {
      await appendCanvasToPdf(pdfDoc, canvas);
    }
  }

  return pdfDoc.save({ useObjectStreams: true });
}

export async function exportSlideNodesToPdf(
  slideNodes: HTMLElement[],
  aspectRatio: number,
  onProgress?: (current: number, total: number) => void,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('PDF & Image Tools Office Converter');
  pdfDoc.setProducer('PDF & Image Tools');

  // Standard 10in wide PDF page scaled by slide aspect ratio
  const pageWidthPt = 720;
  const pageHeightPt = pageWidthPt / Math.max(0.5, aspectRatio);

  for (let i = 0; i < slideNodes.length; i++) {
    onProgress?.(i + 1, slideNodes.length);
    const canvas = await html2canvas(slideNodes[i], {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      onclone: sanitizeClonedDocumentForHtml2Canvas,
    });

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Slide rasterization failed'))),
        'image/jpeg',
        0.92,
      );
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const jpg = await pdfDoc.embedJpg(bytes);
    const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
    page.drawImage(jpg, { x: 0, y: 0, width: pageWidthPt, height: pageHeightPt });
  }

  return pdfDoc.save({ useObjectStreams: true });
}

async function appendCanvasToPdf(pdfDoc: PDFDocument, canvas: HTMLCanvasElement): Promise<void> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Canvas encoding failed'))),
      'image/jpeg',
      0.92,
    );
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const embedded = await pdfDoc.embedJpg(bytes);
  // Convert 2x canvas pixels (approx 192 dpi) -> 72 pt/in PDF page
  const ptW = Math.min(842, Math.max(200, (canvas.width * 72) / 192));
  const ptH = (canvas.height / canvas.width) * ptW;
  const page = pdfDoc.addPage([ptW, ptH]);
  page.drawImage(embedded, { x: 0, y: 0, width: ptW, height: ptH });
}
