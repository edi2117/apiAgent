# Capability: User Management

> Administrative CRUD for user accounts. Introduced by the
> `add-user-crud-with-roles` change. Source of truth is this spec
> (synced from the change archive).

## Purpose

Provide employee (admin) operators with a full CRUD interface over
user accounts — create, list, retrieve, update, soft-delete (inactivate)
and reactivate — with role-based authorization, duplicate detection on
unique fields, and a last-active-employee safeguard that prevents
removing the last admin from the system.

## Requirements

### Requirement: User Role
The system SHALL classify every user account with exactly one role:
`customer` (cliente) or `employee` (funcionário).

- The role SHALL be present on every persisted user and SHALL be
  required at creation time.
- The role SHALL be one of the two literal values; any other value
  MUST be rejected at the application boundary.
- A user SHALL have exactly one role at any given time — there is no
  notion of multiple roles per user.

#### Scenario: Role assigned at creation
- **WHEN** an admin creates a user with `role: "customer"`
- **THEN** the system persists the user with `role: "customer"` and
  returns it on every subsequent read

#### Scenario: Invalid role rejected
- **WHEN** an admin attempts to create a user with `role: "admin"`
- **THEN** the system returns HTTP 400 with a message stating the
  role is not valid

### Requirement: Customer Registration Data
The system SHALL require every customer account to carry the
following registration data in addition to the existing
`name` / `email` / `passwordHash`:

- `cpf` — Brazilian individual taxpayer registry, 11 digits,
  stored as the digits-only string, unique across the collection.
- `phone` — contact phone number, free-format string (10–20 chars).
- `address` — postal address object with fields:
  - `street` (1–120 chars)
  - `number` (1–10 chars)
  - `complement` (optional, ≤ 60 chars)
  - `neighborhood` (1–80 chars)
  - `city` (1–80 chars)
  - `state` — Brazilian UF, exactly 2 uppercase letters
  - `zipCode` — 8 digits, stored as digits-only string

#### Scenario: Customer created with full data
- **WHEN** an admin posts `POST /users` with `role: "customer"` and
  a valid payload including `cpf`, `phone`, and `address`
- **THEN** the system persists all fields, returns 201 with a
  `UserResponseDto` carrying every field, and the new record is
  queryable by `cpf` via `GET /users?cpf=...`

#### Scenario: Customer without cpf rejected
- **WHEN** an admin posts `POST /users` with `role: "customer"`
  and no `cpf`
- **THEN** the system returns HTTP 400 with a message stating
  that `cpf` is required for customers

#### Scenario: Duplicate cpf rejected
- **WHEN** an admin posts `POST /users` with a `cpf` that already
  exists in the collection
- **THEN** the system returns HTTP 409 with body
  `{ "message": "cpf already in use" }`

### Requirement: Employee Registration Data
The system SHALL require every employee account to carry the
following registration data:

- `cpf` — same format as customers, optional for employees (some
  internal accounts may not have a CPF).
- `phone` — same format as customers.
- `address` — same structure as customers.
- `employeeCode` — short internal identifier (3–20 chars), unique
  across employees.

#### Scenario: Employee created with employee code
- **WHEN** an admin posts `POST /users` with `role: "employee"`
  and a valid payload including `employeeCode`
- **THEN** the system persists the employee, returns 201, and the
  new record is queryable by `employeeCode` via
  `GET /users?employeeCode=...`

#### Scenario: Duplicate employee code rejected
- **WHEN** an admin posts `POST /users` with an `employeeCode` that
  already exists
- **THEN** the system returns HTTP 409 with body
  `{ "message": "employee code already in use" }`

### Requirement: User Listing With Pagination and Filters
The system SHALL expose `GET /users` returning a paginated list of
users, supporting the following query parameters:

- `page` (≥ 1, default 1) and `pageSize` (1–100, default 20) for
  pagination.
- `role` — optional, filters by `customer` or `employee`.
- `active` — optional boolean; when omitted, returns both active
  and inactive.
- `q` — optional free-text search, matched (case-insensitive)
  against `name`, `email`, `cpf`, and `employeeCode`.
- `cpf` — optional, exact match.
- `employeeCode` — optional, exact match.

The response SHALL be `{ items: UserResponseDto[], total: number,
page: number, pageSize: number }` and items SHALL be sorted by
`createdAt` descending.

#### Scenario: Default pagination
- **WHEN** an admin calls `GET /users` with no query parameters
- **THEN** the system returns the first 20 users sorted by
  `createdAt` descending, with `total` reflecting the full
  collection size

#### Scenario: Filter by role
- **WHEN** an admin calls `GET /users?role=employee`
- **THEN** the system returns only users with `role: "employee"`

#### Scenario: Filter by active
- **WHEN** an admin calls `GET /users?active=false`
- **THEN** the system returns only inactive (inactivated) users

#### Scenario: Free-text search
- **WHEN** an admin calls `GET /users?q=joao`
- **THEN** the system returns users whose `name`, `email`, `cpf`,
  or `employeeCode` contains `joao` (case-insensitive)

### Requirement: User Retrieval By Id
The system SHALL expose `GET /users/:id` returning a single
`UserResponseDto` for the requested id, or HTTP 404 if no user
exists with that id.

#### Scenario: Existing user
- **WHEN** an admin calls `GET /users/:id` with an id of an
  existing user
- **THEN** the system returns HTTP 200 with the full
  `UserResponseDto`

#### Scenario: Unknown id
- **WHEN** an admin calls `GET /users/:id` with an id that does not
  exist
- **THEN** the system returns HTTP 404 with body
  `{ "message": "user not found" }`

### Requirement: User Update
The system SHALL expose `PATCH /users/:id` accepting a partial
payload with any of: `name`, `phone`, `address`, `email`, `cpf`,
`employeeCode`, `role`, `password`.

- All provided fields SHALL be validated as if at creation time.
- The system SHALL NOT allow changing the role of the only
  remaining `employee` (last-admin guard) to a non-employee
  role.
- On success the system SHALL return the updated
  `UserResponseDto`.
- On success the system SHALL invalidate the affected profile
  cache entries (`profile:<id>` and `profile:<id>:<role>`).

#### Scenario: Partial name update
- **WHEN** an admin calls `PATCH /users/:id` with `{ "name":
  "Novo Nome" }`
- **THEN** the system persists the new name, returns 200 with the
  updated `UserResponseDto`, and invalidates the cache

#### Scenario: Email collision
- **WHEN** an admin calls `PATCH /users/:id` with an `email` that
  is already used by another user
- **THEN** the system returns HTTP 409 with body
  `{ "message": "email already in use" }`

#### Scenario: Invalid payload rejected
- **WHEN** an admin calls `PATCH /users/:id` with a payload
  failing validation (e.g. malformed e-mail, invalid UF, short
  zip)
- **THEN** the system returns HTTP 400 listing the validation
  errors

### Requirement: User Soft Delete (Inactivation)
The system SHALL expose `DELETE /users/:id` as a soft delete that
flips `active` to `false` instead of removing the document. The
operation SHALL be reversible via `PATCH /users/:id { "active":
true }` (see the "User Update" requirement).

- The system SHALL set `active: false` and SHALL record the
  inactivation timestamp in `inactivatedAt`.
- The user record SHALL remain in the database and SHALL still
  appear in `GET /users/:id` and in `GET /users?active=false`.
- The system SHALL NOT allow inactivating the only remaining
  active `employee`.
- On success the system SHALL invalidate the affected profile
  cache entries.

#### Scenario: Successful inactivation
- **WHEN** an admin calls `DELETE /users/:id` on an active user
- **THEN** the system returns HTTP 204, persists `active: false`
  and `inactivatedAt: <now>`, and invalidates the cache

#### Scenario: Reactivation via update
- **WHEN** an admin calls `PATCH /users/:id { "active": true }`
  on a previously inactivated user
- **THEN** the system returns HTTP 200, persists `active: true`,
  clears `inactivatedAt`, and invalidates the cache

#### Scenario: Cannot inactivate the last active employee
- **WHEN** the system has exactly one active employee and an
  admin calls `DELETE /users/:id` on that employee
- **THEN** the system returns HTTP 409 with body
  `{ "message": "cannot inactivate the last active employee" }`
  and the user remains active

#### Scenario: Inactive user cannot log in
- **WHEN** a previously authenticated user becomes inactive and
  then calls any endpoint with their still-unexpired JWT
- **THEN** the system rejects the request with HTTP 401 (see the
  `user-authentication` delta spec)

### Requirement: Admin Authorization On User Endpoints
The system SHALL restrict every endpoint under `GET/POST/PATCH/
DELETE /users` to authenticated users with `role: "employee"`.
Requests from `customer` accounts or unauthenticated requests
SHALL be rejected.

- Authentication SHALL be enforced by the existing `JwtAuthGuard`.
- Role enforcement SHALL be enforced by a new `RolesGuard` plus
  a `@Roles("employee")` decorator on the controller.

#### Scenario: Employee can list
- **WHEN** an authenticated employee calls `GET /users`
- **THEN** the system returns HTTP 200 with the paginated list

#### Scenario: Customer rejected
- **WHEN** an authenticated customer calls `GET /users`
- **THEN** the system returns HTTP 403 with body
  `{ "message": "forbidden" }`

#### Scenario: Unauthenticated rejected
- **WHEN** an unauthenticated request hits `GET /users`
- **THEN** the system returns HTTP 401 via `JwtAuthGuard`
