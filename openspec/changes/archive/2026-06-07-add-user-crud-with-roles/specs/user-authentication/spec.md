## MODIFIED Requirements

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
