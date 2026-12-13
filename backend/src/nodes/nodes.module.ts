import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { DeviceModule } from '../device/device.module';
import { FaultsService } from '../faults/faults.service';
import { HistoryModule } from '../history/history.module';
import { ScopeModule } from '../scope/scope.module';
import { Node } from './node.entity';
import { NodeAlarmsService } from './node-alarms.service';
import { NodeDetailService } from './node-detail.service';
import { NodeTelemetryService } from './node-telemetry.service';
import { NodesService } from './nodes.service';
import { NodesController } from './nodes.controller';
import { JwtModule } from '@nestjs/jwt';
import { TokenBlacklist } from '../auth/token-blacklist.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Node, TokenBlacklist]),
    JwtModule.register({}),
    AuthModule,
    ScopeModule,
    // F-43, F-74: the Alarm history tab reuses the history scope and fault engines and the silences.
    HistoryModule,
    DeviceModule,
  ],
  controllers: [NodesController],
  providers: [
    NodesService,
    NodeDetailService,
    NodeTelemetryService,
    NodeAlarmsService,
    // Stateless (only the global ConfigService): device-alert thresholds, as in HistoryModule.
    FaultsService,
  ],
  exports: [NodesService],
})
export class NodesModule {}
