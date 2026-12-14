import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { TokenBlacklist } from '../auth/token-blacklist.entity';
import { User } from '../auth/user.entity';
import { HistoryModule } from '../history/history.module';
import { Node } from '../nodes/node.entity';
import { ScopeModule } from '../scope/scope.module';
import { ActiveFaultsService } from './active-faults.service';
import { FaultIndicatorsService } from './fault-indicators.service';
import { FaultsController } from './faults.controller';
import { FaultsService } from './faults.service';
import { HistoryReportService } from './report/history-report.service';

/**
 * HistoryModule is imported for HistoryService (device-level scope resolution of the history
 * report, SCRUM-327). It does not import FaultsModule, so there is no module cycle.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Node, TokenBlacklist, User]),
    JwtModule.register({}),
    AuthModule,
    ScopeModule,
    HistoryModule,
  ],
  controllers: [FaultsController],
  providers: [
    FaultsService,
    ActiveFaultsService,
    FaultIndicatorsService,
    HistoryReportService,
  ],
  // SPEC-CHAT §13.2: the chat reads the SMAC phase alarms (active and resolved).
  exports: [ActiveFaultsService],
})
export class FaultsModule {}
