import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';

/**
 * SCRUM-304/340: adds full_name to a database loaded before the column existed. Idempotent, and it
 * leaves every existing row as it is (full_name NULL). Same definition as the users table in
 * 03_security_schema.sql. AuthService runs it on start.
 */
export const USERS_FULL_NAME_COLUMN_SQL =
  'ALTER TABLE public.users ADD COLUMN IF NOT EXISTS full_name TEXT';

@Entity('users') // Maps to your 'users' table in TimescaleDB
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  username: string;

  /**
   * The person's name (SCRUM-304/340). POST /users requires it; NULL only for an account created
   * before the column existed, until an administrator sets it.
   */
  @Column({ name: 'full_name', type: 'text', nullable: true })
  full_name: string | null;

  @Column({ name: 'password_hash' })
  password_hash: string;

  @Column()
  role: string; // "Colbits administrator" or "consultation user"

  @Column({ name: 'is_active', default: true })
  is_active: boolean;
}
