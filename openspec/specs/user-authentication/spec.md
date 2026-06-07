# Capability: User Authentication

> Historical baseline — documents the authentication system as it exists in
> the codebase. Created from architectural exploration, not from a code
> change. Serves as the source of truth for future modifications.

## Purpose

Provide a JWT-based authentication API for the `apitoagent` service,
backed by MongoDB (persistence) and Redis (cache), following a clean
architecture / hexagonal layout that isolates the domain from
infrastructure concerns.

The system supports user registration, login, and authenticated profile
retrieval. Passwords are never stored or transmitted in plain text.
Authentication is stateless (Bearer JWT) and profile reads are accelerated
by a Redis cache-aside layer that fails soft when the cache is
unavailable.

## Architecture Overview

```
┌──────────────────────────────────────────────────────────────────┐
│                    PRESENTATION (HTTP entry)                     │
│  controllers · dtos · guards · decorators · filters              │
│  · AuthController     POST /auth/register · POST /auth/login     │
│  · ProfileController  GET /profile (JWT-protected)               │
└──────────────────────────┬───────────────────────────────────────┘
                           │ depends on
┌──────────────────────────▼───────────────────────────────────────┐
│                   APPLICATION (use cases)                        │
│  · AuthService   register · login (bcrypt + JWT sign)            │
│  · UserService   getProfile (cache-aside) · updateProfile        │
└──────────────────────────┬───────────────────────────────────────┘
                           │ depends on
┌──────────────────────────▼───────────────────────────────────────┐
│                       DOMAIN (core)                              │
│  · entity  : User                                                │
│  · errors  : EmailAlreadyInUseError · InvalidCredentialsError · │
│              UserNotFoundError                                   │
│  · ports   : IUserRepository · ICacheService                     │
│              DI tokens: USER_REPOSITORY · CACHE_SERVICE          │
└──────────────────────────▲───────────────────────────────────────┘
                           │ implements
┌──────────────────────────┴───────────────────────────────────────┐
│               INFRASTRUCTURE (adapters)                         │
│  · database  : UserSchemaClass (Mongoose) + MongoUserRepository │
│  · cache     : AppCacheModule + RedisCacheService (ioredis)     │
│  · auth      : JwtStrategy (passport-jwt)                        │
└──────────────────────────────────────────────────────────────────┘

External: MongoDB 7 · Redis 7 · JWT (HS256)
```

Dependency rule: every layer points to `domain`. Application and domain
have **no** knowledge of Mongoose, Redis, or Express.

## NestJS Module Graph

```
AppModule
├── ConfigModule.forRoot      (global · Joi validates .env at boot)
├── MongooseModule.forRootAsync  (connects MONGODB_URI)
├── AuthModule
│   ├── imports: UserModule, PassportModule, JwtModule.registerAsync
│   ├── providers: AuthService, JwtStrategy
│   └── controllers: AuthController
└── UserModule
    ├── imports: MongooseModule.forFeature('User'), AppCacheModule
    ├── controllers: ProfileController
    ├── providers:
    │     { provide: USER_REPOSITORY, useClass: MongoUserRepository }
    │     UserService
    └── exports: [UserService, USER_REPOSITORY]
```

`AppCacheModule` provides:
- `REDIS_CLIENT` → `ioredis` instance (host/port from `ConfigService`)
- `CACHE_SERVICE` → `RedisCacheService` implementing `ICacheService`

## Source Tree

```
src/
├── main.ts                       bootstrap · ValidationPipe · Swagger /docs
├── app.module.ts                 composition root
├── config/
│   └── env.validation.ts         Joi schema (PORT, MONGODB_URI,
│                                  REDIS_HOST/PORT, JWT_SECRET, JWT_EXPIRES_IN)
├── domain/                       pure core, no external libs
│   ├── entities/user.entity.ts
│   ├── errors/domain-errors.ts
│   ├── repositories/user-repository.interface.ts   (+ token USER_REPOSITORY)
│   ├── services/cache-service.interface.ts          (+ token CACHE_SERVICE)
│   └── index.ts                                     barrel
├── application/                  use cases
│   ├── auth/auth.service.ts                          register · login
│   └── user/user.service.ts                          getProfile · updateProfile
├── infrastructure/               adapters
│   ├── auth/strategies/jwt.strategy.ts               validates Bearer token
│   ├── cache/
│   │   ├── cache.module.ts
│   │   └── redis-cache.service.ts                    get · set (TTL s) · del
│   └── database/
│       ├── schemas/user.schema.ts                    @Schema Mongoose
│       └── repositories/mongo-user.repository.ts     IUserRepository in Mongoose
└── presentation/                 HTTP boundary
    ├── controllers/
    │   ├── auth.controller.ts      POST /auth/register · POST /auth/login
    │   └── profile.controller.ts   GET /profile
    ├── dtos/
    │   ├── login.dto.ts            class-validator (IsEmail, MinLength 8)
    │   ├── register.dto.ts         + IsString · MinLength 1 · MaxLength 100
    │   └── user-response.dto.ts    output shape
    ├── decorators/get-user.decorator.ts   @GetUser() injects req.user
    ├── filters/all-exceptions.filter.ts   maps domain-errors → HTTP
    └── guards/jwt-auth.guard.ts           AuthGuard('jwt')
```

## Requirements

### Requirement: User Registration
The system SHALL allow new users to create an account by providing a
name, an e-mail, a password, and a role, and SHALL persist the account
in MongoDB with the password stored as a bcrypt hash.

- The e-mail SHALL be unique across the collection.
- The e-mail SHALL be normalized to lowercase and trimmed before
  persistence and lookup.
- The plaintext password SHALL never be written to the database or
  returned by any endpoint.
- The system SHALL reject registration when the e-mail is already
  registered and return HTTP 409.
- The `role` field SHALL be present on every new user; when omitted
  on `POST /auth/register`, the system SHALL default it to
  `customer`.
- The `role` SHALL be one of the literal values `customer` or
  `employee`; any other value SHALL be rejected with HTTP 400.
- Every new user SHALL be created with `active: true`.

#### Scenario: Successful registration
- **WHEN** a client `POST /auth/register` with a valid body
  (`name`, unique `email`, password ≥ 8 chars, optional `role`)
- **THEN** the system persists the user, returns `201 Created` with a
  `UserResponseDto` (`id`, `name`, `email`, `role`, `active`,
  `createdAt`), and the response body contains no password or hash
  field

#### Scenario: Default role is customer
- **WHEN** a client `POST /auth/register` without a `role` field
- **THEN** the system persists the user with `role: "customer"` and
  returns it in the response

#### Scenario: Duplicate e-mail
- **WHEN** a client `POST /auth/register` with an e-mail that already
  exists in the collection
- **THEN** the system returns `409 Conflict` with body
  `{ "message": "email already in use" }`

#### Scenario: Invalid role
- **WHEN** a client `POST /auth/register` with a `role` value other
  than `customer` or `employee`
- **THEN** the system returns `400 Bad Request` with a message
  stating the role is not valid

#### Scenario: Invalid payload
- **WHEN** a client `POST /auth/register` with a payload that fails
  `class-validator` (e.g. malformed e-mail, password < 8, missing name)
- **THEN** the global `ValidationPipe` returns `400 Bad Request` with a
  list of validation messages

### Requirement: User Login
The system SHALL authenticate a user by e-mail + password and SHALL
return a signed JWT access token on success.

- The system SHALL compare the supplied password against the stored
  bcrypt hash with constant-time comparison.
- The system SHALL NOT distinguish between "unknown e-mail" and
  "wrong password" — both yield the same 401 response.
- The JWT SHALL be signed with HS256 using the configured `JWT_SECRET`
  and SHALL expire after `JWT_EXPIRES_IN` seconds.
- The JWT payload SHALL contain at minimum `userId`, `email`,
  `role`, and `active`.
- The system SHALL reject login for an account with `active: false`
  and return HTTP 403 with body
  `{ "message": "user is inactive" }`.

#### Scenario: Successful login
- **WHEN** a client `POST /auth/login` with valid credentials of an
  active user
- **THEN** the system returns `200 OK` with body
  `{ "accessToken": "<jwt>", "expiresIn": <seconds> }` and the JWT
  payload contains `userId`, `email`, `role`, and `active: true`

#### Scenario: Unknown e-mail
- **WHEN** a client `POST /auth/login` with an e-mail that is not in
  the database
- **THEN** the system returns `401 Unauthorized` with body
  `{ "message": "invalid credentials" }`

#### Scenario: Wrong password
- **WHEN** a client `POST /auth/login` with a known e-mail but the
  wrong password
- **THEN** the system returns `401 Unauthorized` with body
  `{ "message": "invalid credentials" }`

#### Scenario: Inactive account
- **WHEN** a client `POST /auth/login` with valid credentials of an
  account with `active: false`
- **THEN** the system returns `403 Forbidden` with body
  `{ "message": "user is inactive" }`

### Requirement: Authenticated Profile Retrieval
The system SHALL expose `GET /profile` that returns the authenticated
user's profile and SHALL cache the response in Redis to accelerate
repeated reads.

- The endpoint SHALL require a valid Bearer JWT in the
  `Authorization` header.
- The endpoint SHALL return the profile from Redis when a fresh cache
  entry exists.
- The endpoint SHALL fall back to MongoDB on cache miss and SHALL
  repopulate the cache with a TTL of 300 seconds.
- The system SHALL NOT propagate Redis failures to the client — a
  cache outage MUST degrade to direct MongoDB reads.
- The endpoint SHALL return 404 if the user identified by the token
  no longer exists in the database.
- The endpoint SHALL return 401 if the user identified by the token
  has `active: false` in the database.
- The response SHALL include `id`, `name`, `email`, `role`,
  `active`, `createdAt` and SHALL NOT include `passwordHash`.

#### Scenario: Cache hit
- **WHEN** an authenticated client calls `GET /profile` and
  `profile:<userId>` exists in Redis and has not expired
- **THEN** the system returns the cached `UserResponseDto` without
  touching MongoDB

#### Scenario: Cache miss
- **WHEN** an authenticated client calls `GET /profile` and no fresh
  cache entry exists
- **THEN** the system reads from MongoDB, populates
  `profile:<userId>` with a 300-second TTL, and returns the profile

#### Scenario: Redis unavailable
- **WHEN** Redis is down and a client calls `GET /profile`
- **THEN** the system logs the cache error, reads the profile from
  MongoDB, and still returns `200 OK`

#### Scenario: User no longer exists
- **WHEN** an authenticated client calls `GET /profile` and the
  `userId` in the token has been removed from the database
- **THEN** the system returns `404 Not Found` with body
  `{ "message": "user not found" }`

#### Scenario: Inactive user rejected
- **WHEN** an authenticated client calls `GET /profile` and the
  `userId` in the token has `active: false` in the database
- **THEN** the system returns `401 Unauthorized` and SHALL NOT
  return the profile

#### Scenario: Missing or invalid token
- **WHEN** a client calls `GET /profile` without a Bearer token, with
  an expired token, or with a token signed by a different secret
- **THEN** `JwtAuthGuard` returns `401 Unauthorized`

### Requirement: Profile Update
The system SHALL support updating the authenticated user's profile
fields and SHALL invalidate the corresponding cache entry.

- The system SHALL delete the `profile:<userId>` Redis key before
  applying the update.
- A Redis failure during invalidation SHALL be logged and SHALL NOT
  prevent the update from being applied.
- The endpoint SHALL return the merged profile (existing data ∪
  supplied partial data) as a `UserResponseDto`.
- When the update changes the user's `role`, the system SHALL also
  invalidate the alternate cache key for the new role
  (`profile:<userId>:<newRole>`), if any.

#### Scenario: Successful update
- **WHEN** an authenticated client updates their profile with a
  partial payload
- **THEN** the system invalidates `profile:<userId>`, persists the
  change, and returns the merged profile

#### Scenario: Role change invalidates new role cache key
- **WHEN** an authenticated client changes their role from
  `customer` to `employee`
- **THEN** the system invalidates both `profile:<userId>` and
  `profile:<userId>:employee` before returning the response

### Requirement: Environment Validation
The system SHALL validate required environment variables at boot using
Joi and SHALL refuse to start if any are missing or malformed.

- Required variables: `PORT`, `MONGODB_URI`, `REDIS_HOST`, `REDIS_PORT`,
  `JWT_SECRET` (≥ 16 chars), `JWT_EXPIRES_IN` (1–86400 seconds).
- Unknown variables SHALL be allowed (`allowUnknown: true`).
- Validation SHALL collect all errors before failing
  (`abortEarly: false`).

#### Scenario: Missing JWT_SECRET
- **WHEN** the process starts without `JWT_SECRET`
- **THEN** the application crashes during boot with a clear Joi
  validation error

### Requirement: Domain Error Translation
The system SHALL translate domain errors into HTTP responses through a
global `AllExceptionsFilter` so that controllers do not need to
handle them individually.

| Domain error              | HTTP status | Body                                 |
|---------------------------|-------------|--------------------------------------|
| `EmailAlreadyInUseError`  | 409         | `{ "message": "email already in use" }` |
| `InvalidCredentialsError` | 401         | `{ "message": "invalid credentials" }`  |
| `UserNotFoundError`       | 404         | `{ "message": "user not found" }`       |
| Any other uncaught error  | 500         | `{ "message": "internal server error" }` (stack logged) |

#### Scenario: Email already in use
- **WHEN** a service throws `EmailAlreadyInUseError`
- **THEN** the filter returns HTTP 409 with body
  `{ "message": "email already in use" }`

#### Scenario: Unknown error
- **WHEN** an uncaught, non-`HttpException` error reaches the filter
- **THEN** the filter logs the stack and returns HTTP 500 with body
  `{ "message": "internal server error" }`

### Requirement: API Documentation
The system SHALL expose an OpenAPI 3 document at `GET /docs` built with
`@nestjs/swagger`, including the JWT bearer authentication scheme.

- All DTOs SHALL carry `ApiProperty` annotations so generated examples
  are accurate.
- All endpoints SHALL carry `ApiOperation`, success response, and
  error response decorators.
- The Swagger UI SHALL persist the authorization token between
  requests (`persistAuthorization: true`).

#### Scenario: Swagger UI available
- **WHEN** a client requests `GET /docs`
- **THEN** the system returns the Swagger UI HTML page that lists
  every endpoint with its request/response schemas and the `Bearer
  JWT` security scheme

### Requirement: Input Validation
The system SHALL validate every incoming request body via a global
`ValidationPipe` configured with `whitelist`, `forbidNonWhitelisted`,
and `transform` enabled.

- Unknown properties SHALL be stripped from the payload.
- Properties not in the DTO SHALL cause a 400 response
  (`forbidNonWhitelisted: true`).
- Primitives SHALL be coerced to their declared types (`transform:
  true`).

#### Scenario: Unknown property rejected
- **WHEN** a client sends a body with a property that is not declared
  on the DTO (e.g. an extra `role: "admin"` on `LoginDto`)
- **THEN** the global pipe returns HTTP 400 with a message naming
  the unknown property

### Requirement: Operational Containers
The system SHALL ship a multi-stage `Dockerfile` and a
`docker-compose.yml` that bring up the API alongside MongoDB and
Redis.

- Stages: `development` (all deps + hot-reload via volume) ·
  `builder` (compiles TS) · `production` (runtime deps only).
- Compose services: `api` (port 3000) · `mongodb` (port 27017) ·
  `redis` (port 6379) on a private bridge network `app-network`.
- Both data services SHALL define healthchecks; the API SHALL
  `depends_on` them with `condition: service_healthy`.
- Source code SHALL be mounted as a volume in development to enable
  hot-reload; `node_modules` SHALL be a named volume to preserve the
  container's devDependencies.

#### Scenario: Compose stack health
- **WHEN** `docker-compose up` is run with the project's
  `docker-compose.yml`
- **THEN** the `mongodb` and `redis` services report healthy and
  the `api` service starts only after both are healthy

## Patterns & Conventions

| Pattern                  | Where                                                                            |
|--------------------------|----------------------------------------------------------------------------------|
| Ports & Adapters         | `IUserRepository` · `ICacheService` in `domain/`; impls in `infrastructure/`     |
| DI by token              | `USER_REPOSITORY` · `CACHE_SERVICE` · `REDIS_CLIENT` — string tokens            |
| Repository               | `MongoUserRepository` isolates Mongoose, converts `UserDocument` → `User`        |
| Cache-aside              | `UserService.getProfile` — check cache, fallback to DB, repopulate               |
| Global exception filter  | `AllExceptionsFilter` maps `domain-errors` → HTTP 409 / 401 / 404                |
| Global validation pipe   | `ValidationPipe` in `main.ts` (whitelist + forbidNonWhitelisted + transform)     |
| Schema validation        | Joi for env — fail fast at boot                                                  |
| Fail-soft cache          | `RedisCacheService` and `UserService` wrap Redis in try/catch + `Logger.error`   |
| Multi-stage container    | `Dockerfile` (development · builder · production)                                |
| Test infra               | Jest + `mongodb-memory-server` · specs colocated as `*.spec.ts`                  |

## Dependencies (summary)

- **Runtime:** `@nestjs/{common,core,config,jwt,mongoose,passport,platform-express,swagger}`,
  `mongoose`, `ioredis`, `bcrypt`, `passport-jwt`, `class-validator`,
  `class-transformer`, `joi`
- **Dev:** `jest`, `ts-jest`, `mongodb-memory-server`, `supertest`,
  `fast-check`, `eslint`, `prettier`
