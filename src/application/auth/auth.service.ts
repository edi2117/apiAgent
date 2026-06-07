import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';

import type { IUserRepository } from '../../domain/index';
import {
  InvalidCredentialsError,
  InvalidUserRoleError,
  isRole,
  USER_REPOSITORY,
  UserInactivatedError,
} from '../../domain/index';
import { LoginDto } from '../../presentation/dtos/login.dto';
import { RegisterDto } from '../../presentation/dtos/register.dto';
import { UserResponseDto } from '../../presentation/dtos/user-response.dto';
import { addressDtoToEntity } from '../../presentation/mappers/address.mapper';
import { Role } from '../../domain/types/role';

@Injectable()
export class AuthService {
  private readonly jwtExpiresIn: number;

  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: IUserRepository,
    private readonly jwtService: JwtService,
    configService: ConfigService,
  ) {
    const raw = configService.get<number>('JWT_EXPIRES_IN');
    this.jwtExpiresIn = typeof raw === 'number' && raw > 0 ? raw : 3600;
  }

  async register(dto: RegisterDto): Promise<UserResponseDto> {
    const role: Role = dto.role ?? 'customer';
    if (!isRole(role)) {
      throw new InvalidUserRoleError();
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const user = await this.userRepository.create({
      name: dto.name,
      email: dto.email,
      passwordHash,
      role,
      cpf: dto.cpf ?? null,
      phone: dto.phone ?? null,
      address: addressDtoToEntity(dto.address),
      employeeCode: dto.employeeCode ?? null,
    });

    return this.toDto(user);
  }

  async login(
    dto: LoginDto,
  ): Promise<{ accessToken: string; expiresIn: number }> {
    const user = await this.userRepository.findByEmail(dto.email);

    if (!user) {
      throw new InvalidCredentialsError();
    }

    if (!user.active) {
      throw new UserInactivatedError();
    }

    const passwordMatch = await bcrypt.compare(dto.password, user.passwordHash);

    if (!passwordMatch) {
      throw new InvalidCredentialsError();
    }

    const payload = {
      userId: user.id,
      email: user.email,
      role: user.role,
      active: user.active,
    };
    const accessToken = this.jwtService.sign(payload);

    return { accessToken, expiresIn: this.jwtExpiresIn };
  }

  private toDto(user: {
    id: string;
    name: string;
    email: string;
    role: Role;
    active: boolean;
    cpf: string | null;
    phone: string | null;
    address: UserResponseDto['address'];
    employeeCode: string | null;
    inactivatedAt: Date | null;
    createdAt: Date;
  }): UserResponseDto {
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
