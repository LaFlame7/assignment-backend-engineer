import { Controller, Post, Get, Body, UseGuards } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiHeader,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { AuthService } from './auth.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { BrandContextGuard } from '../common/guards/brand-context.guard.js';
import { BrandId } from '../common/decorators/brand-id.decorator.js';
import {
  CurrentUser,
  type AuthUser,
} from '../common/decorators/current-user.decorator.js';

@ApiTags('auth')
@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('auth/register')
  @UseGuards(BrandContextGuard)
  @ApiHeader({ name: 'X-Brand-Id', required: true })
  @ApiOperation({ summary: 'Register a new user within a brand' })
  register(@Body() dto: RegisterDto, @BrandId() brandId: string) {
    return this.authService.register(dto, brandId);
  }

  @Post('auth/login')
  @UseGuards(BrandContextGuard)
  @ApiHeader({ name: 'X-Brand-Id', required: true })
  @ApiOperation({ summary: 'Authenticate and receive a JWT' })
  login(@Body() dto: LoginDto, @BrandId() brandId: string) {
    return this.authService.login(dto, brandId);
  }

  @Get('profile/me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get the authenticated user profile' })
  getProfile(@CurrentUser() user: AuthUser) {
    return this.authService.getProfile(user.userId, user.brandId);
  }
}
