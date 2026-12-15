import { UnauthorizedException } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  const authService = {
    validateAndLogin: jest.fn().mockResolvedValue({ access_token: 't' }),
    logout: jest.fn().mockResolvedValue({ message: 'Successfully logged out' }),
  };
  const controller = new AuthController(authService as unknown as AuthService);

  beforeEach(() => jest.clearAllMocks());

  it('logs in with the username and password of the body', async () => {
    await expect(controller.login({ username: 'admin@colbits.com', password: 'p' })).resolves.toEqual({
      access_token: 't',
    });
    expect(authService.validateAndLogin).toHaveBeenCalledWith('admin@colbits.com', 'p');
  });

  it('logs out the token of the Authorization header', async () => {
    await controller.logout({ headers: { authorization: 'Bearer abc.def.ghi' } });

    expect(authService.logout).toHaveBeenCalledWith('abc.def.ghi', undefined);
  });

  it('passes the session id of the token to logout', async () => {
    await controller.logout({ headers: { authorization: 'Bearer abc.def.ghi' }, user: { sid: 'session-1' } });
    expect(authService.logout).toHaveBeenCalledWith('abc.def.ghi', 'session-1');
  });

  it('rejects a logout without a token', async () => {
    await expect(controller.logout({ headers: {} })).rejects.toThrow(UnauthorizedException);
  });

  // Ported from backend-mahmoud-tasks (Mahmoud): the profile route returns the user set by AuthGuard.
  it('returns the authenticated user on the profile route', () => {
    const user = { sub: 1, username: 'admin@colbits.com', role: 'Colbits administrator' };

    expect(controller.getProfile({ user })).toMatchObject({ user });
  });
});
