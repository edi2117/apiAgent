import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { User } from '../../../domain/entities/user.entity';
import {
  IUserRepository,
  CreateUserInput,
  UpdateUserInput,
  ListUsersFilter,
  ListUsersResult,
} from '../../../domain/repositories/user-repository.interface';
import {
  CpfAlreadyInUseError,
  EmailAlreadyInUseError,
  EmployeeCodeAlreadyInUseError,
} from '../../../domain/errors/domain-errors';
import { Address } from '../../../domain/entities/address.entity';
import { Role } from '../../../domain/types/role';
import { UserDocument } from '../schemas/user.schema';

type AddressSubdoc = {
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string;
  city: string;
  state: string;
  zipCode: string;
};

type UserDocWithAddress = Omit<UserDocument, 'address'> & {
  address: AddressSubdoc | null;
  role: Role;
  active: boolean;
  cpf: string | null;
  phone: string | null;
  employeeCode: string | null;
  inactivatedAt: Date | null;
};

@Injectable()
export class MongoUserRepository implements IUserRepository {
  constructor(
    @InjectModel('User')
    private readonly userModel: Model<UserDocument>,
  ) {}

  async create(data: CreateUserInput): Promise<User> {
    try {
      const created = await this.userModel.create({
        name: data.name,
        email: data.email,
        passwordHash: data.passwordHash,
        role: data.role,
        cpf: data.cpf ?? null,
        phone: data.phone ?? null,
        address: data.address ?? null,
        employeeCode: data.employeeCode ?? null,
        active: true,
        inactivatedAt: null,
      });
      return this.toEntity(created);
    } catch (error: unknown) {
      throw this.translateMongoError(error);
    }
  }

  async findByEmail(email: string): Promise<User | null> {
    const doc = await this.userModel
      .findOne({ email: email.toLowerCase() })
      .exec();
    if (!doc) return null;
    return this.toEntity(doc);
  }

  async findById(id: string): Promise<User | null> {
    const doc = await this.userModel.findById(id).exec();
    if (!doc) return null;
    return this.toEntity(doc);
  }

  async findByCpf(cpf: string): Promise<User | null> {
    const doc = await this.userModel.findOne({ cpf }).exec();
    if (!doc) return null;
    return this.toEntity(doc);
  }

  async findByEmployeeCode(employeeCode: string): Promise<User | null> {
    const doc = await this.userModel.findOne({ employeeCode }).exec();
    if (!doc) return null;
    return this.toEntity(doc);
  }

  async findMany(filter: ListUsersFilter): Promise<ListUsersResult> {
    const query: Record<string, unknown> = {};

    if (filter.role !== undefined) {
      query.role = filter.role;
    }
    if (filter.active !== undefined) {
      query.active = filter.active;
    }
    if (filter.cpf !== undefined) {
      query.cpf = filter.cpf;
    }
    if (filter.employeeCode !== undefined) {
      query.employeeCode = filter.employeeCode;
    }
    if (filter.q !== undefined && filter.q.trim().length > 0) {
      const rx = new RegExp(escapeRegex(filter.q.trim()), 'i');
      query.$or = [
        { name: rx },
        { email: rx },
        { cpf: rx },
        { employeeCode: rx },
      ];
    }

    const skip = (filter.page - 1) * filter.pageSize;

    const [docs, total] = await Promise.all([
      this.userModel
        .find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(filter.pageSize)
        .exec(),
      this.userModel.countDocuments(query).exec(),
    ]);

    return {
      items: docs.map((d) => this.toEntity(d as UserDocWithAddress)),
      total,
    };
  }

  async update(id: string, data: UpdateUserInput): Promise<User | null> {
    try {
      const doc = await this.userModel
        .findByIdAndUpdate(
          id,
          { $set: data },
          { new: true, runValidators: true },
        )
        .exec();
      if (!doc) return null;
      return this.toEntity(doc);
    } catch (error: unknown) {
      throw this.translateMongoError(error);
    }
  }

  async countActiveByRole(role: Role): Promise<number> {
    return this.userModel.countDocuments({ role, active: true }).exec();
  }

  private toEntity(doc: UserDocWithAddress): User {
    return {
      id: doc._id.toString(),
      name: doc.name,
      email: doc.email,
      passwordHash: doc.passwordHash,
      role: doc.role,
      active: doc.active,
      cpf: doc.cpf,
      phone: doc.phone,
      address: doc.address ? this.toAddressEntity(doc.address) : null,
      employeeCode: doc.employeeCode,
      inactivatedAt: doc.inactivatedAt,
      createdAt: (doc as UserDocument & { createdAt: Date }).createdAt,
    };
  }

  private toAddressEntity(sub: AddressSubdoc): Address {
    return {
      street: sub.street,
      number: sub.number,
      complement: sub.complement,
      neighborhood: sub.neighborhood,
      city: sub.city,
      state: sub.state,
      zipCode: sub.zipCode,
    };
  }

  private translateMongoError(error: unknown): unknown {
    if (this.isDuplicateKeyError(error)) {
      const indexName = this.extractIndexName(error);
      if (indexName === 'email_1') {
        return new EmailAlreadyInUseError();
      }
      if (indexName === 'cpf_1') {
        return new CpfAlreadyInUseError();
      }
      if (indexName === 'employeeCode_1') {
        return new EmployeeCodeAlreadyInUseError();
      }
      return new EmailAlreadyInUseError();
    }
    return error;
  }

  private isDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code: number }).code === 11000
    );
  }

  private extractIndexName(error: unknown): string | null {
    if (typeof error !== 'object' || error === null) return null;
    const keyPattern = (error as { keyPattern?: Record<string, unknown> })
      .keyPattern;
    if (keyPattern) {
      const firstKey: string | undefined = Object.keys(keyPattern)[0];
      return firstKey ?? null;
    }
    const keyValue = (error as { keyValue?: Record<string, unknown> }).keyValue;
    if (keyValue) {
      const firstKey: string | undefined = Object.keys(keyValue)[0];
      return firstKey ?? null;
    }
    return null;
  }
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
