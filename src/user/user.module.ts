import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { UserManagementService } from '../application/user/user-management.service';
import { UserService } from '../application/user/user.service';
import { USER_REPOSITORY } from '../domain/index';
import { AppCacheModule } from '../infrastructure/cache/cache.module';
import { MongoUserRepository } from '../infrastructure/database/repositories/mongo-user.repository';
import { UserSchema } from '../infrastructure/database/schemas/user.schema';
import { ProfileController } from '../presentation/controllers/profile.controller';
import { UsersController } from '../presentation/controllers/users.controller';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: 'User', schema: UserSchema }]),
    AppCacheModule,
  ],
  controllers: [ProfileController, UsersController],
  providers: [
    {
      provide: USER_REPOSITORY,
      useClass: MongoUserRepository,
    },
    UserService,
    UserManagementService,
  ],
  exports: [UserService, UserManagementService, USER_REPOSITORY],
})
export class UserModule {}
