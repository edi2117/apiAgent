import { Inject, Injectable, Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

import type { ICacheService, IUserRepository, User } from '../../domain/index';
import {
  CACHE_SERVICE,
  InvalidUserRoleError,
  isRole,
  LastActiveEmployeeError,
  USER_REPOSITORY,
  UserNotFoundError,
} from '../../domain/index';
import { CreateUserDto } from '../../presentation/dtos/create-user.dto';
import { UpdateUserDto } from '../../presentation/dtos/update-user.dto';
import {
  ListUsersQueryDto,
  ListUsersServiceFilter,
} from '../../presentation/dtos/list-users-query.dto';
import { PaginatedUsersDto } from '../../presentation/dtos/paginated-users.dto';
import { UserResponseDto } from '../../presentation/dtos/user-response.dto';
import { addressDtoToEntity } from '../../presentation/mappers/address.mapper';
import { UserService } from './user.service';
import { Role } from '../../domain/types/role';

@Injectable()
export class UserManagementService {
  private readonly logger = new Logger(UserManagementService.name);

  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: IUserRepository,
    @Inject(CACHE_SERVICE)
    private readonly cacheService: ICacheService,
    private readonly userService: UserService,
  ) {}

  async createUser(dto: CreateUserDto): Promise<UserResponseDto> {
    if (!isRole(dto.role)) {
      throw new InvalidUserRoleError();
    }

    if (dto.role === 'customer' && !dto.cpf) {
      throw new InvalidUserRoleError('cpf is required for customers');
    }

    if (dto.role === 'employee' && !dto.employeeCode) {
      throw new InvalidUserRoleError('employeeCode is required for employees');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const user = await this.userRepository.create({
      name: dto.name,
      email: dto.email,
      passwordHash,
      role: dto.role,
      cpf: dto.cpf ?? null,
      phone: dto.phone ?? null,
      address: addressDtoToEntity(dto.address),
      employeeCode: dto.employeeCode ?? null,
    });

    return this.userService.toDto(user);
  }

  async listUsers(query: ListUsersQueryDto): Promise<PaginatedUsersDto> {
    const filter: ListUsersServiceFilter = {
      page: query.page,
      pageSize: query.pageSize,
    };
    if (query.role !== undefined) filter.role = query.role;
    if (query.active !== undefined) filter.active = query.active;
    if (query.q !== undefined) filter.q = query.q;
    if (query.cpf !== undefined) filter.cpf = query.cpf;
    if (query.employeeCode !== undefined)
      filter.employeeCode = query.employeeCode;

    const { items, total } = await this.userRepository.findMany(filter);

    return {
      items: items.map((u) => this.userService.toDto(u)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getUserById(id: string): Promise<UserResponseDto> {
    const user = await this.userRepository.findById(id);
    if (!user) {
      throw new UserNotFoundError();
    }
    return this.userService.toDto(user);
  }

  async updateUser(id: string, dto: UpdateUserDto): Promise<UserResponseDto> {
    const existing = await this.userRepository.findById(id);
    if (!existing) {
      throw new UserNotFoundError();
    }

    if (dto.role !== undefined && !isRole(dto.role)) {
      throw new InvalidUserRoleError();
    }

    const newRole: Role = dto.role ?? existing.role;
    const removingEmployee =
      existing.role === 'employee' && newRole !== 'employee';
    if (removingEmployee) {
      await this.assertNotLastActiveEmployee(existing);
    }

    const updateData: Parameters<IUserRepository['update']>[1] = {};
    if (dto.name !== undefined) updateData.name = dto.name;
    if (dto.email !== undefined) updateData.email = dto.email;
    if (dto.cpf !== undefined) updateData.cpf = dto.cpf;
    if (dto.phone !== undefined) updateData.phone = dto.phone;
    if (dto.address !== undefined)
      updateData.address = addressDtoToEntity(dto.address);
    if (dto.employeeCode !== undefined)
      updateData.employeeCode = dto.employeeCode;
    if (dto.role !== undefined) updateData.role = dto.role;
    if (dto.active !== undefined) {
      updateData.active = dto.active;
      updateData.inactivatedAt = dto.active ? null : new Date();
    }
    if (dto.password !== undefined) {
      updateData.passwordHash = await bcrypt.hash(dto.password, 10);
    }

    const updated = await this.userRepository.update(id, updateData);
    if (!updated) {
      throw new UserNotFoundError();
    }

    try {
      await this.cacheService.del(
        this.userService.profileCacheKey(id, existing.role),
      );
      if (newRole !== existing.role) {
        await this.cacheService.del(
          this.userService.profileCacheKey(id, newRole),
        );
      }
    } catch (err) {
      this.logger.error('Redis del failed during updateUser', err);
    }

    return this.userService.toDto(updated);
  }

  async inactivateUser(id: string): Promise<void> {
    const existing = await this.userRepository.findById(id);
    if (!existing) {
      throw new UserNotFoundError();
    }
    if (!existing.active) {
      return;
    }
    if (existing.role === 'employee') {
      await this.assertNotLastActiveEmployee(existing);
    }

    await this.userRepository.update(id, {
      active: false,
      inactivatedAt: new Date(),
    });

    try {
      await this.cacheService.del(
        this.userService.profileCacheKey(id, existing.role),
      );
    } catch (err) {
      this.logger.error('Redis del failed during inactivateUser', err);
    }
  }

  async reactivateUser(id: string): Promise<UserResponseDto> {
    const existing = await this.userRepository.findById(id);
    if (!existing) {
      throw new UserNotFoundError();
    }
    if (existing.active) {
      return this.userService.toDto(existing);
    }

    const updated = await this.userRepository.update(id, {
      active: true,
      inactivatedAt: null,
    });
    if (!updated) {
      throw new UserNotFoundError();
    }

    try {
      await this.cacheService.del(
        this.userService.profileCacheKey(id, existing.role),
      );
    } catch (err) {
      this.logger.error('Redis del failed during reactivateUser', err);
    }

    return this.userService.toDto(updated);
  }

  private async assertNotLastActiveEmployee(user: User): Promise<void> {
    const total = await this.userRepository.countActiveByRole('employee');
    if (total <= 1 && user.active) {
      throw new LastActiveEmployeeError();
    }
  }
}
