import { User } from '../entities/user.entity';
import { Role } from '../types/role';

export type CreateUserInput = {
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  cpf?: string | null;
  phone?: string | null;
  address?: User['address'];
  employeeCode?: string | null;
};

export type UpdateUserInput = Partial<{
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  cpf: string | null;
  phone: string | null;
  address: User['address'];
  employeeCode: string | null;
  active: boolean;
  inactivatedAt: Date | null;
}>;

export type ListUsersFilter = {
  page: number;
  pageSize: number;
  role?: Role;
  active?: boolean;
  q?: string;
  cpf?: string;
  employeeCode?: string;
};

export type ListUsersResult = {
  items: User[];
  total: number;
};

export interface IUserRepository {
  create(data: CreateUserInput): Promise<User>;
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  findByCpf(cpf: string): Promise<User | null>;
  findByEmployeeCode(employeeCode: string): Promise<User | null>;
  findMany(filter: ListUsersFilter): Promise<ListUsersResult>;
  update(id: string, data: UpdateUserInput): Promise<User | null>;
  countActiveByRole(role: Role): Promise<number>;
}

export const USER_REPOSITORY = 'IUserRepository';
