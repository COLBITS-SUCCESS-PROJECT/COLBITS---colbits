import { ApiProperty } from '@nestjs/swagger';

export class ChangePasswordDto {
  @ApiProperty({
    example: 'Tmp-7Qx!2pLm',
    format: 'password',
    description: 'The password the account uses now.',
  })
  current_password: string;

  @ApiProperty({
    example: 'NewStrongPassword123!',
    format: 'password',
    description:
      '8 to 72 bytes, different from the current one. Stored only as a salted bcrypt hash (NF-04).',
  })
  new_password: string;
}
