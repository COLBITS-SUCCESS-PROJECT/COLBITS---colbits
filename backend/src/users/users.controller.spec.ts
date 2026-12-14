import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { AdminGuard } from './admin.guard';
import { CreateUserDto, UpdateUserDto } from './dto/users.dto';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { WelcomeEmailService } from './welcome-email.service';

describe('UsersController & AdminGuard (US19 · F-05, F-06, F-07, F-08, F-09)', () => {
  const service = {
    findAll: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue({ id: 2 }),
    create: jest.fn().mockResolvedValue({ id: 3 }),
    update: jest.fn().mockResolvedValue({ id: 2 }),
    deactivate: jest.fn().mockResolvedValue({ id: 2, is_active: false }),
    assignScopes: jest.fn().mockResolvedValue({ id: 2, scopes: [] }),
  };
  const welcomeEmail = { send: jest.fn().mockResolvedValue(true) };
  const controller = new UsersController(
    service as unknown as UsersService,
    welcomeEmail as unknown as WelcomeEmailService,
  );
  const guard = new AdminGuard();

  const contextForRole = (role?: string): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ user: role ? { sub: 1, role } : undefined }),
      }),
    }) as unknown as ExecutionContext;

  it('AdminGuard allows Colbits administrator and rejects consultation users with 403 (F-05)', () => {
    expect(guard.canActivate(contextForRole('Colbits administrator'))).toBe(
      true,
    );
    expect(() =>
      guard.canActivate(contextForRole('consultation user')),
    ).toThrow(ForbiddenException);
  });

  it('delegates create, update, deactivate and assignScopes to UsersService', async () => {
    await controller.findAll();
    await controller.findOne(2);
    await controller.create({
      username: 'a@b.co',
      password: 'password123',
      full_name: 'Paula Ríos',
    });
    await controller.update(2, { is_active: false });
    await controller.deactivate(2);
    await controller.assignScopes(2, {
      scopes: [{ entity_type: 'zone', entity_id: '1' }],
    });

    expect(service.findAll).toHaveBeenCalled();
    expect(service.findOne).toHaveBeenCalledWith(2);
    expect(service.create).toHaveBeenCalled();
    expect(service.update).toHaveBeenCalledWith(2, { is_active: false });
    expect(service.deactivate).toHaveBeenCalledWith(2);
    expect(service.assignScopes).toHaveBeenCalledWith(2, [
      { entity_type: 'zone', entity_id: '1' },
    ]);
  });

  it('emails the temporary password after creating the user, and says whether it went out (F-07)', async () => {
    const created = {
      id: 3,
      username: 'a@b.co',
      full_name: 'Paula Ríos',
      role: 'consultation user',
      is_active: true,
      scopes: [],
    };
    service.create.mockResolvedValueOnce(created);
    welcomeEmail.send.mockClear();
    welcomeEmail.send.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const body = {
      username: 'a@b.co',
      password: 'temporary-123',
      full_name: 'Paula Ríos',
    };

    await expect(controller.create(body)).resolves.toEqual({
      ...created,
      welcome_email_sent: true,
    });
    expect(welcomeEmail.send).toHaveBeenCalledWith(created, 'temporary-123');

    // A failed email does not undo the creation.
    service.create.mockResolvedValueOnce(created);
    await expect(controller.create(body)).resolves.toMatchObject({
      id: 3,
      welcome_email_sent: false,
    });
  });

  it('sends no email when the creation is refused', async () => {
    welcomeEmail.send.mockClear();
    service.create.mockRejectedValueOnce(new Error('Username already exists'));

    await expect(
      controller.create({ username: 'a@b.co', password: 'x', full_name: 'P' }),
    ).rejects.toThrow('Username already exists');
    expect(welcomeEmail.send).not.toHaveBeenCalled();
  });

  it('passes a submitted role to UsersService unchanged, so its F-03 check sees it (SCRUM-300)', async () => {
    const createBody = {
      username: 'a@b.co',
      password: 'password123',
      role: 'Colbits administrator',
    };
    const updateBody = { role: 'Colbits administrator' };

    await controller.create(createBody as unknown as CreateUserDto);
    await controller.update(2, updateBody as unknown as UpdateUserDto);

    expect(service.create).toHaveBeenLastCalledWith(createBody);
    expect(service.update).toHaveBeenLastCalledWith(2, updateBody);
  });
});
