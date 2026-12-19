import Joi from 'joi';
import {
  EXPORT_FORMATS,
  REPORT_KINDS,
  type ReportExportFileFormat,
  type ReportKind,
} from './reports.types.js';

export interface GenerateReportQueryDto {
  startDate?: string;
  endDate?: string;
  horizonDays?: number;
}

export const generateReportQuerySchema = Joi.object<GenerateReportQueryDto>({
  startDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .empty(''),
  endDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .empty(''),
  horizonDays: Joi.number().integer().min(1).max(30).default(7),
});

export interface ExportReportQueryDto extends GenerateReportQueryDto {
  format: ReportExportFileFormat;
}

export const exportReportQuerySchema = Joi.object<ExportReportQueryDto>({
  format: Joi.string()
    .valid(...EXPORT_FORMATS)
    .required(),
  startDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .empty(''),
  endDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .empty(''),
  horizonDays: Joi.number().integer().min(1).max(30).default(7),
});

export function isValidReportKind(value: string): value is ReportKind {
  return (REPORT_KINDS as readonly string[]).includes(value);
}
