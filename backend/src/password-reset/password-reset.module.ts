import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { TokenBlacklist } from '../auth/token-blacklist.entity';
import { User } from '../auth/user.entity';
import { MailModule } from '../mail/mail.module';
import { AdminGuard } from '../users/admin.guard';
import {
  PasswordResetController,
  UserPasswordResetController,
} from './password-reset.controller';
import { PasswordResetService } from './password-reset.service';

// Same guard wiring as UsersModule: AuthGuard reads the blacklist and verifies the JWT here.
@Module({
  imports: [
    TypeOrmModule.forFeature([User, TokenBlacklist]),
    JwtModule.register({}),
    AuthModule,
    MailModule,
  ],
  controllers: [UserPasswordResetController, PasswordResetController],
  providers: [PasswordResetService, AdminGuard],
})
export class PasswordResetModule {}
