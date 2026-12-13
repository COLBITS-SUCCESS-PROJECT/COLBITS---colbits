import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AdminGuard } from '../users/admin.guard';
import {
  ConfirmPasswordResetDto,
  PasswordResetDoneDto,
  PasswordResetSentDto,
  PasswordResetTokenDto,
  PasswordResetTokenStatusDto,
  ResetLinkErrorDto,
} from './dto/password-reset.dto';
import { PasswordResetService } from './password-reset.service';

/** The administrator's action in User Management (F-05). */
@Controller('users')
@UseGuards(AuthGuard, RolesGuard, AdminGuard)
@ApiTags('users')
@ApiBearerAuth()
export class UserPasswordResetController {
  constructor(private readonly passwordReset: PasswordResetService) {}

  @Post(':id/password-reset')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Email a password reset link to a consultation user (F-05, NF-04).',
    description:
      'Restricted to Colbits administrators. Sends the recovery email, in Spanish and English, to the address of the account (its username). The link works once and for PASSWORD_RESET_LINK_MINUTES (60 by default); sending a new one makes every earlier link invalid. 400 for a Colbits administrator account, 409 for an inactive account, 503 when the email cannot be sent (no link stays valid then).',
  })
  @ApiOkResponse({ type: PasswordResetSentDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: ErrorResponseDto })
  sendLink(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<PasswordResetSentDto> {
    return this.passwordReset.sendLink(id);
  }
}

/** The recipient's side: the page the email links to. No session needed. */
@Controller('auth/password-reset')
@ApiTags('auth')
export class PasswordResetController {
  constructor(private readonly passwordReset: PasswordResetService) {}

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Check a password reset link before asking for the new password.',
    description:
      'The token goes in the body, not the URL, so it does not reach server logs. 400 with `reason` invalid, expired or used when the link cannot be used.',
  })
  @ApiOkResponse({ type: PasswordResetTokenStatusDto })
  @ApiBadRequestResponse({ type: ResetLinkErrorDto })
  verify(
    @Body() body: PasswordResetTokenDto,
  ): Promise<PasswordResetTokenStatusDto> {
    return this.passwordReset.verify(body?.token);
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Set a new password with a password reset link (F-05, NF-04).',
    description:
      'Stores the password as a salted bcrypt hash, uses the link up, closes every open session of the account and clears any login lock. The old password stops working. 400 with `reason` invalid, expired or used for a link that cannot be used, or without `reason` for a password that is too short or too long (the link is not used up then).',
  })
  @ApiOkResponse({ type: PasswordResetDoneDto })
  @ApiBadRequestResponse({ type: ResetLinkErrorDto })
  confirm(
    @Body() body: ConfirmPasswordResetDto,
  ): Promise<PasswordResetDoneDto> {
    return this.passwordReset.reset(body?.token, body?.password);
  }
}
