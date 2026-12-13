import Joi from 'joi';
import { TABLE_ZONES, type TableZone } from './auth.types.js';

export interface RegisterCustomerDto {
  email: string;
  password: string;
  fullName: string;
  phone?: string | null;
  preferredLanguage?: 'ar' | 'en';
  defaultSeatingZone?: TableZone;
  dietaryPreferences?: string[];
  allergies?: string[];
}

export interface LoginDto {
  email: string;
  password: string;
}

export interface RefreshTokenDto {
  refreshToken: string;
}

export interface ForgotPasswordDto {
  email: string;
}

export interface ResetPasswordDto {
  accessToken: string;
  newPassword: string;
}

const strongPasswordSchema = Joi.string()
  .min(8)
  .max(128)
  .pattern(/^(?=.*[A-Za-z])(?=.*\d).+$/)
  .required()
  .messages({
    'string.min': 'يجب ألا تقل كلمة المرور عن 8 محارف',
    'string.pattern.base': 'يجب أن تحتوي كلمة المرور على حرف واحد ورقم واحد على الأقل',
  });

export const registerCustomerSchema = Joi.object<RegisterCustomerDto>({
  email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(255).required(),
  password: strongPasswordSchema,
  fullName: Joi.string().trim().min(2).max(120).required(),
  phone: Joi.string().trim().pattern(/^[0-9+\-\s()]{7,32}$/).allow(null, '').optional(),
  preferredLanguage: Joi.string().valid('ar', 'en').default('ar'),
  defaultSeatingZone: Joi.string()
    .valid(...TABLE_ZONES)
    .default('indoor'),
  dietaryPreferences: Joi.array()
    .items(Joi.string().trim().min(1).max(64))
    .max(20)
    .default([]),
  allergies: Joi.array()
    .items(Joi.string().trim().min(1).max(64))
    .max(20)
    .default([]),
});

export const loginSchema = Joi.object<LoginDto>({
  email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(255).required(),
  password: Joi.string().min(1).max(256).required(),
});

export const refreshTokenSchema = Joi.object<RefreshTokenDto>({
  refreshToken: Joi.string().trim().min(10).max(4096).required(),
});

export const forgotPasswordSchema = Joi.object<ForgotPasswordDto>({
  email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(255).required(),
});

export const resetPasswordSchema = Joi.object<ResetPasswordDto>({
  accessToken: Joi.string().trim().min(10).max(4096).required(),
  newPassword: strongPasswordSchema,
});
