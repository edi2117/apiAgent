import { Test, TestingModule } from '@nestjs/testing';

import { UserManagementService } from './user-management.service';
import { UserService } from './user.service';
import { USER_REPOSITORY, CACHE_SERVICE } from '../../domain/index';
import {
  InvalidUserRoleError,
  LastActiveEmployeeError,
  UserNotFoundError,
} from '../../domain/errors/domain-errors';
import type { IUserRepository } from '../../domain/repositories/user-repository.interface';
import type { ICacheService } from '../../domain/services/cache-service.interface';
import type { User } from '../../domain/entities/user.entity';
import type { CreateUserDto } from '../../presentation/dtos/create-user.dto';
import type { UpdateUserDto } from '../../presentation/dtos/update-user.dto';
import { ListUsersQueryDto } from '../../presentation/dtos/list-users-query.dto';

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

describe('UserManagementService', () => {
  let service: UserManagementService;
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
        UserManagementService,
        { provide: USER_REPOSITORY, useValue: mockUserRepository },
        { provide: CACHE_SERVICE, useValue: mockCacheService },
      ],
    }).compile();

    service = module.get<UserManagementService>(UserManagementService);
    userRepository = module.get(USER_REPOSITORY);
    cacheService = module.get(CACHE_SERVICE);
  });

  describe('createUser()', () => {
    it('should create a customer with cpf and return a DTO without passwordHash', async () => {
      userRepository.create.mockImplementation(async (data) =>
        makeUser({ ...data, cpf: data.cpf ?? null }),
      );

      const dto: CreateUserDto = {
        name: 'João',
        email: 'joao@example.com',
        password: 'password123',
        role: 'customer',
        cpf: '12345678901',
      };

      const result = await service.createUser(dto);

      expect(userRepository.create).toHaveBeenCalledTimes(1);
      expect(result).not.toHaveProperty('passwordHash');
      expect(result.role).toBe('customer');
    });

    it('should reject invalid role', async () => {
      const dto = {
        name: 'X',
        email: 'x@example.com',
        password: 'password123',
        role: 'admin',
      } as unknown as CreateUserDto;

      await expect(service.createUser(dto)).rejects.toBeInstanceOf(
        InvalidUserRoleError,
      );
    });

    it('should reject customer without cpf', async () => {
      const dto: CreateUserDto = {
        name: 'X',
        email: 'x@example.com',
        password: 'password123',
        role: 'customer',
      };

      await expect(service.createUser(dto)).rejects.toBeInstanceOf(
        InvalidUserRoleError,
      );
    });

    it('should reject employee without employeeCode', async () => {
      const dto: CreateUserDto = {
        name: 'X',
        email: 'x@example.com',
        password: 'password123',
        role: 'employee',
      };

      await expect(service.createUser(dto)).rejects.toBeInstanceOf(
        InvalidUserRoleError,
      );
    });
  });

  describe('listUsers()', () => {
    it('should return paginated result mapped to DTOs', async () => {
      const user = makeUser({ id: 'u1' });
      userRepository.findMany.mockImplementation(() =>
        Promise.resolve({ items: [user], total: 1 }),
      );

      const query: ListUsersQueryDto = Object.assign(new ListUsersQueryDto(), {
        page: 1,
        pageSize: 20,
      });

      const result = await service.listUsers(query);

      expect(result.total).toBe(1);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).not.toHaveProperty('passwordHash');
    });
  });

  describe('getUserById()', () => {
    it('should return DTO when found', async () => {
      userRepository.findById.mockImplementation(() =>
        Promise.resolve(makeUser({ id: 'u1' })),
      );
      const result = await service.getUserById('u1');
      expect(result.id).toBe('u1');
    });

    it('should throw UserNotFoundError when missing', async () => {
      userRepository.findById.mockImplementation(() => Promise.resolve(null));
      await expect(service.getUserById('missing')).rejects.toBeInstanceOf(
        UserNotFoundError,
      );
    });
  });

  describe('inactivateUser() — last active employee guard', () => {
    it('should throw LastActiveEmployeeError when there is only one active employee', async () => {
      const onlyEmployee = makeUser({
        id: 'emp-1',
        role: 'employee',
        active: true,
      });
      userRepository.findById.mockImplementation(() =>
        Promise.resolve(onlyEmployee),
      );
      userRepository.countActiveByRole.mockImplementation(() =>
        Promise.resolve(1),
      );

      await expect(service.inactivateUser('emp-1')).rejects.toBeInstanceOf(
        LastActiveEmployeeError,
      );
      expect(userRepository.update).not.toHaveBeenCalled();
    });

    it('should inactivate when there is more than one active employee', async () => {
      const employee = makeUser({
        id: 'emp-1',
        role: 'employee',
        active: true,
      });
      userRepository.findById.mockImplementation(() =>
        Promise.resolve(employee),
      );
      userRepository.countActiveByRole.mockImplementation(() =>
        Promise.resolve(2),
      );
      userRepository.update.mockImplementation(() =>
        Promise.resolve({
          ...employee,
          active: false,
          inactivatedAt: new Date(),
        }),
      );

      await service.inactivateUser('emp-1');
      expect(userRepository.update).toHaveBeenCalledWith(
        'emp-1',
        expect.objectContaining({
          active: false,
          inactivatedAt: expect.any(Date),
        }),
      );
    });

    it('should not block inactivation of customers', async () => {
      const customer = makeUser({ id: 'c1', role: 'customer', active: true });
      userRepository.findById.mockImplementation(() =>
        Promise.resolve(customer),
      );
      userRepository.update.mockImplementation(() =>
        Promise.resolve({ ...customer, active: false }),
      );

      await service.inactivateUser('c1');
      expect(userRepository.update).toHaveBeenCalled();
    });
  });

  describe('updateUser() — last active employee guard on role change', () => {
    it('should block demotion of the only active employee', async () => {
      const onlyEmployee = makeUser({
        id: 'emp-1',
        role: 'employee',
        active: true,
      });
      userRepository.findById.mockImplementation(() =>
        Promise.resolve(onlyEmployee),
      );
      userRepository.countActiveByRole.mockImplementation(() =>
        Promise.resolve(1),
      );

      const dto: UpdateUserDto = { role: 'customer' };

      await expect(service.updateUser('emp-1', dto)).rejects.toBeInstanceOf(
        LastActiveEmployeeError,
      );
    });
  });

  describe('cache invalidation', () => {
    it('should invalidate profile cache on update', async () => {
      const user = makeUser({ id: 'u1', role: 'customer' });
      userRepository.findById.mockImplementation(() => Promise.resolve(user));
      userRepository.update.mockImplementation(() =>
        Promise.resolve({ ...user, name: 'New Name' }),
      );
      cacheService.del.mockImplementation(() => Promise.resolve(undefined));

      const dto: UpdateUserDto = { name: 'New Name' };

      await service.updateUser('u1', dto);
      expect(cacheService.del).toHaveBeenCalledWith('profile:u1:customer');
    });

    it('should invalidate BOTH old and new role cache keys on role change', async () => {
      const user = makeUser({ id: 'u1', role: 'customer' });
      userRepository.findById.mockImplementation(() => Promise.resolve(user));
      userRepository.countActiveByRole.mockImplementation(() =>
        Promise.resolve(2),
      );
      userRepository.update.mockImplementation(() =>
        Promise.resolve({ ...user, role: 'employee' }),
      );
      cacheService.del.mockImplementation(() => Promise.resolve(undefined));

      const dto: UpdateUserDto = { role: 'employee' };

      await service.updateUser('u1', dto);
      expect(cacheService.del).toHaveBeenCalledWith('profile:u1:customer');
      expect(cacheService.del).toHaveBeenCalledWith('profile:u1:employee');
    });
  });
});
