/**
 * The part of fontkit 3 (MIT; pdfkit's own font engine) the history PDF report uses to know which
 * characters its embedded font can draw (SCRUM-329). fontkit ships no type declarations.
 */
declare module 'fontkit' {
  export interface Font {
    hasGlyphForCodePoint(codePoint: number): boolean;
  }

  export function openSync(path: string): Font;
}
