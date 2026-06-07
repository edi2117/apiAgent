import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

import { Address } from '../../../domain/entities/address.entity';
import type { Role } from '../../../domain/types/role';

export type UserDocument = HydratedDocument<UserSchemaClass>;

@Schema({
  timestamps: { createdAt: true, updatedAt: false },
})
export class UserSchemaClass {
  @Prop({ type: String, required: true, trim: true, maxlength: 100 })
  name: string;

  @Prop({
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  })
  email: string;

  @Prop({ type: String, required: true })
  passwordHash: string;

  @Prop({
    type: String,
    enum: ['customer', 'employee'],
    required: true,
    default: 'customer',
  })
  role: Role;

  @Prop({ type: Boolean, required: true, default: true })
  active: boolean;

  @Prop({
    type: String,
    required: false,
    default: null,
    sparse: true,
    unique: true,
    index: true,
  })
  cpf: string | null;

  @Prop({ type: String, required: false, default: null })
  phone: string | null;

  @Prop({
    type: {
      street: { type: String, required: true, maxlength: 120 },
      number: { type: String, required: true, maxlength: 10 },
      complement: {
        type: String,
        required: false,
        default: null,
        maxlength: 60,
      },
      neighborhood: { type: String, required: true, maxlength: 80 },
      city: { type: String, required: true, maxlength: 80 },
      state: { type: String, required: true, maxlength: 2 },
      zipCode: { type: String, required: true, maxlength: 8 },
    },
    required: false,
    default: null,
    _id: false,
  })
  address: Address | null;

  @Prop({
    type: String,
    required: false,
    default: null,
    sparse: true,
    unique: true,
    index: true,
  })
  employeeCode: string | null;

  @Prop({ type: Date, required: false, default: null })
  inactivatedAt: Date | null;
}

export const UserSchema = SchemaFactory.createForClass(UserSchemaClass);

UserSchema.index({ role: 1 });
UserSchema.index({ active: 1 });
UserSchema.index({
  name: 'text',
  email: 'text',
  cpf: 'text',
  employeeCode: 'text',
});
