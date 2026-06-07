# Implementation Plan: NestJS Auth API

## Overview

Implementação incremental da API RESTful de autenticação com NestJS seguindo Clean Architecture/DDD. Cada tarefa constrói sobre a anterior, partindo da estrutura e contratos de domínio até a containerização e testes E2E. O design está em TypeScript e todas as tarefas assumem esse ambiente.

## Tasks

- [x] 1. Inicializar projeto NestJS e estrutura de diretórios
  - Criar projeto NestJS com `@nestjs/cli`
  - Criar estrutura de pastas por camada: `src/domain`, `src/application`, `src/infrastructure`, `src/presentation`
  - Instalar dependências de produção: `@nestjs/jwt`, `@nestjs/passport`, `passport`, `passport-jwt`, `bcrypt`, `mongoose`, `@nestjs/mongoose`, `ioredis`, `class-validator`, `class-transformer`, `joi`, `@nestjs/config`
  - Instalar dependências de dev: `jest`, `ts-jest`, `supertest`, `fast-check`, `@types/bcrypt`, `@types/passport-jwt`, `@types/supertest`
  - Criar arquivo `.env.example` com todas as variáveis obrigatórias listadas com valores de exemplo
  - Adicionar `.env` ao `.gitignore`
  - _Requirements: 9.4, 9.5_

- [x] 2. Implementar camada de domínio (entidades, interfaces e erros)
  - [x] 2.1 Criar entidade `User` e interfaces de repositório e cache
    - Criar `src/domain/entities/user.entity.ts` com interface `User { id, name, email, passwordHash, createdAt }`
    - Criar `src/domain/repositories/user-repository.interface.ts` com `IUserRepository { create, findByEmail, findById }`
    - Criar `src/domain/services/cache-service.interface.ts` com `ICacheService { get, set, del }`
    - Criar `src/domain/errors/domain-errors.ts` com classes `EmailAlreadyInUseError`, `InvalidCredentialsError`, `UserNotFoundError`
    - _Requirements: 5.3, 4.3_

- [x] 3. Implementar validação de variáveis de ambiente e ConfigModule
  - [x] 3.1 Criar schema Joi e configurar `ConfigModule` global
    - Criar `src/config/env.validation.ts` com schema Joi validando `PORT`, `MONGODB_URI`, `REDIS_HOST`, `REDIS_PORT`, `JWT_SECRET` (min 16 chars), `JWT_EXPIRES_IN`
    - Configurar `ConfigModule.forRoot({ validationSchema, validationOptions: { abortEarly: false } })` no `AppModule`
    - Garantir que a API encerre com código não-zero e log identificando a variável ausente/inválida quando a validação falhar
    - _Requirements: 9.1, 9.2, 9.3_

- [x] 4. Implementar DTOs de apresentação e ValidationPipe global
  - [x] 4.1 Criar DTOs e configurar ValidationPipe
    - Criar `src/presentation/dtos/register.dto.ts` com `name` (string, 1–100), `email` (IsEmail), `password` (MinLength 8)
    - Criar `src/presentation/dtos/login.dto.ts` com `email` (IsEmail), `password` (MinLength 8)
    - Criar `src/presentation/dtos/user-response.dto.ts` com `id`, `name`, `email`, `createdAt` (sem `passwordHash`)
    - Configurar `ValidationPipe` global com `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true` no `main.ts`
    - _Requirements: 1.3, 2.3_

  - [ ]* 4.2 Escrever property test de validação dos DTOs
    - **Property 8: Validação de entrada rejeita payloads inválidos com resposta estruturada**
    - **Validates: Requirements 1.3, 2.3**
    - Arquivo: `src/infrastructure/validation/register.dto.spec.ts`
    - Usar `fc.record` com `email` sem `@`, `password` com menos de 8 chars, `name` vazio
    - Verificar que `ValidationPipe` retorna HTTP 400 com array de erros por campo

- [x] 5. Implementar infraestrutura de persistência — MongoUserRepository
  - [x] 5.1 Criar Mongoose schema e MongoUserRepository
    - Criar `src/infrastructure/database/schemas/user.schema.ts` com campos `name`, `email` (unique), `passwordHash`, `createdAt` (timestamps)
    - Criar `src/infrastructure/database/repositories/mongo-user.repository.ts` implementando `IUserRepository`
    - Mapear erro MongoDB código 11000 para `EmailAlreadyInUseError`
    - Retornar `null` para `findByEmail`/`findById` quando não encontrado
    - Garantir que falha de conexão na inicialização encerre o processo com código não-zero
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 6. Implementar infraestrutura de cache — RedisCacheService
  - [x] 6.1 Criar RedisCacheService com ioredis
    - Criar `src/infrastructure/cache/redis-cache.service.ts` implementando `ICacheService`
    - Usar `ioredis` com serialização `JSON.stringify`/`JSON.parse`
    - Em falha de conexão: logar erro, retornar `null` para `get`, no-op para `set`/`del`
    - Em falha de deserialização: descartar entrada, retornar `null`
    - Chave de cache no formato `profile:{userId}`
    - _Requirements: 4.3, 4.4, 4.5_

  - [ ]* 6.2 Escrever property test de serialização round-trip do RedisCacheService
    - **Property 7: Serialização round-trip dos dados de perfil no cache**
    - **Validates: Requirements 4.5**
    - Arquivo: `src/infrastructure/cache/redis-cache.service.spec.ts`
    - Usar `fc.record({ id: fc.string(), name: fc.string(), email: fc.emailAddress(), createdAt: fc.date() })`
    - Verificar que `JSON.parse(JSON.stringify(obj))` produz objeto com valores equivalentes

- [x] 7. Implementar AuthService e autenticação JWT
  - [x] 7.1 Criar AuthService com lógica de registro e login
    - Criar `src/application/auth/auth.service.ts`
    - `register`: hash bcrypt (saltRounds=10), criar user via `IUserRepository`, retornar `UserResponseDto` sem `passwordHash`
    - `login`: buscar por email, comparar senha com bcrypt, assinar JWT com `{ userId, email }`, retornar `{ accessToken, expiresIn }`
    - Lançar `InvalidCredentialsError` com mesma mensagem para email inexistente e senha incorreta
    - Retornar HTTP 503 quando `JWT_SECRET` não estiver configurado
    - _Requirements: 1.1, 2.1, 2.2, 2.4, 2.5, 2.6_

  - [ ]* 7.2 Escrever property test de hash de senha (Property 1)
    - **Property 1: Hash de senha na criação do usuário**
    - **Validates: Requirements 1.1, 6.1**
    - Arquivo: `src/auth/auth.service.spec.ts`
    - Usar `fc.string({ minLength: 8 })` para gerar senhas
    - Verificar que `bcrypt.compare(original, hash) === true` e que a resposta não contém `passwordHash`

  - [ ]* 7.3 Escrever property test de payload JWT (Property 2)
    - **Property 2: Token JWT contém payload correto com userId e email**
    - **Validates: Requirements 2.1, 2.4, 2.5, 6.2**
    - Arquivo: `src/auth/auth.service.spec.ts`
    - Usar `fc.record({ email: fc.emailAddress(), password: fc.string({ minLength: 8 }) })`
    - Verificar que payload decodificado contém `userId` e `email` corretos e `exp - iat ≤ 3600`

  - [ ]* 7.4 Escrever property test de mensagem de erro genérica (Property 3)
    - **Property 3: Mensagem de erro de credenciais é sempre genérica**
    - **Validates: Requirements 2.2, 6.3, 6.5**
    - Arquivo: `src/auth/auth.service.spec.ts`
    - Usar `fc.oneof` com email inexistente e email existente com senha errada
    - Verificar que `UnauthorizedException` é lançada com exatamente a mesma mensagem em ambos os casos

- [x] 8. Implementar UserService com lógica de cache
  - [x] 8.1 Criar UserService com getProfile e updateProfile
    - Criar `src/application/user/user.service.ts`
    - `getProfile`: tenta cache, fallback para repositório, armazena no cache com TTL 300s
    - `updateProfile`: invalida cache, persiste no repositório; registra erro de cache sem propagar
    - Lançar `UserNotFoundError` quando usuário não existe no repositório
    - _Requirements: 3.1, 3.4, 3.5, 3.6, 3.7, 3.8, 4.1, 4.2_

  - [ ]* 8.2 Escrever property test de comportamento de cache hit/miss (Property 4)
    - **Property 4: Comportamento de cache hit e cache miss são complementares**
    - **Validates: Requirements 3.4, 4.1, 4.2, 4.3**
    - Arquivo: `src/user/user.service.spec.ts`
    - Usar `fc.string()` para userId + estado do cache (hit/miss) via `fc.boolean()`
    - Verificar: cache hit → `findById` não chamado; cache miss → dados armazenados com TTL=300

  - [ ]* 8.3 Escrever property test de resposta sem passwordHash (Property 5)
    - **Property 5: Resposta do perfil nunca contém passwordHash e sempre contém campos obrigatórios**
    - **Validates: Requirements 3.1, 1.1**
    - Arquivo: `src/user/user.service.spec.ts`
    - Gerar users arbitrários com `fc.record` com todos os campos
    - Verificar que a resposta contém `id`, `name`, `email`, `createdAt` e não contém `passwordHash`

  - [ ]* 8.4 Escrever property test de resiliência a falhas de Redis (Property 6)
    - **Property 6: Falhas de Redis não propagam erro ao cliente**
    - **Validates: Requirements 3.5, 3.6, 3.8, 4.4**
    - Arquivo: `src/user/user.service.spec.ts`
    - Simular estados de falha do Redis (conexão recusada, timeout, deserialização inválida)
    - Verificar que `getProfile` e `updateProfile` completam com sucesso e que o erro é logado

- [x] 9. Implementar JwtStrategy, JwtAuthGuard e decoradores de apresentação
  - [x] 9.1 Criar JwtStrategy, JwtAuthGuard e decorator @GetUser
    - Criar `src/infrastructure/auth/strategies/jwt.strategy.ts` estendendo `PassportStrategy`
    - Extrair `userId` e `email` do payload JWT; retornar HTTP 401 para tokens inválidos/expirados
    - Criar `src/presentation/guards/jwt-auth.guard.ts` estendendo `AuthGuard('jwt')`
    - Criar decorator `@GetUser()` para extrair o usuário autenticado do `request`
    - _Requirements: 3.2, 3.3_

- [x] 10. Implementar Controllers e ExceptionFilter global
  - [x] 10.1 Criar AuthController, ProfileController e AllExceptionsFilter
    - Criar `src/presentation/controllers/auth.controller.ts` com `POST /auth/register` e `POST /auth/login`
    - Criar `src/presentation/controllers/profile.controller.ts` com `GET /profile` protegida por `JwtAuthGuard`
    - Criar `src/presentation/filters/all-exceptions.filter.ts` mapeando erros de domínio para HTTP correto e retornando HTTP 500 para erros inesperados
    - Registrar filter como global no `main.ts`
    - _Requirements: 1.1, 1.2, 1.3, 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.7_

- [x] 11. Checkpoint — Garantir que todos os testes unitários passam
  - Ensure all tests pass, ask the user if questions arise.

- [x] 12. Implementar módulos NestJS e wiring de dependências
  - [x] 12.1 Criar AuthModule, UserModule, CacheModule e AppModule
    - Criar `src/auth/auth.module.ts` importando `UserModule`, `JwtModule` (com secret e expiresIn do ConfigService)
    - Criar `src/user/user.module.ts` importando `MongooseModule` e `CacheModule`
    - Criar `src/infrastructure/cache/cache.module.ts` configurando `RedisCacheService` com parâmetros do ConfigService
    - Atualizar `AppModule` conectando todos os módulos com `ConfigModule` global e `MongooseModule.forRootAsync`
    - Registrar `MongoUserRepository` como provider com token `IUserRepository` e `RedisCacheService` com token `ICacheService`
    - _Requirements: 2.6, 5.2, 5.4, 9.1_

- [x] 13. Configurar containerização com Docker e Docker Compose
  - [x] 13.1 Criar Dockerfile multi-stage e docker-compose.yml
    - Criar `Dockerfile` com estágio `builder` (instala deps + compila TypeScript) e estágio `production` (somente JS compilado + runtime deps)
    - Criar `docker-compose.yml` com serviços `api`, `mongodb` (mongo:7), `redis` (redis:7-alpine)
    - Configurar `healthcheck` para mongodb e redis com intervalo 10s, timeout 5s, 5 tentativas
    - Configurar `depends_on` do serviço `api` com condição `service_healthy`
    - Configurar volume nomeado `mongo_data` para MongoDB e `redis_data` com AOF habilitado para Redis
    - Configurar rede Docker compartilhada para comunicação entre serviços pelo nome
    - Configurar hot-reload via `npm run start:dev` com volume de código-fonte para ambiente dev
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_

- [x] 14. Implementar testes E2E com Supertest
  - [x] 14.1 Criar suíte de testes E2E
    - Criar `test/app.e2e-spec.ts` com instâncias dedicadas de MongoDB e Redis para testes
    - Implementar `beforeEach` limpando coleções MongoDB e executando `FLUSHALL` no Redis
    - Implementar `afterAll` fechando conexões e destruindo o app NestJS
    - Cobrir: `POST /auth/register` → 201 sem `passwordHash`; `POST /auth/login` → 200 com `accessToken`; login com email inexistente e senha errada → 401 mesma mensagem; `GET /profile` sem token → 401; `GET /profile` com token válido → 200 com campos corretos; `POST /auth/register` com dados inválidos → 400
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_

- [x] 15. Checkpoint final — Garantir que todos os testes passam
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tarefas marcadas com `*` são opcionais e podem ser puladas para um MVP mais rápido
- Cada tarefa referencia requisitos específicos para rastreabilidade
- Os property tests usam `fast-check` com mínimo de 100 iterações por propriedade e incluem comentário no formato `// Feature: nestjs-auth-api, Property {N}: {texto}`
- Os testes unitários usam `jest.fn()` para substituir todas as dependências externas (repositório, cache, JWT), sem I/O real
- Checkpoints garantem validação incremental antes de avançar para camadas externas
- A inversão de dependência via tokens `IUserRepository` e `ICacheService` é o que permite os mocks nos testes

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["2.1", "3.1"] },
    { "id": 1, "tasks": ["4.1", "5.1", "6.1"] },
    { "id": 2, "tasks": ["4.2", "6.2", "7.1", "9.1"] },
    { "id": 3, "tasks": ["7.2", "7.3", "7.4", "8.1"] },
    { "id": 4, "tasks": ["8.2", "8.3", "8.4", "10.1"] },
    { "id": 5, "tasks": ["12.1"] },
    { "id": 6, "tasks": ["13.1"] },
    { "id": 7, "tasks": ["14.1"] }
  ]
}
```
