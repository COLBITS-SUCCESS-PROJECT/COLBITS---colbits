import { ApiProperty } from '@nestjs/swagger';

/** Why a link cannot be used: unknown (or its account is inactive), expired, or already used. */
export const RESET_LINK_PROBLEMS = ['invalid', 'expired', 'used'] as const;
export type ResetLinkProblem = (typeof RESET_LINK_PROBLEMS)[number];

export class PasswordResetSentDto {
  @ApiProperty({
    example: 'operator@client.co',
    description:
      'Address the recovery email was sent to: the account username.',
  })
  email: string;

  @ApiProperty({
    example: '2026-12-13T21:00:00.000Z',
    description: 'When the link stops working.',
  })
  expires_at: string;
}

export class PasswordResetTokenDto {
  @ApiProperty({
    example: 'q1QZ2v1o2mJ0x3Jxk1yT9g5Yb8cP3kXfE0bq7mHn2s4',
    description: 'Token from the link in the recovery email.',
  })
  token: string;
}

export class ConfirmPasswordResetDto extends PasswordResetTokenDto {
  @ApiProperty({
    example: 'NewStrongPassword123!',
    format: 'password',
    description:
      'New password, 8 to 72 bytes. Stored only as a salted bcrypt hash (NF-04).',
  })
  password: string;
}

export class PasswordResetTokenStatusDto {
  @ApiProperty({ example: true })
  valid: true;

  @ApiProperty({ example: '2026-12-13T21:00:00.000Z' })
  expires_at: string;
}

export class PasswordResetDoneDto {
  @ApiProperty({ example: 'Password updated' })
  message: string;
}

export class ResetLinkErrorDto {
  @ApiProperty({ example: 400 })
  statusCode: number;

  @ApiProperty({
    example: 'This password reset link has expired',
  })
  message: string;

  @ApiProperty({ example: 'Bad Request' })
  error: string;

  @ApiProperty({ enum: [...RESET_LINK_PROBLEMS], example: 'expired' })
  reason: ResetLinkProblem;
}
