import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { frontendUrl } from '../mail/frontend-url';
import { MailService } from '../mail/mail.service';
import { welcomeEmail } from './welcome-email';

/** Frontend login page (frontend ROUTES.login). */
export const LOGIN_PAGE_PATH = '/login';

/**
 * F-07: emails a new consultation user their username and temporary password. Never throws: the
 * account is already saved, so a failed email only makes the answer say `welcome_email_sent: false`
 * and the administrator shares the password another way.
 */
@Injectable()
export class WelcomeEmailService {
  private readonly logger = new Logger(WelcomeEmailService.name);
  private readonly loginUrl: string;

  constructor(
    private readonly mail: MailService,
    config: ConfigService,
  ) {
    this.loginUrl = `${frontendUrl(config)}${LOGIN_PAGE_PATH}`;
  }

  /** True when the SMTP server accepted the email. */
  async send(
    user: { id: number; username: string; full_name: string | null },
    temporaryPassword: string,
  ): Promise<boolean> {
    try {
      await this.mail.send(
        welcomeEmail({
          to: user.username,
          name: user.full_name,
          temporaryPassword,
          loginUrl: this.loginUrl,
        }),
      );
      return true;
    } catch (error) {
      // Never log the password.
      this.logger.error(
        `Could not send the welcome email of user ${user.id}: ${(error as Error)?.message}`,
      );
      return false;
    }
  }
}
