import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiOkResponse,
  ApiUnauthorizedResponse,
  ApiNotFoundResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';

import { UserService } from '../../application/user/user.service';
import { GetUser } from '../decorators/get-user.decorator';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { UserResponseDto } from '../dtos/user-response.dto';

@ApiTags('Perfil')
@ApiBearerAuth('JWT')
@Controller('profile')
export class ProfileController {
  constructor(private readonly userService: UserService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Obter perfil do usuário autenticado',
    description:
      'Retorna os dados do usuário autenticado. Requer Bearer Token JWT no cabeçalho Authorization. ' +
      'Os dados são cacheados no Redis por 5 minutos.',
  })
  @ApiOkResponse({
    description: 'Perfil retornado com sucesso',
    type: UserResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Token ausente, expirado ou inválido',
    schema: { example: { statusCode: 401, message: 'Unauthorized' } },
  })
  @ApiNotFoundResponse({
    description: 'Usuário do token não existe mais no banco',
    schema: { example: { message: 'user not found' } },
  })
  async getProfile(
    @GetUser() user: { userId: string },
  ): Promise<UserResponseDto> {
    return this.userService.getProfile(user.userId);
  }
}
