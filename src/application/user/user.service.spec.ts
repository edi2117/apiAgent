import { Test, TestingModule } from '@nestjs/testing';

import { UserService } from './user.service';
import { USER_REPOSITORY, CACHE_SERVICE } from '../../domain/index';
import {
  UserNotFoundError,
  UserInactivatedError,
} from '../../domain/errors/domain-errors';
import type { IUserRepository } from '../../domain/repositories/user-repository.interface';
import type { ICacheService } from '../../domain/services/cache-service.interface';
import type { User } from '../../domain/entities/user.entity';

const makeUser = (overrides: Partial<User> = {}): User => ({
  id: 'user-id-1',
  name: 'Test User',
  email: 'test@example.com',
  passwordHash: '$2b$10$placeholderhash',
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

describe('UserService', () => {
  let userService: UserService;
  let userRepository: jest.Mocked<IUserRepository>;
  let cacheService: jest.Mocked<ICacheService>;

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

    const mockCacheService: jest.Mocked<ICacheService> = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: USER_REPOSITORY, useValue: mockUserRepository },
        { provide: CACHE_SERVICE, useValue: mockCacheService },
      ],
    }).compile();

    userService = module.get<UserService>(UserService);
    userRepository = module.get(USER_REPOSITORY);
    cacheService = module.get(CACHE_SERVICE);
  });

  describe('getProfile() — cache hit', () => {
    it('should return cached data without calling the repository', async () => {
      const userId = 'user-id-1';
      const cachedDto = {
        id: userId,
        name: 'Cached User',
        email: 'cached@example.com',
        role: 'customer' as const,
        active: true,
        cpf: null,
        phone: null,
        address: null,
        employeeCode: null,
        inactivatedAt: null,
        createdAt: new Date('2024-01-01T00:00:00.000Z'),
      };

      cacheService.get.mockImplementation(() => Promise.resolve(cachedDto));

      const result = await userService.getProfile(userId);

      expect(result).toEqual(cachedDto);
      expect(userRepository.findById).not.toHaveBeenCalled();
    });
  });

  describe('getProfile() — cache miss', () => {
    it('should call the repository and return data when cache misses', async () => {
      const userId = 'user-id-1';
      const user = makeUser({ id: userId });

      cacheService.get.mockImplementation(() => Promise.resolve(null));
      userRepository.findById.mockImplementation(() => Promise.resolve(user));
      cacheService.set.mockImplementation(() => Promise.resolve(undefined));

      const result = await userService.getProfile(userId);

      expect(userRepository.findById).toHaveBeenCalledWith(userId);
      expect(result.id).toBe(userId);
      expect(result.name).toBe(user.name);
      expect(result.email).toBe(user.email);
      expect(result.role).toBe(user.role);
      expect(result.active).toBe(user.active);
      expect(result).not.toHaveProperty('passwordHash');
    });

    it('should store result in cache with key profile:{userId}:{role} and TTL 300', async () => {
      const userId = 'user-id-1';
      const user = makeUser({ id: userId, role: 'employee' });

      cacheService.get.mockImplementation(() => Promise.resolve(null));
      userRepository.findById.mockImplementation(() => Promise.resolve(user));
      cacheService.set.mockImplementation(() => Promise.resolve(undefined));

      const result = await userService.getProfile(userId);

      expect(cacheService.set).toHaveBeenCalledWith(
        `profile:${userId}:employee`,
        result,
        300,
      );
    });

    it('should return data even when cache.set throws (Redis resilience)', async () => {
      const userId = 'user-id-1';
      const user = makeUser({ id: userId });

      cacheService.get.mockImplementation(() => Promise.resolve(null));
      userRepository.findById.mockImplementation(() => Promise.resolve(user));
      cacheService.set.mockImplementation(() =>
        Promise.reject(new Error('Redis connection refused')),
      );

      const result = await userService.getProfile(userId);
      expect(result.id).toBe(userId);
    });

    it('should query repository when cache.get throws (Redis resilience)', async () => {
      const userId = 'user-id-1';
      const user = makeUser({ id: userId });

      cacheService.get.mockImplementation(() =>
        Promise.reject(new Error('Redis connection refused')),
      );
      userRepository.findById.mockImplementation(() => Promise.resolve(user));
      cacheService.set.mockImplementation(() => Promise.resolve(undefined));

      const result = await userService.getProfile(userId);
      expect(userRepository.findById).toHaveBeenCalledWith(userId);
      expect(result.id).toBe(userId);
    });
  });

  describe('getProfile() — user not found', () => {
    it('should throw UserNotFoundError when repository returns null', async () => {
      const userId = 'nonexistent-user-id';
      cacheService.get.mockImplementation(() => Promise.resolve(null));
      userRepository.findById.mockImplementation(() => Promise.resolve(null));

      await expect(userService.getProfile(userId)).rejects.toBeInstanceOf(
        UserNotFoundError,
      );
    });
  });

  describe('getProfile() — inactive user', () => {
    it('should throw UserInactivatedError for active=false users', async () => {
      const userId = 'inactive-user';
      const user = makeUser({ id: userId, active: false });

      cacheService.get.mockImplementation(() => Promise.resolve(null));
      userRepository.findById.mockImplementation(() => Promise.resolve(user));
      cacheService.set.mockImplementation(() => Promise.resolve(undefined));

      await expect(userService.getProfile(userId)).rejects.toBeInstanceOf(
        UserInactivatedError,
      );
    });
  });
});
