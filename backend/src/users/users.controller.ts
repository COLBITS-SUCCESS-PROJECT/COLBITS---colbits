import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AdminGuard } from './admin.guard';
import {
  CreatedUserResponseDto,
  CreateUserDto,
  ReplaceUserScopesDto,
  UpdateUserDto,
  UserResponseDto,
} from './dto/users.dto';
import { UsersService } from './users.service';
import { WelcomeEmailService } from './welcome-email.service';

@Controller('users')
@UseGuards(AuthGuard, RolesGuard, AdminGuard)
@ApiTags('users')
@ApiBearerAuth()
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly welcomeEmail: WelcomeEmailService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List all users and their assigned data scopes (US19 · F-05).',
    description:
      'Restricted to Colbits administrators. Returns every user account (without password hashes) and its assigned scope entities.',
  })
  @ApiOkResponse({ type: [UserResponseDto] })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  findAll(): Promise<UserResponseDto[]> {
    return this.usersService.findAll();
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get a single user and their assigned data scopes (US19 · F-05).',
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  findOne(@Param('id', ParseIntPipe) id: number): Promise<UserResponseDto> {
    return this.usersService.findOne(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Create a new consultation user with optional scope assignments (US19 · F-03, F-05, F-07, F-08, F-09).',
    description:
      'Always creates a consultation user: the platform has a single Colbits administrator, created by the seed script (F-03). A request that tries to create a Colbits administrator is rejected with 400. full_name is required (SCRUM-304): it is trimmed, and a missing, null, empty or whitespace-only value, or one longer than 100 characters, is rejected with 400. Hashes the password with bcrypt (NF-04) and stores any initial scope assignments (zone, substation, circuit, node or device). Then emails the user their username and temporary password, in Spanish and English; `welcome_email_sent` says whether the email went out (a failed email does not undo the creation).',
  })
  @ApiCreatedResponse({ type: CreatedUserResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto })
  async create(@Body() dto: CreateUserDto): Promise<CreatedUserResponseDto> {
    const user = await this.usersService.create(dto);
    // Only after the account is saved; create() has already validated the password.
    const welcome_email_sent = await this.welcomeEmail.send(user, dto.password);
    return { ...user, welcome_email_sent };
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Modify an existing user account or its scope assignments (US19 · F-03, F-05, F-08, F-09).',
    description:
      "A user's role cannot be changed: a body with a `role` field is rejected with 400, even when it repeats the current role (F-03). full_name is optional; when sent it replaces the stored name and cannot clear it: a null, empty or whitespace-only value, or one longer than 100 characters, is rejected with 400 (SCRUM-304). Rejects deactivating the last active Colbits administrator (CU-06 flow 2a).",
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
  ): Promise<UserResponseDto> {
    return this.usersService.update(id, dto);
  }

  @Patch(':id/deactivate')
  @ApiOperation({
    summary: 'Deactivate a user account (US19 · F-05, CU-06).',
    description:
      'Sets is_active to false so the account can no longer log in or resolve scope. Rejects deactivating the last active Colbits administrator (CU-06 flow 2a).',
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  deactivate(@Param('id', ParseIntPipe) id: number): Promise<UserResponseDto> {
    return this.usersService.deactivate(id);
  }

  @Put(':id/scopes')
  @ApiOperation({
    summary:
      'Assign or replace a consultation user data scope by zone, substation, circuit, node or device (US19 · F-08, F-09).',
    description:
      'The same zone, substation, circuit, node or device can be assigned to multiple consultation users (F-09).',
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  assignScopes(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ReplaceUserScopesDto,
  ): Promise<UserResponseDto> {
    return this.usersService.assignScopes(id, body?.scopes);
  }
}
