import { ApiProperty } from '@nestjs/swagger';
import { InactivityPeriodDto } from '../../device/dto/inactive-devices.dto';
import { ALERT_TYPES, type AlertType } from '../../faults/fault-alert-types';
import {
  FAULT_CLASSIFICATIONS,
  type FaultClassification,
} from '../../faults/fault-classification';

/** One fault or alarm of the node: a grouped fuse opening or a source alarm episode (F-43). */
export class NodeAlarmDto {
  @ApiProperty({
    example: '12:2026-09-27T20:41:00.000Z',
    description:
      'Stable id: the same one the live fault list gives the fault or alarm while it is open.',
  })
  id: string;

  @ApiProperty({
    enum: ALERT_TYPES,
    example: 'FUSE_OPENING',
    description:
      'FUSE_OPENING for grouped fuse faults (F-48); NO_VOLTAGE, PHASE_LOSS or PHASE_OUT_OF_RANGE for source alarms; FREE_FALL, SOLAR_PANEL_FAILURE, OVERLOAD_UNBALANCE or LOW_ENERGY for device alarms. DEVICE_INACTIVITY is never listed: the silences are in devices.',
  })
  type: AlertType;

  @ApiProperty({
    enum: FAULT_CLASSIFICATIONS,
    nullable: true,
    example: 'BIPHASIC',
    description:
      'Phase classification of a fuse fault (F-48). Null for source alarms and for fuse faults whose phases cannot be classified.',
  })
  classification: FaultClassification | null;

  @ApiProperty({
    example: '0000100002-A-R, 0000100002-A-S',
    description:
      'custom_id of what raised it: the opened fuses of a fuse fault (in opening order), the fuse of a NO_VOLTAGE, FREE_FALL or SOLAR_PANEL_FAILURE alarm, the transformer of a SMAC alarm, or the fuse / transformer of a LOW_ENERGY alarm.',
  })
  source_id: string;

  @ApiProperty({
    type: String,
    enum: ['A', 'B', 'C'],
    nullable: true,
    example: null,
    description:
      'SMAC channel of a PHASE_LOSS or PHASE_OUT_OF_RANGE alarm; null otherwise.',
  })
  channel: 'A' | 'B' | 'C' | null;

  @ApiProperty({
    format: 'date-time',
    example: '2026-09-27T20:41:00.000Z',
    description:
      'Activation: first fuse opening or first SET of the episode (stored time, F-46).',
  })
  start: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
    description:
      'Resolution: last close of the fault or CLEAR of the episode. Null while it is still open.',
  })
  end: string | null;

  @ApiProperty({
    example: 23,
    description:
      'Whole minutes from start to end, or to the moment of the request while it is open (F-63).',
  })
  duration_minutes: number;
}

/** Communication silences of one device installed on the node (F-38, F-39, F-43). */
export class NodeDeviceInactivityDto {
  @ApiProperty({ example: '1301000004', description: 'Current hardware id.' })
  hw_id: string;

  @ApiProperty({
    example: '0000100002-A-R',
    description:
      'custom_id of the fuse (Falcon) or transformer (SMAC) it monitors.',
  })
  source_id: string;

  @ApiProperty({ enum: ['FALCON', 'SMAC'], example: 'FALCON' })
  kind: 'FALCON' | 'SMAC';

  @ApiProperty({
    type: [InactivityPeriodDto],
    description:
      'Every silence that touches [from, to), oldest first and NOT clipped to the range: the client clips them and merges the silences of every device (union, not sum) for the node total (F-74). Empty for a device that reported normally.',
  })
  periods: InactivityPeriodDto[];
}

/** GET /nodes/:name/alarms (F-43, F-74). */
export class NodeAlarmsResponseDto {
  @ApiProperty({ example: '0000100002' })
  node: string;

  @ApiProperty({ format: 'date-time', example: '2026-09-01T00:00:00.000Z' })
  from: string;

  @ApiProperty({ format: 'date-time', example: '2026-10-01T00:00:00.000Z' })
  to: string;

  @ApiProperty({
    type: [NodeAlarmDto],
    description:
      'Faults and alarms of the node active at some moment of [from, to), including the ones that started before from; newest start first; the ones still open have end null.',
  })
  alarms: NodeAlarmDto[];

  @ApiProperty({
    type: [NodeDeviceInactivityDto],
    description: 'Every device installed on the node, by kind and then source.',
  })
  devices: NodeDeviceInactivityDto[];
}
