# Design: add-user-crud-with-roles

## Context

The `apitoagent` codebase currently models a single, role-less
`User` (id, name, email, passwordHash, createdAt) with self-service
registration through `POST /auth/register`, login via
`POST /auth/login`, and one read-only `GET /profile`. There is no
administrative path: no list, no update, no inactivation, no
employee/customer distinction.

The business now needs a real user lifecycle: an **employee**
(operator) manages **customers** and other **employees** through a
back-office surface. The current data model is insufficient, and
the JWT cannot carry enough context for a guard to enforce
"employees-only" endpoints.

This change introduces the `user-management` capability (CRUD with
roles) and tightens `user-authentication` so that:

- every user has exactly one role (`customer` or `employee`);
- the JWT carries `role` and `active`;
- inactivated accounts are rejected at every protected endpoint;
- a new `UsersController` exposes the administrative endpoints
  under a `RolesGuard`.

The change is constrained to the existing clean-architecture layout
(`domain/`, `application/`, `infrastructure/`, `presentation/`)
and to the existing technology stack (MongoDB + Mongoose, Redis +
ioredis, JWT HS256, NestJS 11). No new infrastructure dependencies
are introduced.

## Goals / Non-Goals

**Goals:**

- Provide complete CRUD for users with two roles and a soft-delete
  (`active` flag, `inactivatedAt` timestamp).
- Persist a complete registration profile: CPF, phone, full
  postal address, employee code (employees only).
- Expose paginated, filterable listing (`role`, `active`, free
  text, exact `cpf` / `employeeCode`).
- Restrict every `GET/POST/PATCH/DELETE /users` endpoint to
  authenticated employees.
- Make inactivated accounts unable to log in or reach any
  protected endpoint, even with a still-valid token.
- Preserve the existing soft-delete semantics of the profile
  cache (best-effort writes, no propagation of cache failures).

**Non-Goals:**

- Multi-tenant separation (no `tenantId`, no per-tenant keys).
- Multi-role users (a user has exactly one role).
- OAuth, SSO, password reset, e-mail verification, MFA.
- Hard delete / GDPR erasure flow.
- Audit log of administrative actions.
- Rate limiting on the new endpoints (kept as a separate future
  change).
- Migrating existing users — see the Migration Plan; the project
  has no production data yet, but a one-shot script is provided
  for safety.

## Decisions

### D1. Single literal `role` enum

`role` is a TypeScript string-literal union
(`'customer' | 'employee'`), enforced at the application
boundary by a `class-validator` `@IsIn(['customer', 'employee'])`
on the DTO and a runtime guard in the domain. Storage is a plain
`String` in Mongoose with an index.

**Alternatives considered:**

- A separate `roles: string[]` array on the user — rejected
  because every business rule ("only employees can…") is binary
  and a single role matches the product model.
- A boolean `isEmployee` flag — rejected because it does not
  generalise to a third role later and makes the response less
  self-describing.
- A reference to a `roles` collection with a join — rejected as
  overkill for two static values.

### D2. Soft delete via `active: boolean` + `inactivatedAt: Date | null`

`active: true` is the default; `DELETE /users/:id` sets
`active: false` and `inactivatedAt: new Date()`. A subsequent
`PATCH /users/:id { active: true }` clears `inactivatedAt`.
Documents are never physically removed, so foreign references
remain intact and history is preserved.

**Alternatives considered:**

- A single `status: 'active' | 'inactive' | 'suspended'` enum —
  rejected for the moment because there is no `suspended`
  requirement yet; can be added later without breaking the API.
- Hard delete with audit row — rejected because soft delete is
  the simpler and reversible default for an MVP.

### D3. CPF as digits-only string, with conditional uniqueness

`cpf` is stored as the digits-only string (no mask, no
punctuation). The Mongoose schema marks it `unique: true,
sparse: true` so that employees without CPF do not collide on
the `null` value. The application also normalises the input
(removes non-digits) and validates length (11 chars) and
check-digit (a small `class-validator` custom decorator) before
persistence.

**Rationale:** storage is a `string`, not a `number`, to avoid
losing leading zeros. `sparse: true` is the right Mongoose idiom
for "unique when present" without needing a partial index in
older Mongo versions.

### D4. Address as an embedded subdocument

`address` is a nested object with the seven fields listed in the
spec. The DTO carries a `Type(() => AddressDto)` and the Mongoose
schema embeds it. No separate `addresses` collection — a user
has exactly one home address for the MVP.

**Alternatives considered:**

- A `Address` collection with `userId` reference — rejected as
  over-engineered for one address per user.
- A flattened string — rejected because we need to filter and
  display individual components.

### D5. JWT payload extended with `role` and `active`

The existing `JwtStrategy.validate` already returns
`{ userId, email }`. The new version returns
`{ userId, email, role, active }` and the login flow signs the
same payload. The `expiresIn` claim is unchanged.

**Backward compatibility:** any JWT issued before this change
will lack `role` and `active`. Because we are pre-production,
no migration is needed. The change is a hard cut-over at
deployment: a new login is required by every user.

**Alternatives considered:**

- Re-issuing tokens automatically on first request — rejected as
  unnecessary complexity for a clean cut-over.
- Carrying the role in a separate claim and looking it up on
  every request — rejected as duplicate work; the role is small
  enough to live in the token.

### D6. `RolesGuard` + `@Roles(...roles)` decorator

A new presentation-level guard reads the
`@Roles('employee')` metadata on the handler and compares it to
`req.user.role`. Mismatch → HTTP 403 `{ "message": "forbidden" }`.
The guard is registered globally via `APP_GUARD` so every route
opt-in by adding the decorator.

**Alternatives considered:**

- Embedding role checks in a custom `JwtAuthGuard` subclass —
  rejected because the role guard is a separate concern
  (authentication vs. authorisation).
- Casbin / CASL — rejected as a heavy dependency for two
  declarative rules.

### D7. `UserManagementService` as a new use case, not an extension of `UserService`

`UserService` stays focused on self-service (`getProfile`,
`updateProfile` for the authenticated user) and a new
`UserManagementService` owns the administrative flows
(`createUser`, `listUsers`, `getUserById`, `updateUser`,
`inactivateUser`, `reactivateUser`). Both depend on the same
`IUserRepository` and `ICacheService` ports; both are exported
from `UserModule`.

**Rationale:** keeps the two security contexts (self vs.
admin) cleanly separated. The methods that need the
"last-employee" guard are local to the management service and
do not leak into the self-service path.

### D8. Last-active-employee guard at the use-case layer

Before applying any operation that would leave the system with
zero active employees (inactivation, role change away from
`employee`, deletion), `UserManagementService` queries the
repository for the count of active employees with that role.
The check is a single round-trip: `count({ role: 'employee',
active: true })`. The repository method is added to
`IUserRepository` and implemented in `MongoUserRepository`.

**Alternatives considered:**

- A unique partial index on `role: 'employee'` (only one
  allowed) — rejected because the business allows more than
  one employee.
- A database transaction with row-level locks — unnecessary
  for the count-based invariant at this scale; revisited if
  concurrency ever becomes a problem.

### D9. Listing query: a single repository method with a typed filter

`IUserRepository.findMany(filter)` accepts a
`ListUsersFilter` interface (`page`, `pageSize`, `role?`,
`active?`, `q?`, `cpf?`, `employeeCode?`) and returns
`{ items: User[]; total: number }`. The free-text search uses
a Mongo `$or` regex on the indexed `name`/`email`/`cpf`/
`employeeCode` fields.

**Rationale:** keeps the query layer in one place; avoids
leaking Mongo types to the use case.

### D10. Cache key strategy updated to include the role

The current profile cache key is `profile:<userId>`. The new
key is `profile:<userId>:<role>`. The change is justified by
the fact that an employee's `UserResponseDto` may eventually
expose additional fields (employeeCode, etc.) and we want
semantic separation. On role change, the
`UserService.updateProfile` invalidates both the current and
the new role's keys, and the management path invalidates both
on update and on inactivation.

**Backward compatibility:** the change is safe because the
old keys are simply never written again; they expire by TTL
within 5 minutes. No read-side migration is needed.

### D11. Joi validation for CPF

A small `IsValidCpf` custom validator (registered in
`presentation/validators/`) implements the standard CPF
check-digit algorithm. It runs after the `@IsString` and
`@Length(11, 11)` decorators. Employees may have an
all-zeros CPF (rare but valid in test data) so the validator
rejects only the obviously invalid sequences
(`000.000.000-00`, `111.111.111-11`, …).

### D12. DTOs for the new surface

New DTOs in `presentation/dtos/`:

- `CreateUserDto` — admin creation, full payload (name, email,
  password, role, cpf?, phone, address, employeeCode?).
- `UpdateUserDto` — partial of the above + `active?`.
- `ListUsersQueryDto` — `class-validator`-validated query
  string (`page`, `pageSize`, `role`, `active`, `q`, `cpf`,
  `employeeCode`).
- `UserResponseDto` — extends the existing DTO with `role`,
  `active`, `cpf`, `phone`, `address`, `employeeCode`,
  `inactivatedAt`.
- `AddressDto` — embedded.
- `RoleEnum` — exported literal union for reuse.

## Risks / Trade-offs

- **[JWT cut-over invalidates live sessions]** → Re-login is
  required at deploy time. Acceptable because there is no
  production traffic yet; document the cut-over in the release
  notes.
- **[Free-text search uses unanchored regex, no text index]**
  → Acceptable for the expected user volume (< 100k). Add a
  MongoDB text index as a follow-up if growth demands it.
- **[CPF check-digit validator runs in Node, not in Mongo]**
  → Malformed CPFs are rejected before hitting the database,
  but the database `unique` index is the last line of defence
  for race conditions. Keep both.
- **[Last-employee guard is not transactional]** → Two
  concurrent inactivations could theoretically leave zero
  employees. Mitigation: re-check inside the update; if the
  invariant is broken between the count and the write, return
  409 and let the user retry. Add a transactional follow-up
  if this becomes a real concern.
- **[Inactivation does not free the e-mail/CPF]** → A new
  customer can register with the same e-mail/CPF only if the
  old account is hard-deleted. This is by design for the MVP
  (audit trail). A future change can add a "release e-mail on
  hard delete" flow.
- **[Listing does not project fields]** → Returns full
  `UserResponseDto` (no passwordHash) on every row. Fine at
  expected size; revisit if pages grow large.
- **[RolesGuard runs after JwtAuthGuard]** → If the user is
  unauthenticated, the JWT guard returns 401 first; if
  authenticated but lacking the role, the RolesGuard returns
  403. Both are tested in the spec.

## Migration Plan

The project has no production data, so the migration is
**schema-only** at deploy time.

1. **Deploy new code** with the expanded Mongoose schema. The
   new fields default to `null` (for `cpf`, `phone`, `address`,
   `employeeCode`, `inactivatedAt`) or `true` (for `active`).
   Existing users get `role: "customer"` and `active: true`
   via the bootstrap script below.
2. **Run `npm run migration:default-role`** — a one-shot
   script (in `scripts/migrations/default-role.ts`) that
   `updateMany({ role: { $exists: false } }, { $set: { role:
   "customer", active: true } })` on the `users` collection.
   Idempotent; safe to re-run.
3. **Re-login required** — communicate in the release notes
   that any token issued before the deploy is now invalid
   (lacks `role` / `active` claims, and the validation
   strategy now requires them).
4. **Cache flush** — the new key shape (`profile:<id>:<role>`)
   means the old keys are useless; they expire in 5 minutes.
   Optionally `FLUSHDB` on the dev Redis to verify the
   behaviour, but it is not required.

**Rollback:** revert the deploy, re-run the previous
`Migration: v0.0.1` script (which clears `role` / `active` /
`cpf` / `address` etc.), restore the previous JWT signing
path. No data loss because nothing was physically removed.

## Open Questions

- **Customer-only e-mail reuse.** Should a customer be able to
  re-register with the same e-mail after their previous
  account is hard-deleted? Out of scope for this change; needs
  a follow-up decision.
- **Self-service role escalation.** Should a customer be able
  to upgrade themselves to `employee`? Currently no; the
  change assumes role changes happen via `PATCH /users/:id`
  by an employee. Confirm before implementing.
- **Profile fields for employees.** Should `cpf` be required
  for employees too (HR/tax reasons)? Currently optional. Can
  be flipped by changing the DTO `@IsOptional()` to
  `@IsNotEmpty()` if needed.
- **Pagination cursor.** Offset pagination is used. If the
  user table grows past ~100k rows, switch to cursor-based
  pagination. Not a concern today.
- **Address versioning.** The current model stores one
  address. If a business rule ever needs a history of
  addresses, the subdocument becomes an array of
  `{ ...address, validFrom, validTo }`. Defer.
