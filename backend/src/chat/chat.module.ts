import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { TokenBlacklist } from '../auth/token-blacklist.entity';
import { User } from '../auth/user.entity';
import { DeviceModule } from '../device/device.module';
import { FaultsModule } from '../faults/faults.module';
import { HistoryModule } from '../history/history.module';
import { Node } from '../nodes/node.entity';
import { ScopeModule } from '../scope/scope.module';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

/**
 * SPEC-CHAT: rule-based assistant. Reuses InactiveDevicesService (DeviceModule), HistoryService
 * (HistoryModule) and ActiveFaultsService (FaultsModule, §13.2); writes nothing (F-87).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Node, User, TokenBlacklist]),
    JwtModule.register({}),
    AuthModule,
    ScopeModule,
    DeviceModule,
    HistoryModule,
    FaultsModule,
  ],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule {}
