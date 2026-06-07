import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { CACHE_SERVICE, ICacheService } from '../src/domain';
import { REDIS_CLIENT } from '../src/infrastructure/cache/redis-cache.service';
import { AllExceptionsFilter } from '../src/presentation/filters/all-exceptions.filter';
import { UserSchemaClass } from '../src/infrastructure/database/schemas/user.schema';

// ---------------------------------------------------------------------------
// In-memory cache service – avoids any real Redis connection in tests
// ---------------------------------------------------------------------------
class InMemoryCacheService implements ICacheService {
  private store = new Map<string, string>();

  async get<T>(key: string): Promise<T | null> {
    const raw = this.store.get(key);
    if (raw === undefined) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async set<T>(key: string, value: T, _ttlSeconds: number): Promise<void> {
    this.store.set(key, JSON.stringify(value));
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

// ---------------------------------------------------------------------------
// Fake Redis client stub – satisfies the REDIS_CLIENT injection token so
// NestJS can construct RedisCacheService without a real Redis connection.
// Actual cache calls are intercepted by the InMemoryCacheService override.
// ---------------------------------------------------------------------------
const fakeRedisClient = {
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue('OK'),
  del: jest.fn().mockResolvedValue(1),
  quit: jest.fn().mockResolvedValue('OK'),
  disconnect: jest.fn(),
  on: jest.fn(),
  once: jest.fn(),
  status: 'ready',
};

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------
describe('Auth API (e2e)', () => {
  let app: INestApplication;
  let mongod: MongoMemoryServer;
  let cacheService: InMemoryCacheService;
  let userModel: Model<UserSchemaClass>;

  beforeAll(async () => {
    // Start in-memory MongoDB
    mongod = await MongoMemoryServer.create();
    const mongoUri = mongod.getUri();

    // Set required env vars before building the NestJS module
    process.env.MONGODB_URI = mongoUri;
    process.env.REDIS_HOST = 'localhost';
    process.env.REDIS_PORT = '6379';
    process.env.JWT_SECRET = 'supersecretkey_e2e_tests_only!!';
    process.env.JWT_EXPIRES_IN = '3600';
    process.env.PORT = '3001';

    cacheService = new InMemoryCacheService();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Override the Redis client so NestJS won't attempt a real connection
      .overrideProvider(REDIS_CLIENT)
      .useValue(fakeRedisClient)
      // Override the cache service with an in-memory implementation
      .overrideProvider(CACHE_SERVICE)
      .useValue(cacheService)
      .compile();

    app = moduleFixture.createNestApplication();

    // Apply the same global pipes and filters as main.ts
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());

    await app.init();

    userModel = moduleFixture.get<Model<UserSchemaClass>>(
      getModelToken('User'),
    );
  });

  beforeEach(async () => {
    // Clear in-memory cache
    cacheService.clear();
    // Clear all users for test isolation
    await userModel.deleteMany({});
  });

  afterAll(async () => {
    await app.close();
    await mongod.stop();
  });

  // -------------------------------------------------------------------------
  // 1. POST /auth/register → 201 with { id, name, email } without passwordHash
  // -------------------------------------------------------------------------
  describe('POST /auth/register', () => {
    const validPayload = {
      name: 'Test User',
      email: 'test@example.com',
      password: 'password123',
    };

    it('returns 201 with id, name, email — no passwordHash (Requirement 7.1)', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/register')
        .send(validPayload)
        .expect(201);

      expect(response.body).toHaveProperty('id');
      expect(typeof response.body.id).toBe('string');
      expect(response.body.id.length).toBeGreaterThan(0);
      expect(response.body).toHaveProperty('name', validPayload.name);
      expect(response.body).toHaveProperty('email', validPayload.email);
      expect(response.body).not.toHaveProperty('passwordHash');
    });

    it('returns 409 when email is already in use (Requirement 1.2)', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send(validPayload)
        .expect(201);

      const response = await request(app.getHttpServer())
        .post('/auth/register')
        .send(validPayload)
        .expect(409);

      expect(response.body).toHaveProperty('message');
    });

    // -----------------------------------------------------------------------
    // 7. POST /auth/register with invalid data → 400 with error array
    // -----------------------------------------------------------------------
    it('returns 400 with error array when email is malformed (Requirement 7.7)', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ name: 'Test User', email: 'not-an-email', password: 'password123' })
        .expect(400);

      expect(response.body).toHaveProperty('message');
      expect(Array.isArray(response.body.message)).toBe(true);
      expect((response.body.message as string[]).length).toBeGreaterThan(0);
    });

    it('returns 400 with error array when password is shorter than 8 chars (Requirement 7.7)', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ name: 'Test User', email: 'valid@example.com', password: 'short' })
        .expect(400);

      expect(response.body).toHaveProperty('message');
      expect(Array.isArray(response.body.message)).toBe(true);
      expect((response.body.message as string[]).length).toBeGreaterThan(0);
    });
  });

  // -------------------------------------------------------------------------
  // 2. POST /auth/login → 200 with { accessToken, expiresIn }
  // 3. POST /auth/login with unknown email or wrong password → 401 (same msg)
  // -------------------------------------------------------------------------
  describe('POST /auth/login', () => {
    const userData = {
      name: 'Login User',
      email: 'loginuser@example.com',
      password: 'mypassword1',
    };

    beforeEach(async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send(userData)
        .expect(201);
    });

    it('returns 200 with non-empty accessToken and positive integer expiresIn (Requirement 7.2)', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: userData.email, password: userData.password })
        .expect(200);

      expect(response.body).toHaveProperty('accessToken');
      expect(typeof response.body.accessToken).toBe('string');
      expect(response.body.accessToken.length).toBeGreaterThan(0);

      expect(response.body).toHaveProperty('expiresIn');
      expect(Number.isInteger(response.body.expiresIn)).toBe(true);
      expect(response.body.expiresIn).toBeGreaterThan(0);
    });

    it('returns 401 when email does not exist (Requirement 7.3)', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'unknown@example.com', password: 'mypassword1' })
        .expect(401);

      expect(response.body).toHaveProperty('message');
    });

    it('returns 401 with SAME message for unknown email and wrong password (Requirements 7.3, 2.2)', async () => {
      const unknownEmailResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'unknown@example.com', password: 'mypassword1' })
        .expect(401);

      const wrongPasswordResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: userData.email, password: 'wrongpassword' })
        .expect(401);

      // Both cases must return identical error messages (Property 3)
      expect(unknownEmailResponse.body.message).toBe(
        wrongPasswordResponse.body.message,
      );
    });
  });

  // -------------------------------------------------------------------------
  // 4. GET /profile without Authorization header → 401
  // 5. GET /profile with valid token → 200 with { id, name, email, createdAt }
  //    without passwordHash
  // -------------------------------------------------------------------------
  describe('GET /profile', () => {
    const userData = {
      name: 'Profile User',
      email: 'profileuser@example.com',
      password: 'securepass99',
    };

    let accessToken: string;

    beforeEach(async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send(userData)
        .expect(201);

      const loginResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: userData.email, password: userData.password })
        .expect(200);

      accessToken = loginResponse.body.accessToken as string;
    });

    it('returns 401 when Authorization header is missing (Requirement 7.4)', async () => {
      await request(app.getHttpServer()).get('/profile').expect(401);
    });

    it('returns 200 with id, name, email, createdAt — no passwordHash when token is valid (Requirement 7.5)', async () => {
      const response = await request(app.getHttpServer())
        .get('/profile')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('id');
      expect(typeof response.body.id).toBe('string');
      expect(response.body).toHaveProperty('name', userData.name);
      expect(response.body).toHaveProperty('email', userData.email);
      expect(response.body).toHaveProperty('createdAt');
      expect(response.body).not.toHaveProperty('passwordHash');
    });
  });
});
