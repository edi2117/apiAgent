import { Inject, Injectable, Logger } from '@nestjs/common';

import type { ICacheService, IUserRepository, User } from '../../domain/index';
import {
  CACHE_SERVICE,
  USER_REPOSITORY,
  UserInactivatedError,
  UserNotFoundError,
} from '../../domain/index';
import { UserResponseDto } from '../../presentation/dtos/user-response.dto';
import { Role } from '../../domain/types/role';

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);

  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: IUserRepository,
    @Inject(CACHE_SERVICE)
    private readonly cacheService: ICacheService,
  ) {}

  async getProfile(userId: string): Promise<UserResponseDto> {
    try {
      const cached = await this.cacheService.get<UserResponseDto>(
        this.profileCacheKey(userId, undefined),
      );
      if (cached) {
        return cached;
      }
    } catch (err) {
      this.logger.error('Redis get failed during getProfile', err);
    }

    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new UserNotFoundError();
    }

    if (!user.active) {
      throw new UserInactivatedError();
    }

    const dto = this.toDto(user);

    try {
      await this.cacheService.set(
        this.profileCacheKey(userId, user.role),
        dto,
        300,
      );
    } catch (err) {
      this.logger.error('Redis set failed during getProfile', err);
    }

    return dto;
  }

  async updateProfile(
    userId: string,
    data: Partial<User>,
  ): Promise<UserResponseDto> {
    const existing = await this.userRepository.findById(userId);
    if (!existing) {
      throw new UserNotFoundError();
    }

    const oldRole: Role = existing.role;
    const newRole: Role = data.role ?? oldRole;

    try {
      await this.cacheService.del(this.profileCacheKey(userId, oldRole));
      if (newRole !== oldRole) {
        await this.cacheService.del(this.profileCacheKey(userId, newRole));
      }
    } catch (err) {
      this.logger.error('Redis del failed during updateProfile', err);
    }

    const merged: User = { ...existing, ...data };
    return this.toDto(merged);
  }

  profileCacheKey(userId: string, role: Role | undefined): string {
    return role ? `profile:${userId}:${role}` : `profile:${userId}`;
  }

  toDto(user: User): UserResponseDto {
    const dto = new UserResponseDto();
    dto.id = user.id;
    dto.name = user.name;
    dto.email = user.email;
    dto.role = user.role;
    dto.active = user.active;
    dto.cpf = user.cpf;
    dto.phone = user.phone;
    dto.address = user.address;
    dto.employeeCode = user.employeeCode;
    dto.inactivatedAt = user.inactivatedAt;
    dto.createdAt = user.createdAt;
    return dto;
  }
}
