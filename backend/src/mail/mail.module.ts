import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createMailTransport,
  MAIL_FROM,
  MAIL_TRANSPORT,
  mailSettings,
  MailService,
} from './mail.service';

@Module({
  providers: [
    {
      provide: MAIL_FROM,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => mailSettings(config)?.from ?? null,
    },
    {
      provide: MAIL_TRANSPORT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        createMailTransport(mailSettings(config)),
    },
    MailService,
  ],
  exports: [MailService],
})
export class MailModule {}
