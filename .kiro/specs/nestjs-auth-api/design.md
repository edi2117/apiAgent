# Design Document

## Overview

Este documento descreve a arquitetura técnica da API RESTful de autenticação construída com **NestJS**, seguindo os princípios de **Clean Architecture** e **Domain-Driven Design (DDD)**. O sistema expõe endpoints de cadastro, login e perfil protegido, com persistência no **MongoDB** via Mongoose, cache no **Redis** com TTL de 300 segundos, autenticação via **JWT** e containerização completa com **Docker multi-stage + Docker Compose**.

### Objetivos de Design

- **Separação de responsabilidades**: cada camada (domain, application, infrastructure, presentation) possui papel claro e não vaza para as demais.
- **Testabilidade**: dependências injetadas via interfaces, permitindo substituição por mocks em testes.
- **Resiliência**: falhas no Redis não propagam erro ao cliente; falhas no MongoDB encerram o processo.
- **Segurança**: senhas armazenadas apenas como hash bcrypt; tokens JWT assinados com chave secreta via env var; mensagens de erro de autenticação nunca revelam qual campo está errado.
- **Observabilidade**: logs estruturados para erros críticos de infraestrutura.

---

## Architecture

### Visão Geral em Camadas (Clean Architecture)

```
┌─────────────────────────────────────────────────────────┐
│                   Presentation Layer                    │
│        (Controllers, Guards, DTOs, Pipes, Filters)      │
├─────────────────────────────────────────────────────────┤
│                   Application Layer                     │
│            (AuthService, UserService, Use Cases)        │
├─────────────────────────────────────────────────────────┤
│                    Domain Layer                         │
│        (User Entity, Repository Interfaces, Errors)     │
├─────────────────────────────────────────────────────────┤
│                 Infrastructure Layer                    │
│   (MongoUserRepository, RedisCacheService, JwtService,  │
│    Mongoose Schemas, NestJS ConfigModule)               │
└─────────────────────────────────────────────────────────┘
```

### Regra de Dependência

As camadas internas (domain, application) **nunca** importam camadas externas. A inversão de dependência é feita via interfaces (`IUserRepository`, `ICacheService`) definidas no domínio e implementadas na infraestrutura.

### Fluxo de Requisição: POST /auth/login

```
Client → AuthController → AuthService
  AuthService → IUserRepository.findByEmail()
             → bcrypt.compare()
             → JwtService.sign()
  AuthController ← { accessToken, expiresIn }
Client ← HTTP 200
```

### Fluxo de Requisição: GET /profile (cache hit)

```
Client → JwtAuthGuard (valida token) → ProfileController
  ProfileController → UserService.getProfile(userId)
    UserService → ICacheService.get('profile:{userId}')
               ← dados do cache (cache hit)
  ProfileController ← UserDto
Client ← HTTP 200
```

### Fluxo de Requisição: GET /profile (cache miss)

```
Client → JwtAuthGuard → ProfileController
  ProfileController → UserService.getProfile(userId)
    UserService → ICacheService.get('profile:{userId}') ← null
    UserService → IUserRepository.findById(userId)
    UserService → ICacheService.set('profile:{userId}', data, 300)
  ProfileController ← UserDto
Client ← HTTP 200
```

### Diagrama de Módulos NestJS

```mermaid
graph TD
  AppModule --> AuthModule
  AppModule --> UserModule
  AppModule --> ConfigModule
  AuthModule --> UserModule
  AuthModule --> JwtModule
  UserModule --> MongooseModule
  UserModule --> CacheModule
  CacheModule --> Redis[(Redis)]
  MongooseModule --> MongoDB[(MongoDB)]
```

---

## Components and Interfaces

### Presentation Layer

#### `AuthController`
- `POST /auth/register` — valida `RegisterDto` via `ValidationPipe`, delega a `AuthService.register()`
- `POST /auth/login` — valida `LoginDto`, delega a `AuthService.login()`

#### `ProfileController`
- `GET /profile` — protegida por `JwtAuthGuard`, extrai `userId` do JWT payload via `@GetUser()` decorator, delega a `UserService.getProfile()`

#### `JwtAuthGuard`
- Estende `AuthGuard('jwt')` do `@nestjs/passport`
- Retorna `HTTP 401` para tokens ausentes, expirados ou com assinatura inválida

#### `ValidationPipe` (global)
- Configurado com `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`
- Retorna `HTTP 400` com array de erros quando a validação falha

#### DTOs
- `RegisterDto`: `name` (string, 1–100), `email` (email válido), `password` (min 8)
- `LoginDto`: `email` (email válido), `password` (min 8)
- `UserResponseDto`: `id`, `name`, `email`, `createdAt` (sem `passwordHash`)

### Application Layer

#### `AuthService`
```typescript
interface AuthService {
  register(dto: RegisterDto): Promise<UserResponseDto>
  login(dto: LoginDto): Promise<{ accessToken: string; expiresIn: number }>
}
```
- `register`: hash da senha via bcrypt (saltRounds=10), cria user via `IUserRepository`, retorna `UserResponseDto`
- `login`: busca user por email, compara senha com bcrypt, assina JWT com `{ userId, email }`, retorna token

#### `UserService`
```typescript
interface UserService {
  getProfile(userId: string): Promise<UserResponseDto>
  updateProfile(userId: string, data: Partial<User>): Promise<UserResponseDto>
}
```
- `getProfile`: tenta cache primeiro, fallback para repositório, armazena no cache
- `updateProfile`: invalida cache, persiste no repositório, registra erro de cache sem propagar

### Domain Layer

#### `User` (Entity)
```typescript
interface User {
  id: string
  name: string
  email: string
  passwordHash: string
  createdAt: Date
}
```

#### `IUserRepository` (Interface)
```typescript
interface IUserRepository {
  create(data: CreateUserInput): Promise<User>
  findByEmail(email: string): Promise<User | null>
  findById(id: string): Promise<User | null>
}
```

#### `ICacheService` (Interface)
```typescript
interface ICacheService {
  get<T>(key: string): Promise<T | null>
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>
  del(key: string): Promise<void>
}
```

#### Domain Errors
- `EmailAlreadyInUseError` → mapeado para `HTTP 409`
- `InvalidCredentialsError` → mapeado para `HTTP 401` (mensagem genérica)
- `UserNotFoundError` → mapeado para `HTTP 404`

### Infrastructure Layer

#### `MongoUserRepository` (implementa `IUserRepository`)
- Usa Mongoose `UserModel` para operações CRUD
- Traduz erro de duplicidade do MongoDB (código 11000) para `EmailAlreadyInUseError`

#### `RedisCacheService` (implementa `ICacheService`)
- Usa `ioredis` para comunicação com Redis
- Serializa/deserializa via `JSON.stringify`/`JSON.parse`
- Em caso de falha de conexão: loga o erro, retorna `null` para `get`, no-op para `set`/`del`
- Em caso de falha de deserialização: descarta entrada, retorna `null`

#### `JwtStrategy` (Passport)
- Valida Bearer Token JWT
- Extrai `userId` e `email` do payload
- Retorna `HTTP 401` para tokens inválidos/expirados

#### `ConfigService` (NestJS ConfigModule)
- Valida variáveis de ambiente obrigatórias na inicialização via Joi schema
- Em caso de variável ausente ou inválida: loga erro e encerra processo com código não-zero

---

## Data Models

### MongoDB — User Schema (Mongoose)

```typescript
const UserSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
)
```

**Índices:**
- `email`: índice único (criado pelo campo `unique: true`)

**Mapeamento de domínio → persistência:**

| Campo Domínio | Campo MongoDB | Tipo        | Observação                    |
|---------------|---------------|-------------|-------------------------------|
| `id`          | `_id`         | ObjectId    | Convertido para string        |
| `name`        | `name`        | String      | Max 100 chars                 |
| `email`       | `email`       | String      | lowercase, unique             |
| `passwordHash`| `passwordHash`| String      | bcrypt hash                   |
| `createdAt`   | `createdAt`   | Date        | Auto pelo Mongoose timestamps |

### Redis — Cache Entry

**Chave:** `profile:{userId}` (ex: `profile:64a1f2e3b7c4d5e6f7890abc`)

**Valor (JSON serializado):**
```json
{
  "id": "64a1f2e3b7c4d5e6f7890abc",
  "name": "João Silva",
  "email": "joao@example.com",
  "createdAt": "2024-01-15T10:30:00.000Z"
}
```

**TTL:** 300 segundos (configuração da aplicação, não do servidor Redis)

### JWT Payload

```json
{
  "userId": "64a1f2e3b7c4d5e6f7890abc",
  "email": "joao@example.com",
  "iat": 1705312200,
  "exp": 1705315800
}
```

### Variáveis de Ambiente

| Variável        | Tipo    | Obrigatória | Exemplo               | Validação                        |
|-----------------|---------|-------------|----------------------|----------------------------------|
| `PORT`          | number  | sim         | `3000`               | inteiro positivo                 |
| `MONGODB_URI`   | string  | sim         | `mongodb://...`      | URI não-vazia                    |
| `REDIS_HOST`    | string  | sim         | `redis`              | string não-vazia                 |
| `REDIS_PORT`    | number  | sim         | `6379`               | inteiro positivo                 |
| `JWT_SECRET`    | string  | sim         | `supersecretkey`     | string não-vazia, min 16 chars   |
| `JWT_EXPIRES_IN`| string  | sim         | `3600`               | número em segundos, valor válido |

### Docker Compose — Serviços

| Serviço   | Imagem                  | Porta Interna | Porta Host | Volume                    |
|-----------|-------------------------|---------------|------------|---------------------------|
| `api`     | build local (Dockerfile)| 3000          | 3000       | `.:/app` (dev apenas)     |
| `mongodb` | `mongo:7`               | 27017         | 27017      | `mongo_data:/data/db`     |
| `redis`   | `redis:7-alpine`        | 6379          | 6379       | `redis_data:/data`        |

---

## Correctness Properties

*Uma propriedade é uma característica ou comportamento que deve ser verdadeiro em todas as execuções válidas de um sistema — essencialmente, uma declaração formal sobre o que o sistema deve fazer. Propriedades servem como ponte entre especificações legíveis por humanos e garantias de correção verificáveis por máquina.*

> **Nota de reflexão:** Após análise de redundância, os requisitos 6.1–6.5 (sobre como os testes unitários devem funcionar) foram consolidados nas propriedades do sistema subjacentes que eles validam (Properties 1–3). Os requisitos 4.1, 4.2 e 3.4 foram consolidados em Properties 4 e 5. Os requisitos 3.5, 3.6 e 3.8 foram consolidados em Property 6.

---

### Property 1: Hash de senha na criação do usuário

*Para qualquer* string de senha com 8 ou mais caracteres fornecida em `POST /auth/register`, o `AuthService.register` deve armazenar no repositório um `passwordHash` que passe na verificação `bcrypt.compare(senha_original, passwordHash)` — e a resposta retornada ao chamador não deve conter o campo `passwordHash`.

**Validates: Requirements 1.1, 6.1**

---

### Property 2: Token JWT contém payload correto com userId e email

*Para qualquer* usuário cadastrado com `email` e `password` válidos, ao realizar login com sucesso via `POST /auth/login`, o `accessToken` retornado deve ser um JWT cujo payload contenha `userId` (igual ao `id` do usuário no repositório) e `email` (igual ao email cadastrado), com expiração máxima de 3600 segundos.

**Validates: Requirements 2.1, 2.4, 2.5, 6.2**

---

### Property 3: Mensagem de erro de credenciais é sempre genérica

*Para qualquer* par de credenciais de login inválidas — independente de o `email` não existir ou de o `email` existir mas a `password` estar incorreta — o `AuthService.login` deve lançar `UnauthorizedException` com **exatamente a mesma** mensagem de erro em ambos os casos, sem revelar qual campo está errado.

**Validates: Requirements 2.2, 6.3, 6.5**

---

### Property 4: Comportamento de cache hit e cache miss são complementares

*Para qualquer* `userId` válido: (a) se o perfil **está** no cache, `UserService.getProfile(userId)` deve retornar os dados do cache sem invocar `IUserRepository.findById`; (b) se o perfil **não está** no cache, `UserService.getProfile(userId)` deve consultar o repositório, armazenar o resultado no cache com chave exatamente `profile:{userId}` e TTL de 300 segundos, e retornar dados idênticos aos do repositório.

**Validates: Requirements 3.4, 4.1, 4.2, 4.3**

---

### Property 5: Resposta do perfil nunca contém passwordHash e sempre contém campos obrigatórios

*Para qualquer* usuário autenticado com token JWT válido cujo `userId` exista no sistema (seja via cache ou repositório), o objeto retornado em `GET /profile` deve conter os campos `id`, `name`, `email` e `createdAt`, e **não deve conter** o campo `passwordHash` em hipótese alguma.

**Validates: Requirements 3.1, 1.1**

---

### Property 6: Resiliência: falhas de Redis não propagam erro ao cliente

*Para qualquer* `userId` e qualquer estado de falha simulada do Redis (conexão recusada, timeout, erro de deserialização): (a) `UserService.getProfile(userId)` deve completar com sucesso retornando os dados do repositório sem lançar exceção; (b) `UserService.updateProfile(userId, data)` deve completar com sucesso persistindo os dados no repositório e invalidando o cache (ou tentando), sem lançar exceção ao chamador — o erro de cache deve ser registrado em log.

**Validates: Requirements 3.5, 3.6, 3.8, 4.4**

---

### Property 7: Serialização round-trip dos dados de perfil no cache

*Para qualquer* objeto `UserResponseDto` com valores arbitrários nos campos `id` (string), `name` (string), `email` (string) e `createdAt` (Date/string), a operação de serializar via `JSON.stringify` seguida de deserializar via `JSON.parse` deve produzir um objeto com valores equivalentes em todos os campos — garantindo que os dados armazenados e recuperados do Redis são idênticos aos originais.

**Validates: Requirements 4.5**

---

### Property 8: Validação de entrada rejeita payloads inválidos com resposta estruturada

*Para qualquer* payload enviado a `POST /auth/register` ou `POST /auth/login` que contenha pelo menos um campo inválido (email sem `@` e domínio, `password` com menos de 8 caracteres, `name` vazio ou ausente), a `ValidationPipe` deve retornar `HTTP 400` com um corpo contendo um array onde cada elemento identifica o campo inválido e o motivo da rejeição.

**Validates: Requirements 1.3, 2.3**

---

## Error Handling

### Mapeamento de Erros → HTTP

| Situação                                           | HTTP Status | Corpo da Resposta                                     |
|----------------------------------------------------|-------------|-------------------------------------------------------|
| Email já em uso (`EmailAlreadyInUseError`)         | 409         | `{ "message": "email already in use" }`               |
| Credenciais inválidas (`InvalidCredentialsError`)  | 401         | `{ "message": "invalid credentials" }`                |
| Usuário não encontrado (`UserNotFoundError`)       | 404         | `{ "message": "user not found" }`                     |
| Validação de DTO                                   | 400         | `{ "message": [...], "error": "Bad Request" }`        |
| Token ausente/inválido/expirado                    | 401         | `{ "message": "Unauthorized" }`                       |
| Serviço indisponível (MongoDB + Redis falhos)      | 503         | `{ "message": "service unavailable" }`                |
| JWT_SECRET ausente                                 | 503         | `{ "message": "authentication service unavailable" }` |

### Exceção Global (`AllExceptionsFilter`)

Um `ExceptionFilter` global irá:
1. Capturar `HttpException` e retornar o status/mensagem originais
2. Capturar erros de domínio (`EmailAlreadyInUseError`, etc.) e mapear para o HTTP correto
3. Capturar erros inesperados e retornar `HTTP 500` com log do stack trace

### Resiliência do Cache

```
getProfile(userId):
  try:
    cached = await cache.get('profile:{userId}')
    if cached: return cached
  catch CacheError:
    logger.error('Redis unavailable', error)
    // continua sem cache

  user = await repository.findById(userId)
  if !user: throw UserNotFoundError

  try:
    await cache.set('profile:{userId}', user, 300)
  catch CacheError:
    logger.error('Redis set failed', error)
    // continua sem armazenar no cache

  return user
```

### Validação de Variáveis de Ambiente (Joi)

```typescript
Joi.object({
  PORT: Joi.number().integer().positive().required(),
  MONGODB_URI: Joi.string().uri().required(),
  REDIS_HOST: Joi.string().min(1).required(),
  REDIS_PORT: Joi.number().integer().positive().required(),
  JWT_SECRET: Joi.string().min(16).required(),
  JWT_EXPIRES_IN: Joi.number().integer().positive().max(86400).required(),
})
```

---

## Testing Strategy

### Abordagem Dual de Testes

A suíte de testes combina **testes unitários com mocks** para lógica de negócio isolada e **testes E2E com Supertest** para validação dos fluxos de ponta a ponta.

### Testes Unitários (Jest)

**AuthService:**
- Mock de `IUserRepository` e `JwtService` com `jest.fn()`
- Nenhuma chamada real de I/O (banco, rede, Redis)
- Foco nas properties 1, 2, 3 e nos casos de erro

**UserService:**
- Mock de `IUserRepository` e `ICacheService`
- Cenários: cache hit, cache miss, falha de Redis, usuário não encontrado
- Foco nas properties 4, 5, 6, 7

**RedisCacheService:**
- Mock do cliente `ioredis`
- Testa serialização/deserialização, falha de conexão, falha de deserialização
- Foco na property 8

**ValidationPipe (DTOs):**
- Testes com dados válidos e inválidos para cada DTO
- Foco na property 9

### Testes de Propriedade (Jest + fast-check)

A biblioteca **[fast-check](https://fast-check.dev/)** será utilizada para property-based testing, configurada com mínimo de **100 iterações** por propriedade.

Cada teste de propriedade deve incluir um comentário de referência no formato:
```
// Feature: nestjs-auth-api, Property {N}: {texto da propriedade}
```

| Property | Gerador de Input                                              | Invariante Verificada                                                      |
|----------|---------------------------------------------------------------|----------------------------------------------------------------------------|
| 1        | `fc.string({ minLength: 8 })` (senha)                         | `bcrypt.compare(original, hash) === true`, sem `passwordHash` na resposta  |
| 2        | `fc.record({ email: emailArb, password: passArb })`           | JWT payload contém `userId` e `email` corretos, `exp - iat ≤ 3600`         |
| 3        | `fc.oneof(emailInexistenteArb, emailExistenteSenhaErradaArb)` | Mesma mensagem de erro em ambos os casos                                   |
| 4        | `fc.string()` (userId) + estado do cache (hit/miss)           | Cache hit: `findById` não chamado; cache miss: dados armazenados com TTL=300 |
| 5        | userId válido (cache ou repositório)                          | Resposta sem `passwordHash`, com `id`, `name`, `email`, `createdAt`        |
| 6        | userId + estado de falha do Redis                             | Nenhuma exceção lançada; repositório chamado; erro logado                  |
| 7        | `fc.record` com campos do `UserResponseDto`                   | `JSON.parse(JSON.stringify(obj))` produz objeto equivalente                |
| 8        | Payloads inválidos (`email` sem `@`, `password` < 8 chars)    | HTTP 400 com array de erros identificando cada campo inválido               |

### Testes E2E (Supertest)

- Banco de dados e Redis dedicados para testes (variáveis de ambiente separadas)
- `beforeEach`: limpa coleções do MongoDB e flush do Redis
- `afterAll`: fecha conexões e destrói o app NestJS

**Cenários cobertos (Requirement 7):**
1. `POST /auth/register` → 201 com `{ id, name, email }` sem `passwordHash`
2. `POST /auth/login` → 200 com `{ accessToken, expiresIn }`
3. `POST /auth/login` (email inexistente) → 401 mesma mensagem
4. `POST /auth/login` (senha errada) → 401 mesma mensagem
5. `GET /profile` sem Authorization → 401
6. `GET /profile` com token válido → 200 com `{ id, name, email, createdAt }` sem `passwordHash`
7. `POST /auth/register` com dados inválidos → 400 com array de erros

### Estrutura de Arquivos de Teste

```
src/
  auth/
    auth.service.spec.ts          # Testes unitários + property tests do AuthService
  user/
    user.service.spec.ts          # Testes unitários + property tests do UserService
  infrastructure/
    cache/
      redis-cache.service.spec.ts # Property test da serialização round-trip
    validation/
      register.dto.spec.ts        # Property test de validação de DTOs

test/
  app.e2e-spec.ts                 # Testes E2E com Supertest
```

### Cobertura Esperada

- Branches críticos: ≥ 90%
- Linhas de lógica de negócio (AuthService, UserService): ≥ 95%
- Infrastructure (MongoUserRepository, RedisCacheService): cobertos por E2E + testes unitários com mocks
