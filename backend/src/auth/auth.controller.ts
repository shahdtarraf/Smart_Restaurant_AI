import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import { CurrentUser, Public } from './auth.decorators.js';
import {
  type ForgotPasswordDto,
  forgotPasswordSchema,
  type LoginDto,
  loginSchema,
  type RefreshTokenDto,
  refreshTokenSchema,
  type RegisterCustomerDto,
  registerCustomerSchema,
  type ResetPasswordDto,
  resetPasswordSchema,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import type {
  AuthenticatedUser,
  AuthResponseDto,
  UserDetailDto,
} from './auth.types.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  register(
    @Body(new JoiValidationPipe(registerCustomerSchema))
    body: RegisterCustomerDto,
  ): Promise<AuthResponseDto> {
    return this.authService.registerCustomer(body);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body(new JoiValidationPipe(loginSchema)) body: LoginDto,
  ): Promise<AuthResponseDto> {
    return this.authService.login(body);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body(new JoiValidationPipe(refreshTokenSchema)) body: RefreshTokenDto,
  ): Promise<AuthResponseDto> {
    return this.authService.refreshSession(body);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<{ message: string }> {
    return this.authService.logout(currentUser);
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  forgotPassword(
    @Body(new JoiValidationPipe(forgotPasswordSchema)) body: ForgotPasswordDto,
  ): Promise<{ message: string }> {
    return this.authService.forgotPassword(body);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(
    @Body(new JoiValidationPipe(resetPasswordSchema)) body: ResetPasswordDto,
  ): Promise<{ message: string }> {
    return this.authService.resetPassword(body);
  }

  @Get('me')
  getMe(@CurrentUser() currentUser: AuthenticatedUser): Promise<UserDetailDto> {
    return this.authService.getMe(currentUser);
  }
}
