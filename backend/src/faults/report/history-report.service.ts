import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../auth/user.entity';
import {
  BOGOTA_UTC_OFFSET_MINUTES,
  HISTORY_TIMEZONE,
} from '../../history/history-buckets';
import {
  HistoryService,
  type HistoryArea,
  type TransformerHistoryArea,
} from '../../history/history.service';
import { Node } from '../../nodes/node.entity';
import { ScopeContext } from '../../scope/scope.types';
import { FaultIndicatorsResponseDto } from '../dto/fault-indicators.dto';
import {
  FaultIndicatorsQuery,
  FaultIndicatorsService,
} from '../fault-indicators.service';
import { FaultsService } from '../faults.service';
import {
  COVERAGE_DEVICES_SQL,
  COVERAGE_RECORDS_SQL,
  type CoverageDeviceRow,
  type CoverageRecordsRow,
} from './coverage-queries';
import {
  type CoverageDevice,
  type CoverageThresholdsMs,
  type DataCoverage,
  dataCoverage,
} from './data-coverage';
import { chartQuery, type PdfReportData, pdfReportData } from './pdf-report-data';
import {
  REPORT_FILTER_NAME_SQL,
  type ReportFilter,
  type ReportFilterNameRow,
  reportSelection,
} from './report-selection';

const HOUR_MS = 3_600_000;
const DEFAULT_FALCON_INACTIVITY_HOURS = 9;
const DEFAULT_SMAC_INACTIVITY_HOURS = 3;

/**
 * What data_coverage measures (DEC-EXP §1, confirmed by Colbits on 2026-12-15), with the configured
 * inactivity thresholds in hours. See data-coverage.ts.
 */
export function dataCoverageDefinition(
  falconHours: number,
  smacHours: number,
): string {
  return (
    'Porcentaje del tiempo con datos de los dispositivos del alcance, por separado para Falcon y ' +
    'SMAC, desde el inicio del periodo hasta su fin o la hora del reporte, lo que ocurra primero. ' +
    'Un registro cuenta como dato presente hasta que se supera el umbral de inactividad del ' +
    `dispositivo (Falcon ${falconHours} h, SMAC ${smacHours} h). Cada dispositivo cuenta desde ` +
    'que empieza a reportar (o desde su alta si nunca ha reportado) y, si fue retirado, hasta su ' +
    'último registro más el umbral. N/D cuando no hay dispositivos o el periodo no ha comenzado.'
  );
}

/** What one exported row is (DEC-EXP §2, confirmed by Colbits on 2026-12-15). */
export const REPORT_ROW_DEFINITION =
  'Una fila por falla de fusible agrupada (aperturas de R, S y T del mismo juego de fusibles ' +
  'dentro de la ventana de agrupación) que se superpone con el periodo, aunque haya iniciado ' +
  'antes, tras el filtro de duración mínima cuando está activo. Una falla aún abierta se mide ' +
  'hasta la hora de generación del reporte.';

export const REPORT_SCOPE_NOTE =
  'Solo se incluyen datos dentro del alcance del usuario solicitante, en filas, totales y ' +
  'agregados. Las asignaciones por dispositivo restringen las fallas y la cobertura a los ' +
  'dispositivos autorizados.';

export interface ReportFilterMetadata extends ReportFilter {
  name: string;
}

export interface ReportDataCoverage extends DataCoverage {
  definition: string;
}

export interface HistoryReportMetadata {
  /** full_name of the requesting user, or the username when it has none. */
  requested_by: string;
  /** Bogotá local time with its offset (-05:00). */
  generated_at: string;
  timezone: typeof HISTORY_TIMEZONE;
  /** Inclusive period, Bogotá local time with its offset. */
  period: { from: string; to: string };
  /** null: the whole scope of the user. */
  filter: ReportFilterMetadata | null;
  grouping_window_minutes: number;
  minimum_duration_filter: { active: boolean; threshold_minutes: number };
  data_coverage: ReportDataCoverage;
  row_definition: { text: string };
  scope_note: string;
}

/** The data every history export (CSV, XLSX and later PDF) is built from. */
export interface HistoryReport {
  metadata: HistoryReportMetadata;
  indicators: FaultIndicatorsResponseDto;
}

/**
 * SCRUM-327 · US25 (F-76, F-78, F-79, F-80): data of a history report for the current selection.
 *
 * Scope (F-10, F-08): the area comes from HistoryService.resolveArea / resolveTransformerArea, so a
 * device-level user only reads the authorized fuses and transformers (faults, phases, totals and
 * coverage), and an unknown or unauthorized filter is a 404 whose name is never read. Faults keep
 * the GET /faults/indicators semantics (FaultIndicatorsService.indicatorsForArea).
 * One `now` is used for the indicators, the coverage and generated_at.
 */
@Injectable()
export class HistoryReportService {
  constructor(
    @InjectRepository(Node)
    private readonly nodesRepository: Repository<Node>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly historyService: HistoryService,
    private readonly faultIndicatorsService: FaultIndicatorsService,
    private readonly faultsService: FaultsService,
    private readonly configService: ConfigService,
  ) {}

  async build(
    userId: number,
    scope: ScopeContext,
    query: FaultIndicatorsQuery,
    now: Date = new Date(),
  ): Promise<HistoryReport> {
    const { filter, selection } = reportSelection(query);
    const requestedBy = await this.requestedBy(userId);

    const area = await this.historyService.resolveArea(scope, selection);
    const transformerArea = await this.historyService.resolveTransformerArea(
      scope,
      selection,
    );
    const filterMetadata =
      filter === null ? null : await this.filterMetadata(filter);

    const indicators = await this.faultIndicatorsService.indicatorsForArea(
      area,
      query,
      now,
    );

    const end = query.to.getTime() < now.getTime() ? query.to : now;
    const thresholdHours = {
      falcon: this.hours('FALCON_INACTIVITY_HOURS', DEFAULT_FALCON_INACTIVITY_HOURS),
      smac: this.hours('SMAC_INACTIVITY_HOURS', DEFAULT_SMAC_INACTIVITY_HOURS),
    };
    const coverage = await this.coverage(
      area,
      transformerArea,
      { falcon: thresholdHours.falcon * HOUR_MS, smac: thresholdHours.smac * HOUR_MS },
      query.from,
      end,
    );

    return {
      metadata: {
        requested_by: requestedBy,
        generated_at: toBogotaIso(now),
        timezone: HISTORY_TIMEZONE,
        period: { from: toBogotaIso(query.from), to: toBogotaIso(query.to) },
        filter: filterMetadata,
        grouping_window_minutes: this.faultsService.getGroupingWindowMinutes(),
        minimum_duration_filter: {
          active: indicators.minimum_duration_filter.active,
          threshold_minutes: indicators.minimum_duration_filter.threshold_minutes,
        },
        data_coverage: {
          ...coverage,
          definition: dataCoverageDefinition(
            thresholdHours.falcon,
            thresholdHours.smac,
          ),
        },
        row_definition: { text: REPORT_ROW_DEFINITION },
        scope_note: REPORT_SCOPE_NOTE,
      },
      indicators,
    };
  }

  /**
   * SCRUM-329 · US26: the data of the PDF report. build() first (scope, 404 and 400 rules, metadata
   * and indicators), then the charts from HistoryService.history over chartQuery, with the same now.
   */
  async buildPdfData(
    userId: number,
    scope: ScopeContext,
    query: FaultIndicatorsQuery,
    now: Date = new Date(),
  ): Promise<PdfReportData> {
    const report = await this.build(userId, scope, query, now);
    const charts = chartQuery(query, reportSelection(query).selection);
    const history = await this.historyService.history(scope, charts, now);
    return pdfReportData(report, history, {
      from: toBogotaIso(charts.from),
      to: toBogotaIso(charts.to),
    });
  }

  private async requestedBy(userId: number): Promise<string> {
    const user = await this.usersRepository.findOne({
      where: { id: userId },
      select: { id: true, username: true, full_name: true },
    });
    if (user === null) throw new UnauthorizedException('Invalid user identity');

    const fullName = user.full_name?.trim();
    return fullName ? fullName : user.username;
  }

  private async filterMetadata(
    filter: ReportFilter,
  ): Promise<ReportFilterMetadata> {
    const [row]: ReportFilterNameRow[] = await this.nodesRepository.query(
      REPORT_FILTER_NAME_SQL,
      [filter.type, filter.id],
    );
    return { ...filter, name: row?.name ?? filter.id };
  }

  /**
   * The fuses and transformers of the area, installed or not, and their records (DEC-EXP §1).
   * The two areas share their nodes (both come from resolveNodes for the same selection).
   */
  private async coverage(
    area: HistoryArea,
    transformerArea: TransformerHistoryArea,
    thresholds: CoverageThresholdsMs,
    from: Date,
    end: Date,
  ): Promise<DataCoverage> {
    const deviceRows: CoverageDeviceRow[] =
      area.nodes.length === 0
        ? []
        : await this.nodesRepository.query(COVERAGE_DEVICES_SQL, [
            [...area.nodes],
            area.fuses === null ? null : [...area.fuses],
            transformerArea.transformers === null
              ? null
              : [...transformerArea.transformers],
            from.toISOString(),
            thresholds.falcon / 1000,
            thresholds.smac / 1000,
          ]);

    if (deviceRows.length === 0 || end.getTime() <= from.getTime()) {
      return dataCoverage(toDevices(deviceRows, []), thresholds, from, end);
    }

    const fuses = idsOf(deviceRows, 'falcon');
    const transformers = idsOf(deviceRows, 'smac');
    const recordRows: CoverageRecordsRow[] = await this.nodesRepository.query(
      COVERAGE_RECORDS_SQL,
      [
        fuses,
        [...new Set(transformers.map((id) => id.slice(0, 10)))],
        transformers,
        from.toISOString(),
        end.toISOString(),
        thresholds.falcon / 1000,
        thresholds.smac / 1000,
      ],
    );

    return dataCoverage(
      toDevices(deviceRows, recordRows),
      thresholds,
      from,
      end,
    );
  }

  /** Same rule as the device services: a positive number of hours from the config, or the default. */
  private hours(key: string, fallback: number): number {
    const configured = Number(this.configService.get(key));
    return Number.isFinite(configured) && configured > 0
      ? configured
      : fallback;
  }
}

function idsOf(
  rows: readonly CoverageDeviceRow[],
  kind: CoverageDeviceRow['kind'],
): string[] {
  return rows.filter((row) => row.kind === kind).map((row) => row.custom_id);
}

function toDevices(
  deviceRows: readonly CoverageDeviceRow[],
  recordRows: readonly CoverageRecordsRow[],
): CoverageDevice[] {
  const records = new Map(
    recordRows.map((row) => [`${row.kind}:${row.custom_id}`, row]),
  );
  return deviceRows.map((device) => {
    const row = records.get(`${device.kind}:${device.custom_id}`);
    return {
      kind: device.kind,
      customId: device.custom_id,
      installed: device.installed,
      createdAt: new Date(device.created_at),
      hasEarlierRecord: device.has_earlier_record,
      records:
        row === undefined
          ? undefined
          : {
              first: new Date(row.first_at),
              last: new Date(row.last_at),
              gaps: row.gaps.map(([previous, next]) => ({
                previous: new Date(previous),
                next: new Date(next),
              })),
            },
    };
  });
}

/** ISO 8601 in Bogotá local time with its fixed offset, e.g. 2026-12-09T08:30:00.000-05:00. */
export function toBogotaIso(instant: Date): string {
  const local = new Date(
    instant.getTime() + BOGOTA_UTC_OFFSET_MINUTES * 60_000,
  ).toISOString();
  return `${local.slice(0, -1)}${offsetSuffix(BOGOTA_UTC_OFFSET_MINUTES)}`;
}

function offsetSuffix(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const absolute = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absolute / 60)).padStart(2, '0');
  const minutes = String(absolute % 60).padStart(2, '0');
  return `${sign}${hours}:${minutes}`;
}
