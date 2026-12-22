import { ApiError } from './api/client.ts';

/** Splits a failed call into messages for single fields, and one for the whole form. */
export function formErrors(error: unknown): { fields: Record<string, string>; form: string } {
  if (!(error instanceof ApiError)) throw error;
  if (error.code === 'EMAIL_TAKEN') return { fields: { email: error.message }, form: '' };
  const fields = error.fields;
  return { fields, form: Object.keys(fields).length ? '' : error.message };
}
