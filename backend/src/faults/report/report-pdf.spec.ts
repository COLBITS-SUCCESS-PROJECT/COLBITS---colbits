import {
  pdfEmbeddedFonts,
  pdfPageCount,
  pdfTextLines,
} from '../../../test/support/pdf-text';
import type { LongestFaultDto } from '../dto/fault-indicators.dto';
import {
  CHARTS_RULE,
  INDICATORS_RULE,
  type PdfReportData,
} from './pdf-report-data';
import { metadataRows } from './report-columns';
import {
  formatDuration,
  phaseShares,
  printableText,
  reportPdf,
} from './report-pdf';

const DAY = 86_400_000;
const START = Date.parse('2025-04-01T00:00:00-05:00');

function fault(index: number, open = false): LongestFaultDto {
  return {
    id: `F${index}`,
    node: `000040000${index}`,
    fuses_set_id: index,
    branch: null,
    classification: 'BIPHASIC',
    phases: ['R', 'S'],
    state: open ? 'OPEN' : 'RESOLVED',
    started_at: new Date(START + index * 3_600_000).toISOString(),
    ended_at: open
      ? null
      : new Date(START + index * 3_600_000 + 3_725_000).toISOString(),
    duration_seconds: open ? 45 : 3725,
    circuit_id: 3,
    circuit_name: 'Circuito Güepsa',
    substation_id: 1,
    substation_name: 'S/E NORTE 1',
  } as LongestFaultDto;
}

function data(
  overrides: {
    requestedBy?: string;
    substations?: number;
    filterActive?: boolean;
  } = {},
): PdfReportData {
  const substations = overrides.substations ?? 2;
  return {
    metadata: {
      requested_by: overrides.requestedBy ?? 'Ana María Pérez',
      generated_at: '2026-12-09T10:00:00.000-05:00',
      timezone: 'America/Bogota',
      period: {
        from: '2025-04-01T00:00:00.000-05:00',
        to: '2025-04-02T23:59:59.999-05:00',
      },
      filter: { type: 'substation', id: '1', name: 'S/E Peñón Ávila' },
      grouping_window_minutes: 5,
      minimum_duration_filter: {
        active: overrides.filterActive ?? true,
        threshold_minutes: 2.5,
      },
      data_coverage: {
        falcon: {
          percent: 87.5,
          devices: 3,
          expected_seconds: 172_800,
          missing_seconds: 21_600,
        },
        smac: {
          percent: 75,
          devices: 1,
          expected_seconds: 86_400,
          missing_seconds: 21_600,
        },
        definition: 'Coverage definition.',
      },
      row_definition: { text: 'Row definition.' },
      scope_note:
        'Only data inside the scope of the requesting user is included.',
    },
    indicators: {
      rules: {
        counting: 'overlapping',
        period: {
          from: '2025-04-01T00:00:00.000-05:00',
          to: '2025-04-02T23:59:59.999-05:00',
          to_inclusive: true,
        },
        minimum_duration_filter_applied: overrides.filterActive ?? true,
        text: INDICATORS_RULE,
      },
      total_faults: 7,
      duration: { average_seconds: 3725, max_seconds: 93_600 },
      by_substation: Array.from({ length: substations }, (_, index) => ({
        substation_id: index + 1,
        substation_code: `S${index + 1}`,
        substation_name: `S/E Ñuñoa ${index + 1}`,
        fault_count: substations - index,
      })),
      by_circuit: [
        {
          circuit_id: 3,
          circuit_name: 'Circuito Güepsa',
          substation_id: 1,
          substation_name: 'S/E NORTE 1',
          fault_count: 7,
        },
      ],
      node_ranking: {
        rows: [
          {
            node: '0000400001',
            fault_count: 4,
            circuit_id: 3,
            circuit_name: 'Circuito Güepsa',
            substation_id: 1,
            substation_name: 'S/E NORTE 1',
          },
        ],
        total: 3,
      },
      longest_faults: { rows: [fault(1, true), fault(2)], total: 7 },
    },
    charts: {
      rules: {
        counting: 'started',
        period: {
          from: '2025-04-01T00:00:00.000-05:00',
          to: '2025-04-03T00:00:00.000-05:00',
          to_inclusive: false,
        },
        minimum_duration_filter_applied: false,
        text: CHARTS_RULE,
      },
      interval: 'day',
      totals: { fuse_faults: 5, voltage_alarms: 2 },
      series: [0, 1].map((day) => ({
        start: new Date(START + day * DAY).toISOString(),
        end: new Date(START + (day + 1) * DAY).toISOString(),
        is_partial: day === 1,
        fuse_faults: day === 0 ? 3 : 2,
        voltage_alarms: 1,
      })),
      phase_distribution: {
        single_phase: 17,
        two_phase: 5,
        three_phase: 2,
        unclassified: 1,
      },
    },
  };
}

function empty(): PdfReportData {
  const base = data({ filterActive: false });
  return {
    metadata: {
      ...base.metadata,
      filter: null,
      data_coverage: {
        ...base.metadata.data_coverage,
        falcon: { percent: null, devices: 0, expected_seconds: 0, missing_seconds: 0 },
        smac: { percent: null, devices: 0, expected_seconds: 0, missing_seconds: 0 },
      },
    },
    indicators: {
      ...base.indicators,
      total_faults: 0,
      duration: { average_seconds: null, max_seconds: null },
      by_substation: [],
      by_circuit: [],
      node_ranking: { rows: [], total: 0 },
      longest_faults: { rows: [], total: 0 },
    },
    charts: {
      ...base.charts,
      totals: { fuse_faults: 0, voltage_alarms: 0 },
      series: base.charts.series.map((bucket) => ({
        start: bucket.start,
        end: bucket.end,
        is_partial: bucket.is_partial,
        fuse_faults: 0,
        voltage_alarms: 0,
      })),
      phase_distribution: {
        single_phase: 0,
        two_phase: 0,
        three_phase: 0,
        unclassified: 0,
      },
    },
  };
}

/** The printed text with the line breaks of wrapping as spaces. */
async function printed(report: PdfReportData): Promise<string> {
  return pdfTextLines(await reportPdf(report))
    .join(' ')
    .replace(/\s+/g, ' ');
}

describe('printableText (SCRUM-329 · what the report fonts can print)', () => {
  it('keeps every Spanish letter and the Windows-1252 punctuation in the built-in font', () => {
    const text = 'Ñandú, Peñón, Ávila, Güepsa, ¿qué? ¡sí! — “citas” € °C';
    expect(printableText(text)).toEqual({ text, unicode: false });
  });

  it('composes decomposed accents (NFD) into the printable letter', () => {
    expect(printableText('Pe\u0301rez Nun\u0303ez')).toEqual({
      text: 'Pérez Nuñez',
      unicode: false,
    });
  });

  it('keeps other Latin scripts, Greek and Cyrillic, with the embedded Unicode font', () => {
    for (const name of [
      'Łukasz Żółć',
      'Antonín Dvořák',
      'Ştefan Țară',
      'Nguyễn Thị Ánh',
      'Αλέξανδρος',
      'Дмитрий Иванов',
    ]) {
      expect(printableText(name)).toEqual({ text: name, unicode: true });
    }
    expect(printableText('Łukasz', 'Helvetica-Bold').unicode).toBe(true);
  });

  it('prints one "?" per character neither font can draw, or written right to left', () => {
    expect(printableText('Planta 中文 → 🙂 é')).toEqual({
      text: 'Planta ?? → ? é',
      unicode: true,
    });
    // Nothing left that needs the embedded font: the built-in font draws it.
    expect(printableText('דוד محمد राहुल 김민준 👍')).toEqual({
      text: '??? ???? ????? ??? ?',
      unicode: false,
    });
  });

  it('turns line breaks and tabs into spaces and drops other control characters', () => {
    expect(printableText('A\nB\tC\u0000D\u007f').text).toBe('A B CD');
  });
});

/** A text as pdfkit writes a non-ASCII string: UTF-16BE with BOM, PDF string escapes. */
function pdfUtf16(text: string): string {
  return Buffer.from(`\uFEFF${text}`, 'utf16le')
    .swap16()
    .toString('latin1')
    .replace(/[\n\r\t\b\f\\()]/g, (character) =>
      character === '\\' || character === '(' || character === ')'
        ? `\\${character}`
        : JSON.stringify(character).slice(1, -1),
    );
}

describe('formatDuration (as on the Historical Analysis screen)', () => {
  it.each([
    [null, 'N/D'],
    [0, '0 s'],
    [59.9, '59 s'],
    [60, '1 min'],
    [420, '7 min'],
    [3725, '1 h 02 min'],
    [7380, '2 h 03 min'],
    [93_600, '26 h 00 min'],
  ])('%p seconds → %p', (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text);
  });
});

describe('phaseShares (as the screen’s phase chart)', () => {
  it.each([
    [
      [17, 5, 2],
      [71, 21, 8],
    ],
    [
      [1, 1, 1],
      [33, 33, 34],
    ],
    [
      [1, 1, 0],
      [50, 50, 0],
    ],
    [
      [2, 0, 0],
      [100, 0, 0],
    ],
    [
      [0, 0, 0],
      [0, 0, 0],
    ],
  ] as const)('%p → %p', (counts, shares) => {
    expect(phaseShares(counts)).toEqual(shares);
  });
});

describe('reportPdf (SCRUM-329 · F-77, F-78)', () => {
  it('writes a complete PDF document', async () => {
    const pdf = await reportPdf(data());

    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);
    // Document information: a title, and the generation time as creation date.
    const source = (await reportPdf(data(), { compress: false })).toString(
      'latin1',
    );
    expect(source).toMatch(/\/Title \d+ 0 R/);
    // A non-ASCII title is written as UTF-16 (BOM FE FF), as the author.
    const title = source.match(/\/Title (\d+) 0 R/)?.[1];
    expect(source).toContain(
      `\n${title} 0 obj\n(${pdfUtf16('Reporte histórico de fallas Colbits')})\nendobj`,
    );
    expect(source).toContain('(D:20261209150000Z)');
  });

  it('prints the same text compressed (default) and uncompressed', async () => {
    const compressed = await reportPdf(data());
    const plain = await reportPdf(data(), { compress: false });

    expect(compressed.length).toBeLessThan(plain.length);
    expect(pdfTextLines(compressed)).toEqual(pdfTextLines(plain));
  });

  it('prints every header row of the exports, accents included, and declares the active filter (F-78, F-54)', async () => {
    const report = data();
    const text = await printed(report);

    for (const [label, value] of metadataRows(report.metadata)) {
      expect(text).toContain(label);
      expect(text).toContain(String(value));
    }
    expect(text).toContain('Ana María Pérez');
    expect(text).toContain('Subestación: S/E Peñón Ávila (1)');
    expect(text).toContain('Activo (2.5 minutos)');
  });

  it('leaves out the minimum-duration line when the filter is off', async () => {
    const text = await printed(data({ filterActive: false }));
    expect(text).not.toContain('Filtro de duración mínima Activo');
    expect(text).toContain('Filtro de duración mínima: no aplicado.');
  });

  it('wraps a very long name instead of cutting it', async () => {
    const name = `María José ${'Ñandú'.repeat(40)} Pérez`;
    const lines = pdfTextLines(await reportPdf(data({ requestedBy: name })));

    expect(lines.join('').replace(/\s+/g, '')).toContain(
      name.replace(/\s+/g, ''),
    );
    // Wrapped over several lines of the header.
    expect(
      lines.filter((line) => line.includes('Ñandú')).length,
    ).toBeGreaterThan(1);
  });

  it('keeps hostile text as plain text', async () => {
    const text = await printed(
      data({ requestedBy: 'Eve\n(x) Tj\\ <ff> =1+1 中' }),
    );
    expect(text).toContain('Eve (x) Tj\\ <ff> =1+1 ?');
  });

  it('keeps Spanish-only reports in the built-in fonts, embedding no font file', async () => {
    expect(pdfEmbeddedFonts(await reportPdf(data()))).toEqual([]);
  });

  it('prints a requesting user outside Windows-1252 exactly, with the embedded font (F-78)', async () => {
    const name = 'Łukasz Nguyễn Dvořák Ştefan Αλέξανδρος Дмитрий';
    const pdf = await reportPdf(data({ requestedBy: name }), {
      compress: false,
    });

    const lines = pdfTextLines(pdf);
    expect(lines).toContain(name);
    expect(lines).toContain('Solicitado por');
    expect(pdfEmbeddedFonts(pdf)).toEqual([
      expect.stringMatching(/^[A-Z]{6}\+DejaVuSans$/),
    ]);
    // Document properties are UTF-16 (BOM FE FF), so the author keeps every character.
    const utf16 = pdfUtf16(name);
    const source = pdf.toString('latin1');
    const author = source.match(/\/Author (\d+) 0 R/)?.[1];
    expect(source).toContain(`\n${author} 0 obj\n(${utf16})\nendobj`);
  });

  it('wraps a long name in the embedded font, and marks what it cannot draw', async () => {
    const name = `Łukasz ${'Żółć '.repeat(30)}王 Nguyễn`;
    const lines = pdfTextLines(await reportPdf(data({ requestedBy: name })));

    expect(lines.join('').replace(/\s+/g, '')).toContain(
      name.replace('王', '?').replace(/\s+/g, ''),
    );
    expect(lines.filter((line) => line.includes('Żółć')).length).toBeGreaterThan(
      1,
    );
  });

  it('states the counting rule of each section: indicators vs charts', async () => {
    const text = await printed(data());

    expect(text).toContain(INDICATORS_RULE);
    expect(text).toContain(CHARTS_RULE);
    expect(text).toContain(
      'Periodo 2025-04-01 00:00:00 a 2025-04-02 23:59:59 (America/Bogota, fin incluido). Filtro de duración mínima: aplicado.',
    );
    expect(text).toContain(
      'Periodo 2025-04-01 00:00:00 a 2025-04-03 00:00:00 (America/Bogota, fin excluido). Filtro de duración mínima: no aplicado.',
    );
  });

  it('prints the indicators, charts and rankings exactly as the data gives them', async () => {
    const text = await printed(data());

    expect(text).toContain('Total de fallas 7');
    expect(text).toContain('Duración promedio 1 h 02 min');
    expect(text).toContain('Duración máxima 26 h 00 min');
    expect(text).toContain('Tendencia de fallas (intervalos diarios)');
    expect(text).toContain('Aperturas de fusible (5)');
    expect(text).toContain('Ausencias de tensión (2)');
    expect(text).toContain('Los intervalos sombreados son parciales');
    expect(text).toContain('2025-04-01');
    expect(text).toContain('Monofásica 17 (71 %)');
    expect(text).toContain('Bifásica 5 (21 %)');
    expect(text).toContain('Trifásica 2 (8 %)');
    expect(text).toContain('Sin clasificar 1');
    expect(text).toContain('S/E Ñuñoa 1 2');
    expect(text).toContain('Circuito Güepsa (S/E NORTE 1) 7');
    expect(text).toContain('Top 1 de 3 nodos.');
    expect(text).toContain('0000400001 Circuito Güepsa S/E NORTE 1 4');
    expect(text).toContain('Top 2 de 7 fallas.');
    expect(text).toContain('Sigue abierta 45 s');
    expect(text).toContain('R+S Abierta');
    expect(text).toContain('R+S Resuelta');
    expect(text).toContain(
      '2025-04-01 02:00:00 No 2025-04-01 03:02:05 1 h 02 min',
    );
  });

  it('prints "No data" for every empty section of an empty report, without rankings', async () => {
    const text = await printed(empty());

    expect(text.match(/No hay datos para esta selección\./g)).toHaveLength(6);
    expect(text).toContain('Total de fallas 0');
    expect(text).toContain('Duración promedio N/D');
    expect(text).toContain('Todos los elementos autorizados');
    expect(text).not.toContain('Top ');
  });

  it('continues long sections on new pages, with a footer on every page', async () => {
    const pdf = await reportPdf(data({ substations: 80 }));
    const lines = pdfTextLines(pdf);
    const pages = pdfPageCount(pdf);

    expect(pages).toBeGreaterThan(2);
    for (let page = 1; page <= pages; page += 1) {
      expect(lines).toContain(
        `Reporte histórico de fallas Colbits · Página ${page} de ${pages}`,
      );
    }
    expect(lines).toContain('S/E Ñuñoa 80');
  });

  it('gives the same document text for the same data (F-79)', async () => {
    expect(pdfTextLines(await reportPdf(data()))).toEqual(
      pdfTextLines(await reportPdf(data())),
    );
  });
});
