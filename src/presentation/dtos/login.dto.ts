import { IsEmail, IsString, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({
    example: 'joao@example.com',
    description: 'E-mail cadastrado do usuário',
  })
  @IsEmail()
  email: string;

  @ApiProperty({
    example: 'senha1234',
    description: 'Senha do usuário (mínimo 8 caracteres)',
    minLength: 8,
  })
  @IsString()
  @MinLength(8)
  password: string;
}
