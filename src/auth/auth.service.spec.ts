import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service.js';
import { DatabaseService } from '../database/database.service.js';
import { SessionService } from './infrastructure/session.service.js';

const mockDb = {
  user: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
  },
  session: {
    create: jest.fn(),
  },
};

const mockJwt = {
  sign: jest.fn().mockReturnValue('mock-token'),
};

const mockSessions = {
  create: jest.fn().mockResolvedValue(undefined),
  hashToken: jest.fn().mockReturnValue('hashed'),
};

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: DatabaseService, useValue: mockDb },
        { provide: JwtService, useValue: mockJwt },
        { provide: SessionService, useValue: mockSessions },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('register', () => {
    it('should create a new user', async () => {
      mockDb.user.findUnique.mockResolvedValue(null);
      mockDb.user.create.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        brandId: 'brand-a',
      });

      const result = await service.register(
        { email: 'test@example.com', password: 'password123' },
        'brand-a',
      );

      expect(result.email).toBe('test@example.com');
      expect(result.brandId).toBe('brand-a');
    });

    it('should throw ConflictException for duplicate email within same brand', async () => {
      mockDb.user.findUnique.mockResolvedValue({ id: 'existing' });

      await expect(
        service.register(
          { email: 'test@example.com', password: 'password123' },
          'brand-a',
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('should return access token for valid credentials', async () => {
      const hashed = await bcrypt.hash('password123', 12);
      mockDb.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: hashed,
        brandId: 'brand-a',
      });
      mockDb.session.create.mockResolvedValue({});

      const result = await service.login(
        { email: 'test@example.com', password: 'password123' },
        'brand-a',
      );

      expect(result.accessToken).toBe('mock-token');
    });

    it('should throw UnauthorizedException for wrong password', async () => {
      const hashed = await bcrypt.hash('password123', 12);
      mockDb.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        password: hashed,
        brandId: 'brand-a',
      });

      await expect(
        service.login(
          { email: 'test@example.com', password: 'wrong' },
          'brand-a',
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException for non-existent user', async () => {
      mockDb.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login(
          { email: 'nobody@example.com', password: 'password123' },
          'brand-a',
        ),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('getProfile (tenant isolation)', () => {
    it('should return user for correct brand', async () => {
      mockDb.user.findFirst.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        brandId: 'brand-a',
        createdAt: new Date(),
      });

      const result = await service.getProfile('user-1', 'brand-a');
      expect(result.email).toBe('test@example.com');
    });

    it('should throw UnauthorizedException when accessing user from different brand', async () => {
      mockDb.user.findFirst.mockResolvedValue(null);

      await expect(service.getProfile('user-1', 'brand-b')).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });
});
