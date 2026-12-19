import { GoogleGenAI, type Content, type FunctionDeclaration } from '@google/genai';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration.js';

export const GEMINI_CLIENT_GATEWAY = Symbol('GEMINI_CLIENT_GATEWAY');

export interface GeminiFunctionCallRequest {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

export interface GeminiTurnResult {
  text: string | null;
  functionCalls: GeminiFunctionCallRequest[];
  promptTokens: number | null;
  completionTokens: number | null;
  rawModelContent?: Content;
}

export interface GeminiGenerateInput {
  model: string;
  systemInstruction: string;
  contents: Content[];
  functionDeclarations: FunctionDeclaration[];
  maxOutputTokens: number;
  timeoutMs: number;
}

export interface GeminiClientGateway {
  isConfigured(): boolean;
  generateTurn(input: GeminiGenerateInput): Promise<GeminiTurnResult>;
}

@Injectable()
export class GoogleGenAiGateway implements GeminiClientGateway {
  private client: GoogleGenAI | null = null;
  private cachedKey: string | null = null;

  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  private getApiKey(): string | null {
    return this.config.get('gemini.apiKey', { infer: true });
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  private getClient(): GoogleGenAI {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new Error('GEMINI_NOT_CONFIGURED');
    }
    if (!this.client || this.cachedKey !== apiKey) {
      this.client = new GoogleGenAI({ apiKey });
      this.cachedKey = apiKey;
    }
    return this.client;
  }

  async generateTurn(input: GeminiGenerateInput): Promise<GeminiTurnResult> {
    const ai = this.getClient();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs);

    try {
      const response = await ai.models.generateContent({
        model: input.model,
        contents: input.contents,
        config: {
          systemInstruction: input.systemInstruction,
          maxOutputTokens: input.maxOutputTokens,
          temperature: 0.2,
          abortSignal: controller.signal,
          tools:
            input.functionDeclarations.length > 0
              ? [{ functionDeclarations: input.functionDeclarations }]
              : undefined,
        },
      });

      const candidate = response.candidates?.[0];
      const parts = candidate?.content?.parts ?? [];
      const functionCalls: GeminiFunctionCallRequest[] = [];
      const textParts: string[] = [];

      for (const part of parts) {
        if (part.functionCall && part.functionCall.name) {
          functionCalls.push({
            id: part.functionCall.id,
            name: part.functionCall.name,
            args:
              (part.functionCall.args as Record<string, unknown> | undefined) ??
              {},
          });
        }
        if (typeof part.text === 'string' && part.text.trim() !== '') {
          textParts.push(part.text);
        }
      }

      const usage = response.usageMetadata;
      return {
        text: textParts.length > 0 ? textParts.join('\n').trim() : null,
        functionCalls,
        promptTokens:
          typeof usage?.promptTokenCount === 'number'
            ? usage.promptTokenCount
            : null,
        completionTokens:
          typeof usage?.candidatesTokenCount === 'number'
            ? usage.candidatesTokenCount
            : null,
        rawModelContent: candidate?.content,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
