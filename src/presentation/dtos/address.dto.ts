import { ApiProperty } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

export class AddressDto {
  @ApiProperty({ example: 'Rua das Flores', maxLength: 120 })
  @IsString()
  @Length(1, 120)
  street: string;

  @ApiProperty({ example: '123', maxLength: 10 })
  @IsString()
  @Length(1, 10)
  number: string;

  @ApiProperty({
    example: 'Apto 45',
    required: false,
    maxLength: 60,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  complement?: string | null;

  @ApiProperty({ example: 'Centro', maxLength: 80 })
  @IsString()
  @Length(1, 80)
  neighborhood: string;

  @ApiProperty({ example: 'São Paulo', maxLength: 80 })
  @IsString()
  @Length(1, 80)
  city: string;

  @ApiProperty({
    example: 'SP',
    description: 'Brazilian UF (2 uppercase letters)',
  })
  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'state must be a 2-letter uppercase UF' })
  state: string;

  @ApiProperty({ example: '01310100', description: '8 digits, no punctuation' })
  @IsString()
  @Matches(/^\d{8}$/, { message: 'zipCode must be 8 digits' })
  zipCode: string;
}
