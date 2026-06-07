// Entities
export type { User } from './entities/user.entity';
export type { Address } from './entities/address.entity';

// Types
export { ROLES, isRole } from './types/role';
export type { Role } from './types/role';

// Repositories
export type {
  IUserRepository,
  CreateUserInput,
  UpdateUserInput,
  ListUsersFilter,
  ListUsersResult,
} from './repositories/user-repository.interface';
export { USER_REPOSITORY } from './repositories/user-repository.interface';

// Services
export type { ICacheService } from './services/cache-service.interface';
export { CACHE_SERVICE } from './services/cache-service.interface';

// Errors
export {
  EmailAlreadyInUseError,
  InvalidCredentialsError,
  UserNotFoundError,
  InvalidUserRoleError,
  UserInactivatedError,
  CpfAlreadyInUseError,
  EmployeeCodeAlreadyInUseError,
  LastActiveEmployeeError,
} from './errors/domain-errors';
