import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
} from '@nestjs/swagger';

import { UserManagementService } from '../../application/user/user-management.service';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { Roles } from '../decorators/roles.decorator';
import { CreateUserDto } from '../dtos/create-user.dto';
import { ListUsersQueryDto } from '../dtos/list-users-query.dto';
import { PaginatedUsersDto } from '../dtos/paginated-users.dto';
import { UpdateUserDto } from '../dtos/update-user.dto';
import { UserResponseDto } from '../dtos/user-response.dto';

@ApiTags('Usuários')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard)
@Roles('employee')
@Controller('users')
export class UsersController {
  constructor(private readonly userManagementService: UserManagementService) {}

  @Get()
  @ApiOperation({ summary: 'Listar usuários (paginado, filtrável)' })
  @ApiOkResponse({ type: PaginatedUsersDto })
  @ApiUnauthorizedResponse({ description: 'Token ausente ou inválido' })
  @ApiForbiddenResponse({ description: 'Apenas funcionários podem listar' })
  list(@Query() query: ListUsersQueryDto): Promise<PaginatedUsersDto> {
    return this.userManagementService.listUsers(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obter usuário por id' })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiNotFoundResponse({ description: 'Usuário não encontrado' })
  @ApiForbiddenResponse({ description: 'Apenas funcionários' })
  getById(@Param('id') id: string): Promise<UserResponseDto> {
    return this.userManagementService.getUserById(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Cadastrar novo usuário (cliente ou funcionário)' })
  @ApiCreatedResponse({ type: UserResponseDto })
  @ApiBadRequestResponse({ description: 'Payload inválido' })
  @ApiConflictResponse({
    description: 'E-mail, CPF ou employee code já em uso',
  })
  @ApiForbiddenResponse({ description: 'Apenas funcionários' })
  create(@Body() dto: CreateUserDto): Promise<UserResponseDto> {
    return this.userManagementService.createUser(dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Atualizar parcialmente um usuário' })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiBadRequestResponse({ description: 'Payload inválido' })
  @ApiNotFoundResponse({ description: 'Usuário não encontrado' })
  @ApiConflictResponse({
    description: 'E-mail, CPF ou employee code já em uso',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ): Promise<UserResponseDto> {
    return this.userManagementService.updateUser(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Inativar usuário (soft delete)' })
  @ApiNoContentResponse({ description: 'Usuário inativado' })
  @ApiNotFoundResponse({ description: 'Usuário não encontrado' })
  @ApiConflictResponse({
    description: 'Não é possível inativar o último funcionário',
  })
  @ApiForbiddenResponse({ description: 'Apenas funcionários' })
  async inactivate(@Param('id') id: string): Promise<void> {
    await this.userManagementService.inactivateUser(id);
  }
}
