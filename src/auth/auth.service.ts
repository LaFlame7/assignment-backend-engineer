import {
  Injectable,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { DatabaseService } from '../database/database.service.js';
import { SessionService } from './infrastructure/session.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly sessions: SessionService,
  ) {}

  async register(dto: RegisterDto, brandId: string) {
    const existing = await this.db.user.findUnique({
      where: { email_brandId: { email: dto.email, brandId } },
    });
    if (existing) {
      throw new ConflictException('User with this email already exists');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 12);

    return this.db.user.create({
      data: {
        email: dto.email,
        password: hashedPassword,
        brandId,
      },
      select: { id: true, email: true, brandId: true },
    });
  }

  async login(dto: LoginDto, brandId: string) {
    const user = await this.db.user.findUnique({
      where: { email_brandId: { email: dto.email, brandId } },
    });
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.password);
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const payload = { sub: user.id, email: user.email, brandId: user.brandId };
    const token = this.jwt.sign(payload);

    await this.sessions.create({
      userId: user.id,
      brandId: user.brandId,
      token,
    });

    return { accessToken: token };
  }

  async getProfile(userId: string, brandId: string) {
    const user = await this.db.user.findFirst({
      where: { id: userId, brandId },
      select: { id: true, email: true, brandId: true, createdAt: true },
    });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    return user;
  }
}
