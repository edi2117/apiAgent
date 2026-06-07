import { ApiProperty } from '@nestjs/swagger';

import { AddressDto } from './address.dto';
import type { Role } from '../../domain/types/role';

export class UserResponseDto {
  @ApiProperty({ example: '64a1f2e3b7c4d5e6f7890abc' })
  id: string;

  @ApiProperty({ example: 'João Silva' })
  name: string;

  @ApiProperty({ example: 'joao@example.com' })
  email: string;

  @ApiProperty({ example: 'customer', enum: ['customer', 'employee'] })
  role: Role;

  @ApiProperty({ example: true })
  active: boolean;

  @ApiProperty({ example: '12345678901', required: false, nullable: true })
  cpf: string | null;

  @ApiProperty({ example: '+5511999998888', required: false, nullable: true })
  phone: string | null;

  @ApiProperty({ type: AddressDto, required: false, nullable: true })
  address: AddressDto | null;

  @ApiProperty({ example: 'EMP-001', required: false, nullable: true })
  employeeCode: string | null;

  @ApiProperty({ example: null, required: false, nullable: true })
  inactivatedAt: Date | null;

  @ApiProperty({ example: '2024-01-15T10:30:00.000Z' })
  createdAt: Date;
}
