import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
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
import { IsValidCpf } from '../validators/is-valid-cpf.validator';

export class UpdateUserDto {
  @ApiProperty({ required: false, minLength: 1, maxLength: 100 })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({ required: false, minLength: 8 })
  @IsOptional()
  @IsString()
  @MinLength(8)
  password?: string;

  @ApiProperty({ required: false, enum: ROLES })
  @IsOptional()
  @IsIn(ROLES, { message: 'role must be one of: customer, employee' })
  role?: 'customer' | 'employee';

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Matches(/^\d{11}$/, { message: 'cpf must be 11 digits' })
  @IsValidCpf()
  cpf?: string | null;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string | null;

  @ApiProperty({ type: AddressDto, required: false, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto | null;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @Length(3, 20)
  employeeCode?: string | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
