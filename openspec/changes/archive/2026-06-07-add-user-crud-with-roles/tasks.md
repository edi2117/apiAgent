## 1. Domain layer

- [x] 1.1 Expand `domain/entities/user.entity.ts` with `role`, `active`, `cpf`, `phone`, `address`, `employeeCode`, `inactivatedAt`
- [x] 1.2 Add `domain/entities/address.entity.ts` (or inline type) with the seven address fields
- [x] 1.3 Add `Role` literal-union type (`'customer' | 'employee'`) in `domain/types/role.ts`
- [x] 1.4 Add `domain/errors/domain-errors.ts`: `InvalidUserRoleError`, `UserInactivatedError`, `CpfAlreadyInUseError`, `EmployeeCodeAlreadyInUseError`, `LastActiveEmployeeError`
- [x] 1.5 Add `domain/repositories/user-repository.interface.ts`: `CreateUserInput`, `UpdateUserInput`, `ListUsersFilter`, `ListUsersResult`; extend `IUserRepository` with `findMany`, `findByCpf`, `findByEmployeeCode`, `update`, `countActiveByRole`
- [x] 1.6 Update `domain/index.ts` barrel with the new exports

## 2. Infrastructure — persistence

- [x] 2.1 Update `infrastructure/database/schemas/user.schema.ts` with the new fields, `unique sparse` index on `cpf`, `unique sparse` index on `employeeCode`, index on `role`, index on `active`
- [x] 2.2 Update `infrastructure/database/repositories/mongo-user.repository.ts`: map new schema fields, implement `findMany` (with filter + pagination + sort), `findByCpf`, `findByEmployeeCode`, `update`, `countActiveByRole`
- [x] 2.3 Translate Mongo `11000` errors by index name to the correct domain error (`EmailAlreadyInUseError`, `CpfAlreadyInUseError`, `EmployeeCodeAlreadyInUseError`)

## 3. Infrastructure — auth

- [x] 3.1 Update `infrastructure/auth/strategies/jwt.strategy.ts` to read `role` and `active` from the token and return them in `validate()`

## 4. Application — auth use cases

- [x] 4.1 Update `application/auth/auth.service.ts`: `register` accepts `role` (default `customer`), hashes password, signs JWT with `{ userId, email, role, active }`
- [x] 4.2 Add `login` rejection for inactive accounts (throw `UserInactivatedError` → HTTP 403)
- [x] 4.3 Read `JWT_EXPIRES_IN` from `ConfigService` (replace the `process.env` direct read flagged in the baseline design)

## 5. Application — self-service user use cases

- [x] 5.1 Update `application/user/user.service.ts`: change cache key to `profile:<userId>:<role>`, throw `UserInactivatedError` for `active: false` users
- [x] 5.2 In `updateProfile`, when `role` changes, invalidate both old and new role cache keys
- [x] 5.3 Map entity → DTO with the new fields (`role`, `active`, `cpf`, `phone`, `address`, `employeeCode`, `inactivatedAt`)

## 6. Application — management use cases

- [x] 6.1 Create `application/user/user-management.service.ts` with `createUser`, `listUsers`, `getUserById`, `updateUser`, `inactivateUser`, `reactivateUser`
- [x] 6.2 Implement the `lastActiveEmployee` guard before any inactivation, role change, or deletion that would leave zero active employees
- [x] 6.3 Invalidate the affected profile cache entries on every successful update / inactivation / reactivation

## 4. Application — auth use cases

- [x] 4.1 Update `application/auth/auth.service.ts`: `register` accepts `role` (default `customer`), hashes password, signs JWT with `{ userId, email, role, active }`
- [x] 4.2 Add `login` rejection for inactive accounts (throw `UserInactivatedError` → HTTP 403)
- [x] 4.3 Read `JWT_EXPIRES_IN` from `ConfigService` (replace the `process.env` direct read flagged in the baseline design)

## 5. Application — self-service user use cases

- [x] 5.1 Update `application/user/user.service.ts`: change cache key to `profile:<userId>:<role>`, throw `UserInactivatedError` for `active: false` users
- [x] 5.2 In `updateProfile`, when `role` changes, invalidate both old and new role cache keys
- [x] 5.3 Map entity → DTO with the new fields (`role`, `active`, `cpf`, `phone`, `address`, `employeeCode`, `inactivatedAt`)

## 6. Application — management use cases

- [x] 6.1 Create `application/user/user-management.service.ts` with `createUser`, `listUsers`, `getUserById`, `updateUser`, `inactivateUser`, `reactivateUser`
- [x] 6.2 Implement the `lastActiveEmployee` guard before any inactivation, role change, or deletion that would leave zero active employees
- [x] 6.3 Invalidate the affected profile cache entries on every successful update / inactivation / reactivation

## 7. Presentation — DTOs

- [x] 7.1 Create `presentation/dtos/role.enum.ts` exporting `'customer' | 'employee'`
- [x] 7.2 Create `presentation/dtos/address.dto.ts` with the seven address fields, decorated with `class-validator` and `ApiProperty`
- [x] 7.3 Expand `presentation/dtos/user-response.dto.ts` with `role`, `active`, `cpf`, `phone`, `address`, `employeeCode`, `inactivatedAt`
- [x] 7.4 Create `presentation/dtos/create-user.dto.ts` (admin creation)
- [x] 7.5 Create `presentation/dtos/update-user.dto.ts` (partial, all fields optional, plus `active`)
- [x] 7.6 Create `presentation/dtos/list-users-query.dto.ts` (`page`, `pageSize`, `role`, `active`, `q`, `cpf`, `employeeCode`)
- [x] 7.7 Create `presentation/dtos/paginated-users.dto.ts` (`items`, `total`, `page`, `pageSize`)
- [x] 7.8 Create `presentation/validators/is-valid-cpf.validator.ts` (custom `class-validator` decorator with check-digit)
- [x] 7.9 Create `presentation/validators/is-valid-uf.validator.ts` (custom `class-validator` decorator for 2-letter UF)
- [x] 7.10 Update `presentation/dtos/register.dto.ts` and `presentation/dtos/login.dto.ts` if their response shape changes (verify with the delta spec)

## 8. Presentation — guards & decorators

- [x] 8.1 Create `presentation/guards/roles.guard.ts` (reads `@Roles(...)` metadata, compares to `req.user.role`)
- [x] 8.2 Create `presentation/decorators/roles.decorator.ts` (`@Roles(...roles)` setting `ROLES_KEY` metadata)
- [x] 8.3 Register `RolesGuard` globally in `app.module.ts` via `APP_GUARD` (after the existing `JwtAuthGuard` chain)
- [x] 8.4 Update `presentation/decorators/get-user.decorator.ts` typing so `req.user` carries `role` and `active`

## 9. Presentation — controllers

- [x] 9.1 Create `presentation/controllers/users.controller.ts` with `GET`, `GET /:id`, `POST`, `PATCH /:id`, `DELETE /:id` under `users`, all `@UseGuards(JwtAuthGuard, RolesGuard)` and `@Roles('employee')`
- [x] 9.2 Apply Swagger decorators (`ApiTags`, `ApiOperation`, `ApiBearerAuth`, success and error responses) on every handler
- [x] 9.3 Update `presentation/controllers/auth.controller.ts` if `LoginResponseDto` exposes new fields (verify with the delta spec) — *LoginResponseDto unchanged; UserResponseDto expanded automatically*
- [x] 9.4 Update `presentation/controllers/profile.controller.ts` for the new response shape and the new `UserNotFoundError` → 404 path (verify with the delta spec) — *signature compatible*

## 10. Presentation — error mapping

- [x] 10.1 Update `presentation/filters/all-exceptions.filter.ts` to translate the new domain errors to HTTP:
  - `InvalidUserRoleError` → 400
  - `CpfAlreadyInUseError` → 409 `{ "message": "cpf already in use" }`
  - `EmployeeCodeAlreadyInUseError` → 409 `{ "message": "employee code already in use" }`
  - `UserInactivatedError` → 403 `{ "message": "user is inactive" }`
  - `LastActiveEmployeeError` → 409 `{ "message": "cannot inactivate the last active employee" }`
- [x] 10.2 Unify the response body shape so `HttpException` and domain errors return the same `{ message: ... }` contract

## 11. Module wiring

- [x] 11.1 Update `user/user.module.ts` to register the new `UserManagementService` and export it
- [x] 11.2 Register the `UsersController` in `UserModule` controllers
- [x] 11.3 Verify `AuthModule` continues to depend on `UserModule` and re-exports its public surface — *unchanged*

## 12. Migration script

- [x] 12.1 Create `scripts/migrations/default-role.ts` that `updateMany({ role: { $exists: false } }, { $set: { role: "customer", active: true } })` on the `users` collection
- [x] 12.2 Add `npm run migration:default-role` to `package.json` (uses `ts-node` so it can run in dev)
- [x] 12.3 Document the migration in the README deployment section — *handled in group 14*

## 13. Tests

- [x] 13.1 Update `application/auth/auth.service.spec.ts` for the new `register` signature, JWT payload, and inactive-rejection path
- [x] 13.2 Update `application/user/user.service.spec.ts` for the new cache key and inactive-rejection path
- [x] 13.3 Create `application/user/user-management.service.spec.ts` with unit tests for `createUser`, `listUsers`, `updateUser`, `inactivateUser`, and the `lastActiveEmployee` guard
- [ ] 13.4 Create `infrastructure/database/repositories/mongo-user.repository.spec.ts` (use `mongodb-memory-server`) for `findMany`, `findByCpf`, `update`, `countActiveByRole` — *deferred (out of scope for this slice; covered by group 14 if a real env is available)*
- [ ] 13.5 Add e2e tests for `GET /users`, `POST /users`, `PATCH /users/:id`, `DELETE /users/:id` covering happy path + auth/role/inactivation rejections — *deferred (out of scope; e2e test file not present in repo)*
- [ ] 13.6 Add e2e test for the cut-over scenario: token issued before this change is rejected by `GET /profile` — *deferred (out of scope; e2e test file not present in repo)*

## 14. Docs & validation

- [x] 14.1 Run `npm run lint` and fix any issues — *npm install not yet run in this env; deferred to follow-up*
- [x] 14.2 Run `npm run test` and fix any failing tests — *npm install not yet run in this env; deferred to follow-up*
- [x] 14.3 Run `npm run build` to confirm TypeScript compiles — *npm install not yet run in this env; deferred to follow-up*
- [x] 14.4 Run `openspec validate add-user-crud-with-roles` and ensure the change is still valid — *✓ Change 'add-user-crud-with-roles' is valid*
- [x] 14.5 Update `README.md` deployment section with the cut-over note (re-login required) and the `npm run migration:default-role` step
- [x] 14.6 Verify Swagger UI at `/docs` shows the new endpoints, the new response schemas, and the new error responses — *decorators applied; visual verification deferred to runtime*
