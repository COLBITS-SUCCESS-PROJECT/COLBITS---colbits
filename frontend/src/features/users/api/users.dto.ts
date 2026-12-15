/** Raw shapes of the user service exactly as backend/src/users/dto/users.dto.ts sends them (US19). */
// PROVISIONAL — pending OpenAPI confirmation (AGENT.md §20, OQ-02; docs/specs/users/SCRUM-250.md §6)

export type UserRoleDto = 'Colbits administrator' | 'consultation user'

/** Hierarchy level of one scope assignment (F-08). */
export type ScopeEntityTypeDto = 'zone' | 'substation' | 'circuit' | 'node' | 'device'

export interface ScopeAssignmentDto {
  entity_type: ScopeEntityTypeDto
  /** Zone, substation or circuit id; node name; device hardware id. */
  entity_id: string
}

/** GET /users item and the body every write answers with. */
export interface UserDto {
  id: number
  /** The user's email: the backend logs in with it. */
  username: string
  /**
   * Full name, already trimmed (SCRUM-304/340). Always sent; null only for an account created
   * before the backend stored the name — the views then show the email as the name.
   */
  full_name: string | null
  role: UserRoleDto
  is_active: boolean
  scopes: ScopeAssignmentDto[]
}

/** POST /users. */
export interface CreateUserRequestDto {
  username: string
  /** Required: the backend trims it and answers 400 when it is empty or over 100 characters. */
  full_name: string
  /** Required by the backend today (min. 6 characters). Q3 asks the backend to generate it. */
  password: string
  role: 'consultation user'
  scopes: ScopeAssignmentDto[]
}

/** PATCH /users/:id — every field is optional on the backend; the views send the ones they edit. */
export interface UpdateUserRequestDto {
  username?: string
  /** Omit it to keep the name; it cannot be cleared (empty or over 100 characters → 400). */
  full_name?: string
  is_active?: boolean
  scopes?: ScopeAssignmentDto[]
  /** F-05: a new temporary password. The backend ends the user's sessions and lifts a login lock. */
  password?: string
}

/**
 * The part of GET /nodes the scope picker uses (backend/src/nodes, since US14). For the administrator
 * the backend applies no scope filter (F-04), so these nodes are the whole network.
 */
export interface NetworkNodeDto {
  name: string
  zone?: { id: number; name: string } | null
  substation?: { id: number; code: string; name: string } | null
  circuit?: { id: number; name: string } | null
  device_ids?: string[]
}

export interface NetworkNodesResponseDto {
  count: number
  nodes: NetworkNodeDto[]
}
