import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

import { AddressDto } from './address.dto';
import { ROLES } from '../../domain/types/role';
import type { Role } from '../../domain/types/role';
import { IsValidCpf } from '../validators/is-valid-cpf.validator';

export class RegisterDto {
  @ApiProperty({ example: 'João Silva', minLength: 1, maxLength: 100 })
  @IsString()
  @Length(1, 100)
  name: string;

  @ApiProperty({ example: 'joao@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'senha1234', minLength: 8 })
  @IsString()
  @MinLength(8)
  password: string;

  @ApiProperty({
    example: 'customer',
    enum: ROLES,
    required: false,
    default: 'customer',
  })
  @IsOptional()
  @IsIn(ROLES, { message: 'role must be one of: customer, employee' })
  role?: Role;

  @ApiProperty({ example: '12345678901', required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Matches(/^\d{11}$/, { message: 'cpf must be 11 digits' })
  @IsValidCpf()
  cpf?: string;

  @ApiProperty({ example: '+5511999998888', required: false, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @ApiProperty({ type: AddressDto, required: false, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto | null;

  @ApiProperty({ example: 'EMP-001', required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Length(3, 20)
  employeeCode?: string;
}
