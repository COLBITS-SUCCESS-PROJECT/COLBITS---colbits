import { unzlibSync } from 'fflate';

const STREAM = /<<([^]*?)>>\s*stream\r?\n([^]*?)\r?\nendstream/;

function streamText(dictionary: string, body: string): string {
  return dictionary.includes('/FlateDecode')
    ? Buffer.from(
        unzlibSync(new Uint8Array(Buffer.from(body, 'latin1'))),
      ).toString('latin1')
    : body;
}

function utf16(hex: string): string {
  return new TextDecoder('utf-16be').decode(Buffer.from(hex, 'hex'));
}

/** Code → text of a ToUnicode CMap (bfchar, and bfrange with an array or a start value). */
function toUnicodeMap(cmap: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const [, block] of cmap.matchAll(/beginbfchar([^]*?)endbfchar/g)) {
    for (const [, code, text] of block.matchAll(
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g,
    )) {
      map.set(parseInt(code, 16), utf16(text));
    }
  }
  for (const [, block] of cmap.matchAll(/beginbfrange([^]*?)endbfrange/g)) {
    for (const [, start, end, list, first] of block.matchAll(
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:\[([^\]]*)\]|<([0-9a-fA-F]+)>)/g,
    )) {
      const from = parseInt(start, 16);
      const values = list
        ? [...list.matchAll(/<([0-9a-fA-F]*)>/g)].map((part) => part[1])
        : null;
      for (let code = from; code <= parseInt(end, 16); code += 1) {
        map.set(
          code,
          values
            ? utf16(values[code - from] ?? '')
            : String.fromCodePoint(parseInt(first, 16) + code - from),
        );
      }
    }
  }
  return map;
}

/** Resource name (F1, F2…) → ToUnicode map, for the embedded fonts of a PDF. */
function embeddedFontMaps(source: string): Map<string, Map<number, string>> {
  const objects = new Map<string, string>();
  for (const [, id, body] of source.matchAll(
    /(\d+) 0 obj\r?\n([^]*?)\r?\nendobj/g,
  )) {
    objects.set(id, body);
  }
  const maps = new Map<string, Map<number, string>>();
  for (const [, fonts] of source.matchAll(/\/Font\s*<<([^<>]*)>>/g)) {
    for (const [, name, id] of fonts.matchAll(/\/(\w+)\s+(\d+) 0 R/g)) {
      const cmapId = objects.get(id)?.match(/\/ToUnicode (\d+) 0 R/)?.[1];
      const cmap = cmapId ? objects.get(cmapId)?.match(STREAM) : null;
      if (cmap) maps.set(name, toUnicodeMap(streamText(cmap[1], cmap[2])));
    }
  }
  return maps;
}

/**
 * Test-only reader of the text of a pdfkit PDF (SCRUM-329): inflates the content streams and decodes
 * the hex strings of the text-showing operators (Tj, TJ). The built-in fonts are Windows-1252, one
 * byte per character; an embedded font (the Unicode fallback) has two-byte codes, decoded with its
 * ToUnicode map. One entry per operator, in stream order; enough to check what a report prints.
 */
export function pdfTextLines(pdf: Buffer): string[] {
  const source = pdf.toString('latin1');
  const windows1252 = new TextDecoder('windows-1252');
  const embedded = embeddedFontMaps(source);
  const lines: string[] = [];

  for (const [, dictionary, body] of source.matchAll(
    new RegExp(STREAM, 'g'),
  )) {
    // Font files are binary and CMaps hold no text operators.
    if (dictionary.includes('/Length1')) continue;
    let font: Map<number, string> | undefined;
    for (const [, name, array, single] of streamText(
      dictionary,
      body,
    ).matchAll(
      /\/(\w+)\s+[\d.]+\s+Tf|\[([^\]]*)\]\s*TJ|<([0-9a-fA-F]*)>\s*Tj/g,
    )) {
      if (name !== undefined) {
        font = embedded.get(name);
        continue;
      }
      const hex =
        single ??
        [...array.matchAll(/<([0-9a-fA-F]*)>/g)]
          .map((part) => part[1])
          .join('');
      lines.push(
        font
          ? (hex.match(/.{4}/g) ?? [])
              .map((code) => font?.get(parseInt(code, 16)) ?? '�')
              .join('')
          : windows1252.decode(Buffer.from(hex, 'hex')),
      );
    }
  }
  return lines;
}

/** Number of pages of a PDF. */
export function pdfPageCount(pdf: Buffer): number {
  return pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;
}

/** Base names of the TrueType fonts embedded in a PDF, e.g. "BZJMRS+DejaVuSans". */
export function pdfEmbeddedFonts(pdf: Buffer): string[] {
  return [
    ...pdf
      .toString('latin1')
      .matchAll(/\/FontName \/([\w+-]+)[^>]*?\/FontFile2/g),
  ].map((match) => match[1]);
}
