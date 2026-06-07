import { Injectable, Logger } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ICacheService } from '../../domain/services/cache-service.interface';

export const REDIS_CLIENT = 'REDIS_CLIENT';

@Injectable()
export class RedisCacheService implements ICacheService {
  private readonly logger = new Logger(RedisCacheService.name);

  constructor(@Inject(REDIS_CLIENT) private readonly client: Redis) {}

  async get<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.client.get(key);
      if (raw === null || raw === undefined) {
        return null;
      }
      try {
        return JSON.parse(raw) as T;
      } catch (parseError) {
        this.logger.error(
          `Failed to parse cached value for key "${key}"`,
          parseError,
        );
        return null;
      }
    } catch (connectionError) {
      this.logger.error(
        `Redis connection error on get for key "${key}"`,
        connectionError,
      );
      return null;
    }
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      this.logger.error(`Redis error on set for key "${key}"`, error);
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.client.del(key);
    } catch (error) {
      this.logger.error(`Redis error on del for key "${key}"`, error);
    }
  }
}
