import { type Font, openSync } from 'fontkit';
import PDFDocument from 'pdfkit';
import { toBogotaIso } from './history-report.service';
import type { PdfReportData, ReportSectionRules } from './pdf-report-data';
import {
  type CellValue,
  CLASSIFICATION_LABELS,
  localDateTime,
  metadataRows,
  NOT_AVAILABLE,
  REPORT_TITLE,
  STATE_LABELS,
  startedBeforeLabel,
} from './report-columns';
import { cleanText } from './report-text';

/**
 * SCRUM-329 · US26 (F-77, F-78): the history PDF report, drawn from PdfReportData only. Every figure
 * is printed as the data contract gives it; only layout and formatting happen here (durations as on
 * the Historical Analysis screen, phase shares as its phase chart, instants in Bogotá local time).
 *
 * Text is never truncated: long values wrap inside their cell and rows move to the next page whole.
 * The built-in Helvetica covers Windows-1252 (WinAnsi), which holds every Spanish letter, so it draws
 * every label and almost every name. A text with any other character (for example "Łukasz",
 * "Nguyễn", Greek or Cyrillic) is drawn whole in DejaVu Sans of the same weight, embedded with only
 * the characters used; see printableText for what still prints as "?".
 */

export const PDF_CONTENT_TYPE = 'application/pdf';

const MARGIN = 48;
const FOOTER = 28;
const FONT = {
  regular: 'Helvetica',
  bold: 'Helvetica-Bold',
  italic: 'Helvetica-Oblique',
};
const SIZE = { title: 18, heading: 12, body: 9, note: 8 };
// Frontend design tokens (semantic.css) of the same charts.
const COLOR = {
  text: '#1a1f2e',
  muted: '#6b7280',
  rule: '#c9cfdb',
  track: '#eef0f4',
  fuse: '#e53935',
  voltage: '#3b5ba9',
  singlePhase: '#3b5ba9',
  twoPhase: '#f5b300',
  threePhase: '#e53935',
  substation: '#1b2a4a',
  circuit: '#3b5ba9',
};
const NO_DATA = 'No hay datos para esta selección.';
const INDICATORS_RULE_NOTE = 'Regla de conteo de los indicadores.';
const CHART_HEIGHT = 160;
const BAR_ROW = 16;
const BAR_LABEL_WIDTH = 190;
const MAX_AXIS_LABELS = 6;

// Windows-1252 characters of 0x80–0x9F; with 0x20–0x7E and 0xA0–0xFF, what WinAnsi can print.
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

/**
 * The embedded Unicode fonts: DejaVu Sans 2.37 (Bitstream Vera license with public-domain changes;
 * the npm files are identical to the official release), one per built-in font it stands in for.
 */
const UNICODE_FONT_FILES: Record<string, string> = {
  [FONT.regular]: 'DejaVuSans.ttf',
  [FONT.bold]: 'DejaVuSans-Bold.ttf',
  [FONT.italic]: 'DejaVuSans-Oblique.ttf',
};
const unicodeFonts = new Map<string, { path: string; font: Font }>();

/** pdfkit lays text out left to right only: a right-to-left script would print its letters reversed. */
const RIGHT_TO_LEFT =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}]/u;

function isWinAnsi(character: string): boolean {
  const code = character.codePointAt(0) as number;
  return (
    (code >= 0x20 && code <= 0x7e) ||
    (code >= 0xa0 && code <= 0xff) ||
    WIN_ANSI_EXTRA.has(character)
  );
}

/** The Unicode font file standing in for a built-in font, read once on first use. */
function unicodeFont(builtIn: string): { path: string; font: Font } {
  let entry = unicodeFonts.get(builtIn);
  if (entry === undefined) {
    const path = require.resolve(
      `dejavu-fonts-ttf/ttf/${UNICODE_FONT_FILES[builtIn]}`,
    );
    entry = { path, font: openSync(path) };
    unicodeFonts.set(builtIn, entry);
  }
  return entry;
}

/**
 * The text as drawn with `builtIn` or its Unicode font: cleanText, composed (NFC), and "?" for each
 * character neither can draw (CJK, most emoji, Indic and Thai scripts) or that is written right to
 * left (Hebrew, Arabic). `unicode` says whether the Unicode font is needed; text that Windows-1252
 * covers keeps the built-in font, so its layout does not change.
 */
export function printableText(
  value: string,
  builtIn: string = FONT.regular,
): { text: string; unicode: boolean } {
  // One entry per code point: each one is looked up in the font on its own.
  const characters = Array.from(cleanText(value).normalize('NFC'));
  if (characters.every(isWinAnsi)) {
    return { text: characters.join(''), unicode: false };
  }
  const font = unicodeFont(builtIn).font;
  const printed = characters.map((character) =>
    isWinAnsi(character) ||
    (!RIGHT_TO_LEFT.test(character) &&
      font.hasGlyphForCodePoint(character.codePointAt(0) as number))
      ? character
      : '?',
  );
  return {
    text: printed.join(''),
    unicode: !printed.every(isWinAnsi),
  };
}

/** As on the screen (indicatorFormat.ts): "45 s" under a minute, then "7 min" or "2 h 03 min". */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return NOT_AVAILABLE;
  if (seconds < 60) return `${Math.floor(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours === 0
    ? `${minutes} min`
    : `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/**
 * Whole-number shares of the classified faults, as the screen's phase chart (phaseShares.ts): the
 * last non-empty class takes the rounding rest so they add up to 100. Unclassified faults are not
 * part of the shares.
 */
export function phaseShares(
  counts: readonly [number, number, number],
): number[] {
  const total = counts[0] + counts[1] + counts[2];
  if (total === 0) return [0, 0, 0];
  const shares = counts.map((count) => Math.round((count / total) * 100));
  const last = [2, 1, 0].find((index) => counts[index] > 0) as number;
  shares[last] += 100 - (shares[0] + shares[1] + shares[2]);
  return shares;
}

/** " Top 5 de 112 nodos." for a ranking with rows; nothing for an empty one. */
function topOf(
  ranking: { rows: unknown[]; total: number },
  noun: string,
): string {
  return ranking.total === 0
    ? ''
    : ` Top ${ranking.rows.length} de ${ranking.total} ${noun}.`;
}

function cellText(value: CellValue): string {
  if (value === null) return NOT_AVAILABLE;
  return typeof value === 'number' ? String(value) : value;
}

function bogotaDateTime(iso: string): string {
  return localDateTime(toBogotaIso(new Date(iso)));
}

function rulesText(rules: ReportSectionRules): string {
  const end = rules.period.to_inclusive ? 'fin incluido' : 'fin excluido';
  const filter = rules.minimum_duration_filter_applied
    ? 'aplicado'
    : 'no aplicado';
  return (
    `Regla de conteo: ${rules.text} Periodo ${localDateTime(rules.period.from)} a ` +
    `${localDateTime(rules.period.to)} (America/Bogota, ${end}). Filtro de duración mínima: ${filter}.`
  );
}

interface Column {
  header: string;
  /** Share of the content width. */
  width: number;
  align?: 'left' | 'right';
}

/** Flowing layout over pdfkit: every block reserves its height first and moves to a new page whole. */
class PdfReportWriter {
  readonly doc: PDFKit.PDFDocument;
  private readonly width: number;
  /** The built-in font of the current style. */
  private font = FONT.regular;

  constructor(doc: PDFKit.PDFDocument) {
    this.doc = doc;
    this.width = doc.page.width - 2 * MARGIN;
  }

  private bottom(): number {
    return this.doc.page.height - this.doc.page.margins.bottom;
  }

  private ensureSpace(height: number): void {
    if (this.doc.y + height > this.bottom()) this.doc.addPage();
  }

  private style(font: string, size: number, color: string = COLOR.text): void {
    this.font = font;
    this.doc.font(font).fontSize(size).fillColor(color);
  }

  /** Selects the font that can draw `text` in the current style and returns the text to draw. */
  private printable(text: string): string {
    const printable = printableText(text, this.font);
    this.doc.font(
      printable.unicode ? unicodeFont(this.font).path : this.font,
    );
    return printable.text;
  }

  private height(text: string, width: number): number {
    return this.doc.heightOfString(this.printable(text), { width });
  }

  private write(
    text: string,
    x: number,
    y: number,
    width: number,
    align: 'left' | 'right' | 'center' = 'left',
  ): void {
    this.doc.text(this.printable(text), x, y, { width, align });
  }

  title(text: string, subtitle: string): void {
    this.style(FONT.bold, SIZE.title);
    this.write(text, MARGIN, this.doc.y, this.width);
    this.style(FONT.regular, SIZE.body, COLOR.muted);
    this.write(subtitle, MARGIN, this.doc.y + 2, this.width);
    this.doc.y += 6;
  }

  /** A heading kept on the same page as the first `keepWith` points of its section. */
  heading(text: string, keepWith = 48): void {
    this.doc.y += 10;
    this.style(FONT.bold, SIZE.heading);
    this.ensureSpace(this.height(text, this.width) + keepWith);
    this.write(text, MARGIN, this.doc.y, this.width);
    this.doc
      .moveTo(MARGIN, this.doc.y + 2)
      .lineTo(MARGIN + this.width, this.doc.y + 2)
      .lineWidth(0.5)
      .strokeColor(COLOR.rule)
      .stroke();
    this.doc.y += 6;
  }

  note(text: string): void {
    this.style(FONT.italic, SIZE.note, COLOR.muted);
    this.ensureSpace(this.height(text, this.width));
    this.write(text, MARGIN, this.doc.y, this.width);
    this.doc.y += 4;
  }

  paragraph(text: string): void {
    this.style(FONT.regular, SIZE.body);
    this.ensureSpace(this.height(text, this.width));
    this.write(text, MARGIN, this.doc.y, this.width);
    this.doc.y += 4;
  }

  /** Label and value rows; long values wrap, nothing is cut. */
  keyValues(rows: ReadonlyArray<readonly [string, CellValue]>): void {
    const labelWidth = 170;
    const valueWidth = this.width - labelWidth - 8;
    for (const [label, value] of rows) {
      const text = cellText(value);
      this.style(FONT.bold, SIZE.body);
      const labelHeight = this.height(label, labelWidth);
      this.style(FONT.regular, SIZE.body);
      const rowHeight =
        Math.max(labelHeight, this.height(text, valueWidth)) + 4;
      this.ensureSpace(rowHeight);
      const y = this.doc.y;
      this.style(FONT.bold, SIZE.body);
      this.write(label, MARGIN, y, labelWidth);
      this.style(FONT.regular, SIZE.body);
      this.write(text, MARGIN + labelWidth + 8, y, valueWidth);
      this.doc.y = y + rowHeight;
    }
  }

  tiles(items: ReadonlyArray<readonly [string, string]>): void {
    const gap = 10;
    const tileWidth = (this.width - gap * (items.length - 1)) / items.length;
    const tileHeight = 44;
    this.ensureSpace(tileHeight + 6);
    const y = this.doc.y;
    items.forEach(([label, value], index) => {
      const x = MARGIN + index * (tileWidth + gap);
      this.doc.roundedRect(x, y, tileWidth, tileHeight, 4).fill(COLOR.track);
      this.style(FONT.regular, SIZE.note, COLOR.muted);
      this.write(label, x + 8, y + 7, tileWidth - 16);
      this.style(FONT.bold, SIZE.heading);
      this.write(value, x + 8, y + 22, tileWidth - 16);
    });
    this.doc.y = y + tileHeight + 6;
  }

  /** Horizontal bars, one per row, scaled to the largest value; labels wrap. */
  bars(
    rows: ReadonlyArray<{
      label: string;
      value: number;
      text: string;
      color: string;
    }>,
  ): void {
    if (rows.length === 0) return this.paragraph(NO_DATA);
    const max = Math.max(...rows.map((row) => row.value), 1);
    const valueWidth = 90;
    const barWidth = this.width - BAR_LABEL_WIDTH - valueWidth - 16;
    for (const row of rows) {
      this.style(FONT.regular, SIZE.body);
      const rowHeight =
        Math.max(this.height(row.label, BAR_LABEL_WIDTH), BAR_ROW - 4) + 4;
      this.ensureSpace(rowHeight);
      const y = this.doc.y;
      this.write(row.label, MARGIN, y, BAR_LABEL_WIDTH);
      const barX = MARGIN + BAR_LABEL_WIDTH + 8;
      this.doc.rect(barX, y + 1, barWidth, 8).fill(COLOR.track);
      if (row.value > 0)
        this.doc
          .rect(barX, y + 1, (barWidth * row.value) / max, 8)
          .fill(row.color);
      this.style(FONT.regular, SIZE.body);
      this.write(row.text, barX + barWidth + 8, y, valueWidth);
      this.doc.y = y + rowHeight;
    }
  }

  /** A table whose header repeats on every page it continues on; cells wrap. */
  table(
    columns: readonly Column[],
    rows: ReadonlyArray<readonly string[]>,
  ): void {
    const widths = columns.map((column) => column.width * this.width);
    const drawRow = (cells: readonly string[], font: string): void => {
      this.style(font, SIZE.note);
      const rowHeight =
        Math.max(
          ...cells.map((cell, index) => this.height(cell, widths[index] - 6)),
        ) + 6;
      if (this.doc.y + rowHeight > this.bottom()) {
        this.doc.addPage();
        if (font !== FONT.bold)
          drawRow(
            columns.map((column) => column.header),
            FONT.bold,
          );
        this.style(font, SIZE.note);
      }
      const y = this.doc.y;
      let x = MARGIN;
      cells.forEach((cell, index) => {
        this.write(
          cell,
          x,
          y + 3,
          widths[index] - 6,
          columns[index].align ?? 'left',
        );
        x += widths[index];
      });
      this.doc
        .moveTo(MARGIN, y + rowHeight)
        .lineTo(MARGIN + this.width, y + rowHeight)
        .lineWidth(0.5)
        .strokeColor(COLOR.rule)
        .stroke();
      this.doc.y = y + rowHeight;
    };
    this.ensureSpace(40);
    drawRow(
      columns.map((column) => column.header),
      FONT.bold,
    );
    for (const row of rows) drawRow(row, FONT.regular);
    this.doc.y += 4;
  }

  /** Grouped vertical bars per interval: fuse faults and voltage alarms; partial intervals shaded. */
  trendChart(data: PdfReportData['charts']): void {
    const axisWidth = 28;
    const plotX = MARGIN + axisWidth;
    const plotWidth = this.width - axisWidth;
    this.ensureSpace(CHART_HEIGHT + 60);

    // Legend with totals, as on the screen.
    const legendY = this.doc.y;
    const legend: Array<[string, string]> = [
      [`Aperturas de fusible (${data.totals.fuse_faults})`, COLOR.fuse],
      [
        `Ausencias de tensión (${data.totals.voltage_alarms})`,
        COLOR.voltage,
      ],
    ];
    let legendX = MARGIN;
    this.style(FONT.regular, SIZE.body);
    for (const [label, color] of legend) {
      this.doc.rect(legendX, legendY + 1, 8, 8).fill(color);
      this.style(FONT.regular, SIZE.body);
      this.write(label, legendX + 12, legendY, 200);
      legendX += 12 + this.doc.widthOfString(this.printable(label)) + 18;
    }

    const top = legendY + 18;
    const series = data.series;
    const max = Math.max(
      1,
      ...series.map((b) => Math.max(b.fuse_faults, b.voltage_alarms)),
    );
    const yOf = (value: number): number =>
      top + CHART_HEIGHT - (CHART_HEIGHT * value) / max;

    // Axis values: 0, the maximum and its rounded half.
    const ticks = [...new Set([0, Math.round(max / 2), max])];
    this.style(FONT.regular, SIZE.note, COLOR.muted);
    for (const tick of ticks) {
      this.doc
        .moveTo(plotX, yOf(tick))
        .lineTo(plotX + plotWidth, yOf(tick))
        .lineWidth(0.5)
        .strokeColor(COLOR.track)
        .stroke();
      this.write(String(tick), MARGIN, yOf(tick) - 4, axisWidth - 4, 'right');
    }

    const slot = plotWidth / series.length;
    const barWidth = Math.max(1, Math.min(14, slot * 0.38));
    series.forEach((bucket, index) => {
      const x = plotX + index * slot;
      if (bucket.is_partial)
        this.doc.rect(x, top, slot, CHART_HEIGHT).fill(COLOR.track);
      const center = x + slot / 2;
      const bar = (value: number, left: number, color: string): void => {
        if (value > 0)
          this.doc
            .rect(left, yOf(value), barWidth, top + CHART_HEIGHT - yOf(value))
            .fill(color);
      };
      bar(bucket.fuse_faults, center - barWidth, COLOR.fuse);
      bar(bucket.voltage_alarms, center, COLOR.voltage);
    });
    this.doc
      .moveTo(plotX, top + CHART_HEIGHT)
      .lineTo(plotX + plotWidth, top + CHART_HEIGHT)
      .lineWidth(0.75)
      .strokeColor(COLOR.rule)
      .stroke();

    // Interval start dates (Bogotá), evenly spaced, never overlapping.
    const step = Math.ceil(series.length / MAX_AXIS_LABELS);
    this.style(FONT.regular, SIZE.note, COLOR.muted);
    series.forEach((bucket, index) => {
      if (index % step !== 0) return;
      const label = toBogotaIso(new Date(bucket.start)).slice(0, 10);
      const center = plotX + index * slot + slot / 2;
      this.write(
        label,
        Math.max(plotX, Math.min(center - 30, plotX + plotWidth - 60)),
        top + CHART_HEIGHT + 4,
        60,
        'center',
      );
    });
    this.doc.y = top + CHART_HEIGHT + 18;
  }
}

/** The PDF of the report data: header (F-78), indicators and charts of Historical Analysis (F-77). */
export function reportPdf(
  data: PdfReportData,
  options: { compress?: boolean } = {},
): Promise<Buffer> {
  const { metadata, indicators, charts } = data;
  const doc = new PDFDocument({
    size: 'A4',
    margins: {
      top: MARGIN,
      left: MARGIN,
      right: MARGIN,
      bottom: MARGIN + FOOTER,
    },
    bufferPages: true,
    compress: options.compress ?? true,
    info: {
      Title: REPORT_TITLE,
      // Document properties are UTF-16 text: any character is kept, no font is needed.
      Author: cleanText(metadata.requested_by).normalize('NFC'),
      Subject: `${localDateTime(metadata.period.from)} a ${localDateTime(metadata.period.to)} (America/Bogota)`,
      Creator: 'Colbits',
      CreationDate: new Date(metadata.generated_at),
    },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pdf = new PdfReportWriter(doc);
  pdf.title(
    REPORT_TITLE,
    `${localDateTime(metadata.period.from)} a ${localDateTime(metadata.period.to)} (America/Bogota)`,
  );

  pdf.heading('Encabezado del reporte');
  pdf.keyValues(metadataRows(metadata));

  pdf.heading('Indicadores de fallas');
  pdf.note(rulesText(indicators.rules));
  pdf.tiles([
    ['Total de fallas', String(indicators.total_faults)],
    ['Duración promedio', formatDuration(indicators.duration.average_seconds)],
    ['Duración máxima', formatDuration(indicators.duration.max_seconds)],
  ]);

  const hasTrend = charts.totals.fuse_faults + charts.totals.voltage_alarms > 0;
  pdf.heading(
    `Tendencia de fallas (intervalos ${charts.interval === 'day' ? 'diarios' : 'semanales'})`,
    hasTrend ? CHART_HEIGHT + 100 : 48,
  );
  pdf.note(rulesText(charts.rules));
  if (!hasTrend) {
    pdf.paragraph(NO_DATA);
  } else {
    pdf.trendChart(charts);
    if (charts.series.some((bucket) => bucket.is_partial)) {
      pdf.note(
        'Los intervalos sombreados son parciales: se extienden más allá del periodo. Las fechas son el inicio de cada intervalo.',
      );
    }
  }

  const phases = charts.phase_distribution;
  const counts = [
    phases.single_phase,
    phases.two_phase,
    phases.three_phase,
  ] as const;
  const shares = phaseShares(counts);
  pdf.heading('Distribución por fases de las fallas de fusible');
  pdf.note(
    'Misma regla de conteo que la tendencia de fallas. Los porcentajes son sobre las fallas clasificadas.',
  );
  if (counts[0] + counts[1] + counts[2] + phases.unclassified === 0) {
    pdf.paragraph(NO_DATA);
  } else {
    pdf.bars([
      {
        label: CLASSIFICATION_LABELS.MONOPHASIC,
        value: counts[0],
        text: `${counts[0]} (${shares[0]} %)`,
        color: COLOR.singlePhase,
      },
      {
        label: CLASSIFICATION_LABELS.BIPHASIC,
        value: counts[1],
        text: `${counts[1]} (${shares[1]} %)`,
        color: COLOR.twoPhase,
      },
      {
        label: CLASSIFICATION_LABELS.TRIPHASIC,
        value: counts[2],
        text: `${counts[2]} (${shares[2]} %)`,
        color: COLOR.threePhase,
      },
      {
        label: 'Sin clasificar',
        value: phases.unclassified,
        text: String(phases.unclassified),
        color: COLOR.rule,
      },
    ]);
  }

  pdf.heading('Fallas por subestación');
  pdf.note(INDICATORS_RULE_NOTE);
  pdf.bars(
    indicators.by_substation.map((row) => ({
      label: row.substation_name,
      value: row.fault_count,
      text: String(row.fault_count),
      color: COLOR.substation,
    })),
  );

  pdf.heading('Fallas por circuito');
  pdf.note(INDICATORS_RULE_NOTE);
  pdf.bars(
    indicators.by_circuit.map((row) => ({
      label: `${row.circuit_name} (${row.substation_name})`,
      value: row.fault_count,
      text: String(row.fault_count),
      color: COLOR.circuit,
    })),
  );

  const ranking = indicators.node_ranking;
  pdf.heading('Nodos con más fallas');
  pdf.note(`${INDICATORS_RULE_NOTE}${topOf(ranking, 'nodos')}`);
  if (ranking.rows.length === 0) {
    pdf.paragraph(NO_DATA);
  } else {
    pdf.table(
      [
        { header: 'Nodo', width: 0.3 },
        { header: 'Circuito', width: 0.3 },
        { header: 'Subestación', width: 0.28 },
        { header: 'Fallas', width: 0.12, align: 'right' },
      ],
      ranking.rows.map((row) => [
        row.node,
        row.circuit_name,
        row.substation_name,
        String(row.fault_count),
      ]),
    );
  }

  const longest = indicators.longest_faults;
  pdf.heading('Fallas más largas');
  pdf.note(
    `${INDICATORS_RULE_NOTE}${topOf(longest, 'fallas')} Las exportaciones CSV y XLSX listan todas las fallas.`,
  );
  if (longest.rows.length === 0) {
    pdf.paragraph(NO_DATA);
  } else {
    pdf.table(
      [
        { header: 'Inicio (America/Bogota)', width: 0.15 },
        { header: 'Inició antes del periodo', width: 0.09 },
        { header: 'Fin (America/Bogota)', width: 0.15 },
        { header: 'Duración', width: 0.1 },
        { header: 'Nodo', width: 0.15 },
        { header: 'Circuito', width: 0.14 },
        { header: 'Fases', width: 0.1 },
        { header: 'Estado', width: 0.12 },
      ],
      longest.rows.map((fault) => [
        bogotaDateTime(fault.started_at),
        startedBeforeLabel(fault, metadata.period.from),
        fault.ended_at === null
          ? 'Sigue abierta'
          : bogotaDateTime(fault.ended_at),
        formatDuration(fault.duration_seconds),
        fault.node,
        fault.circuit_name,
        fault.phases?.join('+') ?? NOT_AVAILABLE,
        STATE_LABELS[fault.state],
      ]),
    );
  }

  // Footer on every page, inside the reserved bottom margin.
  const pages = doc.bufferedPageRange();
  for (let index = 0; index < pages.count; index += 1) {
    doc.switchToPage(pages.start + index);
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font(FONT.regular).fontSize(SIZE.note).fillColor(COLOR.muted);
    doc.text(
      `${REPORT_TITLE} · Página ${index + 1} de ${pages.count}`,
      MARGIN,
      doc.page.height - MARGIN,
      { width: doc.page.width - 2 * MARGIN, align: 'center', lineBreak: false },
    );
    doc.page.margins.bottom = bottomMargin;
  }

  doc.end();
  return done;
}
