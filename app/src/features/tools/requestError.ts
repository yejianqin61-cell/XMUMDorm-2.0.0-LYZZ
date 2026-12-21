import { toAppError } from '@/i18n/toAppError';
import type { AppError } from '@/i18n/errors';

export function toToolsError(error: unknown, authError?: AppError): AppError {
  if (authError && authError.kind !== 'unknown') return authError;
  return toAppError(error);
}
