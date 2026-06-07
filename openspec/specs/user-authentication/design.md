# Design: User Authentication

> Architectural baseline captured during exploration. Documents the
> decisions already present in the codebase. Future changes should
> diff against this file.

## Context

`apitoagent` is a NestJS 11 + TypeScript service that exposes a
JWT-authenticated REST API. The codebase was scaffolded with the
standard NestJS template and then reorganized into a clean
architecture / hexagonal layout. External dependencies are
MongoDB 7 (persistence), Redis 7 (cache), and JWT (stateless
authentication). The service is containerised via a multi-stage
`Dockerfile` and orchestrated with `docker-compose` for local
development.

The current state, captured at the time of writing:

- Three layers plus an infrastructure adapter layer, with the
  domain layer depending on no third-party libraries.
- Two use-case services (`AuthService`, `UserService`) consumed by
  two controllers (`AuthController`, `ProfileController`).
- One persistence port (`IUserRepository`) implemented by
  `MongoUserRepository` and one cache port (`ICacheService`)
  implemented by `RedisCacheService`.
- One Passport JWT strategy that decodes `userId` and `email` from
  the token and attaches them to `req.user`.
- A global `AllExceptionsFilter` that maps the three domain errors
  to HTTP 409 / 401 / 404 and falls back to 500 for everything else.
- A global `ValidationPipe` with `whitelist`, `forbidNonWhitelisted`,
  and `transform` enabled.
- Joi-validated environment at boot — the process refuses to start
  if any required variable is missing or malformed.
- Swagger UI served at `/docs` with a `Bearer JWT` security scheme.

## Goals / Non-Goals

**Goals:**
- Document the architectural decisions already in place so they can
  be referenced in future changes.
- Establish a behavioural baseline (spec) for the authentication
  capability that the implementation can be validated against.
- Make the dependency direction explicit: presentation and
  application depend on domain, never the other way around.

**Non-Goals:**
- Propose new behaviour or refactor existing code.
- Add additional authentication mechanisms (OAuth, API keys, mTLS).
- Replace MongoDB or Redis with alternative stores.
- Introduce message brokers, queues, or background workers.
- Add a frontend or BFF layer.

## Decisions

### D1. Clean Architecture / Hexagonal layout

The codebase is split into `domain/`, `application/`,
`infrastructure/`, and `presentation/`, plus `config/`. The dependency
rule is enforced by hand (no automated check): only `domain/` is
allowed to be free of NestJS, Mongoose, Redis, and Express imports.

**Rationale:** keep the core business rules independent of the
delivery mechanism, making future swaps of the persistence or cache
adapter possible without touching use cases.

### D2. Port-based DI with string tokens

Ports `IUserRepository` and `ICacheService` are bound to
implementations through string tokens
(`USER_REPOSITORY`, `CACHE_SERVICE`) declared next to the
interfaces in `domain/`. The Redis client itself is bound through
`REDIS_CLIENT` and consumed by the cache service only.

**Rationale:** keeps the domain layer free of concrete imports
while still allowing the DI container to wire adapters. Tokens live
next to the interface so consumers can import both from
`@domain/index`.

### D3. MongoDB as the system of record, Redis as cache

- MongoDB stores the user collection (`UserSchemaClass` with
  `timestamps: { createdAt, updatedAt: false }`).
- The e-mail field is `unique`, `lowercase`, and `trim`med at the
  schema level. Repository code also normalises input
  (`email.toLowerCase()` on `findByEmail`) for defence in depth.
- Duplicate-key errors (Mongo error code `11000`) are translated by
  the repository into `EmailAlreadyInUseError`, never leaked to
  the application layer as raw Mongo errors.
- Redis is used **only** for caching profile responses under
  `profile:<userId>`, with a 300-second TTL on writes and explicit
  deletion on profile updates.

**Rationale:** read-heavy profile lookups benefit from cache-aside
without changing write semantics. Mongo's `unique` index guarantees
the registration invariant at the storage layer.

### D4. JWT (HS256) with stateless verification

- Tokens are signed with `JWT_SECRET` and expire after
  `JWT_EXPIRES_IN` seconds.
- The payload carries `userId` and `email`. `userId` is used as the
  cache key suffix and as the primary lookup for `findById`.
- `JwtStrategy` extends `passport-jwt`, extracting the token from
  the `Authorization: Bearer` header and rejecting expired tokens
  (`ignoreExpiration: false`).
- There is no refresh-token flow and no server-side token
  revocation list.

**Rationale:** HS256 + a long secret is the simplest viable option
for a single-service deployment. Adding refresh tokens is a future
capability and not part of this baseline.

### D5. Cache-aside with fail-soft semantics

- `UserService.getProfile` first attempts a Redis `GET` on
  `profile:<userId>`. On hit, it returns the cached DTO without
  touching Mongo.
- On miss (or on a swallowed Redis error), it loads from Mongo,
  converts the entity to a DTO, and attempts to `SET` the cache
  with a 300-second TTL. A failure on the `SET` is logged but
  swallowed so the response still returns.
- `updateProfile` deletes the cache key before applying the update;
  the deletion is also wrapped in a try/catch and never blocks the
  write path.
- `RedisCacheService` itself wraps every Redis call in try/catch and
  logs errors, returning `null` from `get` and `void` from `set` /
  `del` on failure.

**Rationale:** Redis is treated as a performance optimisation, not
a source of truth. The system must remain available with the cache
offline.

### D6. bcrypt for password hashing

- Hashing uses `bcrypt.hash(password, 10)` — cost factor 10, no
  custom salt (bcrypt embeds its own).
- Comparison uses `bcrypt.compare` for constant-time matching.
- Plaintext passwords live only in the DTO layer for the duration of
  the request; the application service converts them to hashes
  before any persistence call.

**Rationale:** bcrypt is the de-facto standard for password storage
in Node.js ecosystems. Cost 10 is a balance between latency and
resistance to brute-force for the expected workload.

### D7. Global filter and global pipe

- `AllExceptionsFilter` is registered in `main.ts` via
  `app.useGlobalFilters(...)`. It checks for `HttpException` first
  and falls back to the three known domain errors before logging
  and returning 500.
- `ValidationPipe` is registered in `main.ts` with `whitelist: true`,
  `forbidNonWhitelisted: true`, and `transform: true`.
- `ValidationPipe` is **not** applied at the DTO level; it is a
  cross-cutting concern.

**Rationale:** controllers stay thin (no try/catch, no manual
validation). Domain errors are the contract between layers and the
filter is the single point of translation to HTTP.

### D8. Joi-validated environment

- `envValidationSchema` declares `PORT`, `MONGODB_URI`,
  `REDIS_HOST`, `REDIS_PORT`, `JWT_SECRET` (≥ 16 chars), and
  `JWT_EXPIRES_IN` (1–86400 seconds).
- `ConfigModule.forRoot` is configured with `validationSchema`,
  `abortEarly: false`, and `allowUnknown: true`.
- Mongoose and Redis connections are built with
  `forRootAsync` / `useFactory` so they read from the validated
  `ConfigService`.

**Rationale:** fail fast on misconfiguration. `allowUnknown` is
lenient enough to support additional variables added later without
breaking the boot.

### D9. Multi-stage container layout

- `Dockerfile` has three stages: `development` (full deps + volume
  for hot-reload), `builder` (compiles TS to `dist/`), and
  `production` (runtime deps only, copies `dist/` from builder).
- `docker-compose.yml` runs `api` against local `mongodb` and
  `redis` services on a private bridge network. Data services have
  healthchecks; the API waits on `service_healthy` before starting.
- `host.docker.internal:host-gateway` lets the container reach
  services on the Linux host (notably the local Redis the
  `.env.example` points at).
- `node_modules` is a named volume so the container's dev
  dependencies are not clobbered by the host bind mount.

**Rationale:** reproducible local stack, isolated production
runtime, and live hot-reload during development — all from a single
manifest pair.

### D10. Swagger-first API surface

- The `DocumentBuilder` declares a `Bearer JWT` security scheme
  named `JWT` and the controllers declare matching
  `@ApiBearerAuth('JWT')` decorators.
- DTOs and controllers carry `ApiProperty` / `ApiOperation` /
  `ApiCreatedResponse` / `ApiOkResponse` / `ApiConflictResponse` /
  `ApiUnauthorizedResponse` / `ApiNotFoundResponse` /
  `ApiBadRequestResponse` decorators.
- The UI is mounted at `/docs` with `persistAuthorization: true` so
  the bearer token survives page reloads.

**Rationale:** the OpenAPI document is the public contract. All
endpoints are documented before they are usable, and the Swagger
UI doubles as an integration test surface.

## Risks / Trade-offs

- **No refresh token / revocation.** Logged-out tokens remain valid
  until expiry. Acceptable for the current scope; a follow-up
  capability should add refresh tokens or a server-side blocklist
  if revocation becomes a requirement.
- **Cache stampede on profile reads.** When the 300-second TTL
  expires under load, many concurrent requests can race to
  repopulate the same key. Mitigation would be a single-flight
  pattern (e.g. a short Redis lock) — not yet implemented.
- **`updateProfile` does not currently persist.** The service
  fetches the existing user, merges the partial payload in memory,
  and returns the merged view; no `repository.update` exists yet.
  This is a known gap relative to the `updateProfile` requirement
  and is flagged for a follow-up change.
- **E-mail uniqueness is enforced at the database level only.**
  There is no application-level guard before `UserModel.create`;
  the repository relies on the `unique` index and translates error
  11000. Concurrent registrations for the same e-mail could race
  and produce one 201 and one 409 — acceptable today but worth
  revisiting if traffic warrants optimistic locking.
- **`AuthService.login` reads `JWT_EXPIRES_IN` from
  `process.env` directly** instead of injecting it from
  `ConfigService`. This is inconsistent with the rest of the
  module and should be unified with the rest of the configuration
  access.
- **`AllExceptionsFilter` returns the raw `exception.getResponse()`
  shape for `HttpException`s** and a custom `{ message }` shape
  for domain errors. The dual response shape can be surprising for
  API clients and is a candidate for normalisation in a future
  change.
- **No rate limiting** on `/auth/login`. A brute-force protection
  layer (per-IP / per-account throttling) is missing and should be
  considered before exposing the service publicly.
- **Cache is shared across instances** but keys are not namespaced.
  If the same Redis is reused by another service, keys can collide.
  Adding a service prefix (e.g. `apitoagent:profile:<userId>`) is
  a small, low-risk follow-up.
