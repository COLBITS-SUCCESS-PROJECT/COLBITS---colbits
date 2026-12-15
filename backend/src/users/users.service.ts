import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { EntityManager, Repository } from 'typeorm';
import {
  CLOSE_USER_SESSIONS_SQL,
  RESET_FAILED_LOGINS_SQL,
} from '../auth/session-security';
import { User } from '../auth/user.entity';
import { UserScope } from '../scope/user-scope.entity';
import {
  CreateUserDto,
  FULL_NAME_MAX_LENGTH,
  SCOPE_ENTITY_TYPES,
  ScopeAssignmentDto,
  ScopeEntityType,
  UpdateUserDto,
  UserResponseDto,
  UserRole,
} from './dto/users.dto';

const BCRYPT_ROUNDS = 10;

/**
 * F-03: the platform has a single Colbits administrator, created only by the seed script. Every
 * user created through the API is a consultation user, and no user's role can be changed.
 */
const CONSULTATION_ROLE: UserRole = 'consultation user';

/**
 * SCRUM-301: the scope assignments, among the given ones, whose entity does not exist, in the
 * order they were given. Each level is matched the way applyNodeScope matches it, so only an
 * assignment the scope can resolve is accepted: a zone, substation or circuit by id, a node by
 * name, and a device by the custom_id or current_hw_id of a fuse or a transformer.
 */
const MISSING_SCOPE_ENTITIES_SQL = `
  SELECT t.entity_type, t.entity_id
  FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS t(entity_type, entity_id, position)
  WHERE NOT CASE t.entity_type
    WHEN 'zone' THEN EXISTS (
      SELECT 1 FROM public.zones z WHERE z.id::text = t.entity_id)
    WHEN 'substation' THEN EXISTS (
      SELECT 1 FROM public.substations s WHERE s.id::text = t.entity_id)
    WHEN 'circuit' THEN EXISTS (
      SELECT 1 FROM public.circuits c WHERE c.id::text = t.entity_id)
    WHEN 'node' THEN EXISTS (
      SELECT 1 FROM public.nodes n WHERE n.name = t.entity_id)
    WHEN 'device' THEN (
      EXISTS (
        SELECT 1 FROM public.fuses f
        WHERE f.custom_id = t.entity_id OR f.current_hw_id = t.entity_id)
      OR EXISTS (
        SELECT 1 FROM public.trafos tr
        WHERE tr.custom_id = t.entity_id OR tr.current_hw_id = t.entity_id))
    ELSE FALSE
  END
  ORDER BY t.position
`;

/** What one unit of work reads and writes through: a transaction's manager and repositories. */
interface UsersTx {
  manager: EntityManager;
  users: Repository<User>;
  scopes: Repository<UserScope>;
}

/**
 * Whether the raw request body carries its own `role` key. The request DTOs no longer declare
 * `role`, but there is no validation pipe that strips undeclared fields, so the body is checked
 * here. Only own keys count: a JSON `__proto__` member cannot supply one.
 */
function submittedRole(body: unknown): { role: unknown } | null {
  if (
    typeof body === 'object' &&
    body !== null &&
    Object.prototype.hasOwnProperty.call(body, 'role')
  ) {
    return { role: (body as { role: unknown }).role };
  }
  return null;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(UserScope)
    private readonly userScopesRepository: Repository<UserScope>,
  ) {}

  async findAll(): Promise<UserResponseDto[]> {
    const [users, allScopes] = await Promise.all([
      this.usersRepository.find({ order: { id: 'ASC' } }),
      this.userScopesRepository.find({ order: { id: 'ASC' } }),
    ]);

    const scopesByUser = new Map<number, ScopeAssignmentDto[]>();
    for (const row of allScopes) {
      const list = scopesByUser.get(row.user_id) ?? [];
      list.push({
        entity_type: row.entity_type as ScopeEntityType,
        entity_id: row.entity_id,
      });
      scopesByUser.set(row.user_id, list);
    }

    return users.map((user) =>
      this.toResponseDto(user, scopesByUser.get(user.id) ?? []),
    );
  }

  async findOne(id: number): Promise<UserResponseDto> {
    const tx = this.defaultTx();
    const user = await this.requireUser(tx, id);
    const scopes = await this.scopesOf(tx, user.id);
    return this.toResponseDto(user, scopes);
  }

  async create(dto: CreateUserDto): Promise<UserResponseDto> {
    const username = this.validateUsername(dto.username);
    const password = this.validatePassword(dto.password);
    this.rejectCreateRole(dto);
    // SCRUM-340: required on creation. Checked after the role, so a forbidden role keeps its F-03 answer.
    const full_name = this.validateFullName(dto.full_name);
    const normalizedScopes = this.validateScopes(dto.scopes ?? []);

    // SCRUM-301: the user and its scopes are written together, or not at all.
    return this.inTransaction(async (tx) => {
      const existing = await tx.users.findOne({
        where: { username },
      });
      if (existing) {
        throw new ConflictException('Username already exists');
      }
      await this.ensureScopeEntitiesExist(tx, normalizedScopes);

      const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
      const created = tx.users.create({
        username,
        full_name,
        password_hash,
        role: CONSULTATION_ROLE,
        is_active: true,
      });
      const saved = await tx.users.save(created);

      const savedScopes = await this.replaceScopesInternal(
        tx,
        saved.id,
        normalizedScopes,
      );
      return this.toResponseDto(saved, savedScopes);
    });
  }

  async update(id: number, dto: UpdateUserDto): Promise<UserResponseDto> {
    // SCRUM-301: the account changes and the scope replacement are written together, or not at all.
    return this.inTransaction(async (tx) => {
      const user = await this.requireUser(tx, id);

      // F-03: no role change, not even to the current role. Checked before any write.
      if (submittedRole(dto)) {
        throw new BadRequestException(
          'role cannot be changed: the platform has a single Colbits administrator (F-03)',
        );
      }

      const isAdmin = user.role === 'Colbits administrator';
      // SCRUM-340: optional, but a name that is sent cannot clear the stored one (null included).
      const nextFullName =
        dto.full_name !== undefined
          ? this.validateFullName(dto.full_name)
          : undefined;
      const nextActive =
        dto.is_active !== undefined
          ? this.validateBoolean(dto.is_active, 'is_active')
          : user.is_active;
      // Validated before any write. An administrator never keeps scope assignments, so the
      // scopes submitted for one are not read.
      const nextScopes =
        !isAdmin && dto.scopes !== undefined
          ? this.validateScopes(dto.scopes)
          : undefined;

      // CU-06 flow 2a: prevent deactivating the last active Colbits administrator
      if (isAdmin && user.is_active && !nextActive) {
        await this.ensureNotLastActiveAdmin(tx);
      }

      if (dto.username !== undefined) {
        const username = this.validateUsername(dto.username);
        if (username !== user.username) {
          const collision = await tx.users.findOne({
            where: { username },
          });
          if (collision && collision.id !== user.id) {
            throw new ConflictException('Username already exists');
          }
          user.username = username;
        }
      }

      if (nextFullName !== undefined) {
        user.full_name = nextFullName;
      }

      if (dto.password !== undefined) {
        const password = this.validatePassword(dto.password);
        user.password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
      }

      if (nextScopes) {
        await this.ensureScopeEntitiesExist(tx, nextScopes);
      }

      user.is_active = nextActive;

      const saved = await tx.users.save(user);

      if (dto.password !== undefined) {
        await this.afterTemporaryPassword(tx, saved.id);
      }

      let scopes: ScopeAssignmentDto[];
      if (isAdmin) {
        scopes = await this.replaceScopesInternal(tx, saved.id, []);
      } else if (nextScopes) {
        scopes = await this.replaceScopesInternal(tx, saved.id, nextScopes);
      } else {
        scopes = await this.scopesOf(tx, saved.id);
      }

      return this.toResponseDto(saved, scopes);
    });
  }

  async deactivate(id: number): Promise<UserResponseDto> {
    const tx = this.defaultTx();
    const user = await this.requireUser(tx, id);

    if (user.role === 'Colbits administrator' && user.is_active) {
      await this.ensureNotLastActiveAdmin(tx);
    }

    user.is_active = false;
    const saved = await tx.users.save(user);
    const scopes = await this.scopesOf(tx, saved.id);
    return this.toResponseDto(saved, scopes);
  }

  async assignScopes(id: number, scopes: unknown): Promise<UserResponseDto> {
    // SCRUM-301: the old assignments are deleted and the new ones inserted together, or not at all.
    return this.inTransaction(async (tx) => {
      const user = await this.requireUser(tx, id);
      if (user.role === 'Colbits administrator') {
        throw new BadRequestException(
          'Colbits administrators have unrestricted access and do not use scope assignments',
        );
      }

      const normalized = this.validateScopes(scopes);
      await this.ensureScopeEntitiesExist(tx, normalized);
      const savedScopes = await this.replaceScopesInternal(
        tx,
        user.id,
        normalized,
      );
      return this.toResponseDto(user, savedScopes);
    });
  }

  /**
   * F-05: the administrator gave the user a new temporary password to share with them. Sessions
   * opened with the old one end, and a lock from failed logins is lifted so the user can log in.
   */
  private async afterTemporaryPassword(
    tx: UsersTx,
    userId: number,
  ): Promise<void> {
    await tx.manager.query(CLOSE_USER_SESSIONS_SQL, [userId]);
    await tx.manager.query(RESET_FAILED_LOGINS_SQL, [userId]);
  }

  /** Runs `work` in one database transaction: an error thrown inside it rolls every write back. */
  private inTransaction<T>(work: (tx: UsersTx) => Promise<T>): Promise<T> {
    return this.usersRepository.manager.transaction((manager) =>
      work({
        manager,
        users: manager.getRepository(User),
        scopes: manager.getRepository(UserScope),
      }),
    );
  }

  /** The injected repositories, for the operations that read or write a single row. */
  private defaultTx(): UsersTx {
    return {
      manager: this.usersRepository.manager,
      users: this.usersRepository,
      scopes: this.userScopesRepository,
    };
  }

  /**
   * SCRUM-301: rejects with 400 the assignments whose zone, substation, circuit, node or device
   * does not exist, naming every one of them.
   */
  private async ensureScopeEntitiesExist(
    tx: UsersTx,
    scopes: ScopeAssignmentDto[],
  ): Promise<void> {
    if (scopes.length === 0) return;
    const missing: Array<{ entity_type: string; entity_id: string }> =
      await tx.manager.query(MISSING_SCOPE_ENTITIES_SQL, [
        scopes.map((scope) => scope.entity_type),
        scopes.map((scope) => scope.entity_id),
      ]);
    if (missing.length > 0) {
      throw new BadRequestException(
        `Scope entities not found: ${missing
          .map((row) => `${row.entity_type} ${row.entity_id}`)
          .join(', ')}`,
      );
    }
  }

  private async requireUser(tx: UsersTx, id: number): Promise<User> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new BadRequestException('Invalid user id');
    }
    const user = await tx.users.findOne({ where: { id } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  private async ensureNotLastActiveAdmin(tx: UsersTx): Promise<void> {
    const activeAdmins = await tx.users.count({
      where: { role: 'Colbits administrator', is_active: true },
    });
    if (activeAdmins <= 1) {
      throw new BadRequestException(
        'Cannot deactivate or demote the last active Colbits administrator',
      );
    }
  }

  private async scopesOf(
    tx: UsersTx,
    userId: number,
  ): Promise<ScopeAssignmentDto[]> {
    const rows = await tx.scopes.find({
      where: { user_id: userId },
      order: { id: 'ASC' },
    });
    return rows.map((row) => ({
      entity_type: row.entity_type as ScopeEntityType,
      entity_id: row.entity_id,
    }));
  }

  private async replaceScopesInternal(
    tx: UsersTx,
    userId: number,
    scopes: ScopeAssignmentDto[],
  ): Promise<ScopeAssignmentDto[]> {
    await tx.scopes.delete({ user_id: userId });
    if (scopes.length === 0) {
      return [];
    }
    const entities = scopes.map((scope) =>
      tx.scopes.create({
        user_id: userId,
        entity_type: scope.entity_type,
        entity_id: scope.entity_id,
      }),
    );
    await tx.scopes.save(entities);
    return scopes;
  }

  private validateUsername(value: unknown): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new BadRequestException('username must be a non-empty string');
    }
    return value.trim();
  }

  /**
   * SCRUM-340: a person's name. Surrounding spaces are removed; null, non-strings, empty or
   * whitespace-only values and names over FULL_NAME_MAX_LENGTH characters are rejected.
   */
  private validateFullName(value: unknown): string {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed.length === 0 || trimmed.length > FULL_NAME_MAX_LENGTH) {
      throw new BadRequestException(
        `full_name must be a non-empty string of at most ${FULL_NAME_MAX_LENGTH} characters`,
      );
    }
    return trimmed;
  }

  private validatePassword(value: unknown): string {
    if (typeof value !== 'string' || value.length < 6) {
      throw new BadRequestException(
        'password must be a string of at least 6 characters',
      );
    }
    return value;
  }

  /**
   * F-03 on POST /users: a body without `role` is accepted, and so is 'consultation user' (the
   * frontend still sends it). Any other value is rejected: 'Colbits administrator' because a second
   * administrator cannot be created, and anything else (null, other strings, other types) because
   * it is not a role.
   */
  private rejectCreateRole(dto: CreateUserDto): void {
    const submitted = submittedRole(dto);
    if (!submitted || submitted.role === CONSULTATION_ROLE) return;
    if (submitted.role === 'Colbits administrator') {
      throw new BadRequestException(
        'A second Colbits administrator cannot be created: new users are always consultation users (F-03)',
      );
    }
    throw new BadRequestException(
      `role must be omitted or be '${CONSULTATION_ROLE}': new users are always consultation users (F-03)`,
    );
  }

  private validateBoolean(value: unknown, field: string): boolean {
    if (typeof value !== 'boolean') {
      throw new BadRequestException(`${field} must be a boolean`);
    }
    return value;
  }

  private validateScopes(value: unknown): ScopeAssignmentDto[] {
    if (!Array.isArray(value)) {
      throw new BadRequestException('scopes must be an array');
    }

    const seen = new Set<string>();
    const normalized: ScopeAssignmentDto[] = [];

    for (const item of value) {
      if (typeof item !== 'object' || item === null) {
        throw new BadRequestException(
          'Each scope assignment must be an object with entity_type and entity_id',
        );
      }
      const rawType = (item as { entity_type?: unknown }).entity_type;
      const rawId = (item as { entity_id?: unknown }).entity_id;

      if (
        typeof rawType !== 'string' ||
        !(SCOPE_ENTITY_TYPES as readonly string[]).includes(rawType)
      ) {
        throw new BadRequestException(
          `entity_type must be one of: ${SCOPE_ENTITY_TYPES.join(', ')}`,
        );
      }

      if (typeof rawId !== 'string' || rawId.trim().length === 0) {
        throw new BadRequestException('entity_id must be a non-empty string');
      }

      const entity_type = rawType as ScopeEntityType;
      const entity_id = rawId.trim();
      const key = `${entity_type}:${entity_id}`;

      if (!seen.has(key)) {
        seen.add(key);
        normalized.push({ entity_type, entity_id });
      }
    }

    return normalized;
  }

  private toResponseDto(
    user: User,
    scopes: ScopeAssignmentDto[],
  ): UserResponseDto {
    return {
      id: user.id,
      username: user.username,
      full_name: user.full_name ?? null,
      role: user.role as UserRole,
      is_active: user.is_active,
      scopes,
    };
  }
}
