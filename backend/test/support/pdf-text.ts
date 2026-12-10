import { unzlibSync } from 'fflate';

/**
 * Test-only reader of the text of a pdfkit PDF (SCRUM-329): inflates the content streams and decodes
 * the hex strings of the text-showing operators (Tj, TJ) as Windows-1252, the encoding of the
 * built-in fonts. One entry per operator, in stream order; enough to check what a report prints.
 */
export function pdfTextLines(pdf: Buffer): string[] {
  const source = pdf.toString('latin1');
  const decoder = new TextDecoder('windows-1252');
  const lines: string[] = [];
  const streams = /<<([^]*?)>>\s*stream\r?\n([^]*?)\r?\nendstream/g;

  for (const [, dictionary, body] of source.matchAll(streams)) {
    const bytes = Buffer.from(body, 'latin1');
    const content = dictionary.includes('/FlateDecode')
      ? Buffer.from(unzlibSync(new Uint8Array(bytes))).toString('latin1')
      : body;
    for (const [, array, single] of content.matchAll(
      /\[([^\]]*)\]\s*TJ|<([0-9a-fA-F]*)>\s*Tj/g,
    )) {
      const hex =
        single ??
        [...array.matchAll(/<([0-9a-fA-F]*)>/g)]
          .map((part) => part[1])
          .join('');
      lines.push(decoder.decode(Buffer.from(hex, 'hex')));
    }
  }
  return lines;
}

/** Number of pages of a PDF. */
export function pdfPageCount(pdf: Buffer): number {
  return pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;
}
