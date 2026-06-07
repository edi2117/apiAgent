import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

import { Role } from '../../../domain/types/role';

interface JwtPayload {
  userId: string;
  email: string;
  role: Role;
  active: boolean;
}

export interface AuthenticatedUser {
  userId: string;
  email: string;
  role: Role;
  active: boolean;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET') as string,
    });
  }

  validate(payload: JwtPayload): AuthenticatedUser {
    return {
      userId: payload.userId,
      email: payload.email,
      role: payload.role,
      active: payload.active,
    };
  }
}
