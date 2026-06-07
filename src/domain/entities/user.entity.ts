import { Address } from './address.entity';
import { Role } from '../types/role';

export interface User {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  active: boolean;
  cpf: string | null;
  phone: string | null;
  address: Address | null;
  employeeCode: string | null;
  inactivatedAt: Date | null;
  createdAt: Date;
}
