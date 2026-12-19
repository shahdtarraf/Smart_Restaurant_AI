import Joi from 'joi';

export interface AiChatRequestDto {
  message: string;
  sessionId?: string;
}

export const aiChatRequestSchema = Joi.object<AiChatRequestDto>({
  message: Joi.string().trim().min(2).max(1200).required(),
  sessionId: Joi.string().uuid().optional().empty(''),
});

export interface AiHistoryQueryDto {
  sessionId?: string;
  limit: number;
}

export const aiHistoryQuerySchema = Joi.object<AiHistoryQueryDto>({
  sessionId: Joi.string().uuid().optional().empty(''),
  limit: Joi.number().integer().min(1).max(50).default(20),
});
