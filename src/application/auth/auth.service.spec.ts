import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';

import { AuthService } from './auth.service';
import { USER_REPOSITORY } from '../../domain/index';
import {
  InvalidCredentialsError,
  EmailAlreadyInUseError,
  UserInactivatedError,
} from '../../domain/errors/domain-errors';
import type { IUserRepository } from '../../domain/repositories/user-repository.interface';
import type { User } from '../../domain/entities/user.entity';

const makeUser = (overrides: Partial<User> = {}): User => ({
  id: 'user-id-1',
  name: 'Test User',
  email: 'test@example.com',
  passwordHash: '$2b$10$placeholderhashvalue12345678',
  role: 'customer',
  active: true,
  cpf: null,
  phone: null,
  address: null,
  employeeCode: null,
  inactivatedAt: null,
  createdAt: new Date('2024-01-01T00:00:00.000Z'),
  ...overrides,
});

describe('AuthService', () => {
  let authService: AuthService;
  let userRepository: jest.Mocked<IUserRepository>;
  let jwtService: jest.Mocked<JwtService>;

  beforeEach(async () => {
    const mockUserRepository: jest.Mocked<IUserRepository> = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn(),
      findByCpf: jest.fn(),
      findByEmployeeCode: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      countActiveByRole: jest.fn(),
    };

    const mockJwtService = {
      sign: jest.fn().mockReturnValue('signed.jwt.token'),
    };

    const mockConfigService = {
      get: jest.fn((key: string) =>
        key === 'JWT_EXPIRES_IN' ? 3600 : undefined,
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: USER_REPOSITORY, useValue: mockUserRepository },
        { provide: JwtService, useValue: mockJwtService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
    userRepository = module.get(USER_REPOSITORY);
    jwtService = module.get(JwtService);
  });

  describe('register()', () => {
    it('should hash the password and create a user', async () => {
      const dto = {
        name: 'Test User',
        email: 'test@example.com',
        password: 'password123',
      };

      userRepository.create.mockImplementation(async (data) =>
        makeUser({ passwordHash: data.passwordHash }),
      );

      await authService.register(dto);

      expect(userRepository.create).toHaveBeenCalledTimes(1);
      const calledWith = userRepository.create.mock.calls[0][0];
      const hashValid = await bcrypt.compare(
        dto.password,
        calledWith.passwordHash,
      );
      expect(hashValid).toBe(true);
    });

    it('should default role to customer when not provided', async () => {
      const dto = {
        name: 'Test User',
        email: 'test@example.com',
        password: 'password123',
      };
      userRepository.create.mockImplementation((data) =>
        Promise.resolve(makeUser({ role: data.role })),
      );

      await authService.register(dto);

      const calledWith = userRepository.create.mock.calls[0][0];
      expect(calledWith.role).toBe('customer');
    });

    it('should accept employee role when provided', async () => {
      const dto = {
        name: 'Employee',
        email: 'emp@example.com',
        password: 'password123',
        role: 'employee' as const,
      };
      userRepository.create.mockImplementation((data) =>
        Promise.resolve(makeUser({ role: data.role })),
      );

      await authService.register(dto);

      const calledWith = userRepository.create.mock.calls[0][0];
      expect(calledWith.role).toBe('employee');
    });

    it('should return a response without passwordHash', async () => {
      const dto = {
        name: 'Test User',
        email: 'test@example.com',
        password: 'password123',
      };

      userRepository.create.mockImplementation(() =>
        Promise.resolve(makeUser()),
      );

      const result = await authService.register(dto);

      expect(result).not.toHaveProperty('passwordHash');
      expect(result.id).toBe('user-id-1');
      expect(result.name).toBe('Test User');
      expect(result.email).toBe('test@example.com');
      expect(result.role).toBe('customer');
      expect(result.active).toBe(true);
    });

    it('should propagate EmailAlreadyInUseError from repository', async () => {
      const dto = {
        name: 'Test User',
        email: 'existing@example.com',
        password: 'password123',
      };
      userRepository.create.mockImplementation(() =>
        Promise.reject(new EmailAlreadyInUseError()),
      );

      await expect(authService.register(dto)).rejects.toBeInstanceOf(
        EmailAlreadyInUseError,
      );
    });
  });

  describe('login()', () => {
    it('should return accessToken and expiresIn on valid credentials', async () => {
      const password = 'correctPassword';
      const hash = await bcrypt.hash(password, 10);
      const user = makeUser({ passwordHash: hash });

      userRepository.findByEmail.mockImplementation(() =>
        Promise.resolve(user),
      );
      jwtService.sign.mockImplementation(() => 'valid.jwt.token');

      const result = await authService.login({ email: user.email, password });

      expect(result.accessToken).toBe('valid.jwt.token');
      expect(typeof result.expiresIn).toBe('number');
      expect(result.expiresIn).toBeGreaterThan(0);
    });

    it('should call JwtService.sign with payload containing userId, email, role and active', async () => {
      const password = 'correctPassword';
      const hash = await bcrypt.hash(password, 10);
      const user = makeUser({
        passwordHash: hash,
        role: 'employee',
        active: true,
      });

      userRepository.findByEmail.mockImplementation(() =>
        Promise.resolve(user),
      );

      await authService.login({ email: user.email, password });

      expect(jwtService.sign).toHaveBeenCalledWith({
        userId: user.id,
        email: user.email,
        role: 'employee',
        active: true,
      });
    });

    it('should throw InvalidCredentialsError when email does not exist', async () => {
      userRepository.findByEmail.mockImplementation(() =>
        Promise.resolve(null),
      );

      await expect(
        authService.login({
          email: 'unknown@example.com',
          password: 'anyPassword',
        }),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);
    });

    it('should throw InvalidCredentialsError when password is wrong', async () => {
      const hash = await bcrypt.hash('correctPassword', 10);
      const user = makeUser({ passwordHash: hash });

      userRepository.findByEmail.mockImplementation(() =>
        Promise.resolve(user),
      );

      await expect(
        authService.login({ email: user.email, password: 'wrongPassword' }),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);
    });

    it('should throw UserInactivatedError for inactive accounts', async () => {
      const hash = await bcrypt.hash('correctPassword', 10);
      const user = makeUser({ passwordHash: hash, active: false });

      userRepository.findByEmail.mockImplementation(() =>
        Promise.resolve(user),
      );

      await expect(
        authService.login({ email: user.email, password: 'correctPassword' }),
      ).rejects.toBeInstanceOf(UserInactivatedError);
    });

    it('should throw the SAME error message for unknown email and wrong password', async () => {
      const hash = await bcrypt.hash('correctPassword', 10);
      const user = makeUser({ passwordHash: hash });

      userRepository.findByEmail.mockImplementation(() =>
        Promise.resolve(null),
      );
      let errorUnknownEmail: InvalidCredentialsError | undefined;
      try {
        await authService.login({
          email: 'nobody@example.com',
          password: 'somePass1',
        });
      } catch (err) {
        errorUnknownEmail = err as InvalidCredentialsError;
      }

      userRepository.findByEmail.mockImplementation(() =>
        Promise.resolve(user),
      );
      let errorWrongPassword: InvalidCredentialsError | undefined;
      try {
        await authService.login({
          email: user.email,
          password: 'wrongPassword',
        });
      } catch (err) {
        errorWrongPassword = err as InvalidCredentialsError;
      }

      expect(errorUnknownEmail).toBeInstanceOf(InvalidCredentialsError);
      expect(errorWrongPassword).toBeInstanceOf(InvalidCredentialsError);
      expect(errorUnknownEmail!.message).toBe(errorWrongPassword!.message);
    });

    it('should not make real I/O calls — no DB, no network', async () => {
      const password = 'correctPassword';
      const hash = await bcrypt.hash(password, 10);
      const user = makeUser({ passwordHash: hash });

      userRepository.findByEmail.mockImplementation(() =>
        Promise.resolve(user),
      );

      await authService.login({ email: user.email, password });

      expect(userRepository.findByEmail).toHaveBeenCalledTimes(1);
      expect(userRepository.create).not.toHaveBeenCalled();
      expect(userRepository.findById).not.toHaveBeenCalled();
    });
  });
});
