import { describe, expect, it } from 'vitest';
import { ApiError } from './api/client.ts';
import { formErrors } from './form-errors.ts';

describe('formErrors', () => {
  it('puts each message next to its field', () => {
    const invalid = new ApiError(422, 'VALIDATION_FAILED', 'Not valid.', { password: 'Short.' });
    expect(formErrors(invalid)).toEqual({ fields: { password: 'Short.' }, form: '' });
    const taken = new ApiError(409, 'EMAIL_TAKEN', 'Taken.');
    expect(formErrors(taken)).toEqual({ fields: { email: 'Taken.' }, form: '' });
  });

  it('shows the rest above the form, and passes on what is not from a call', () => {
    const wrong = new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong email or password.');
    expect(formErrors(wrong)).toEqual({ fields: {}, form: 'Wrong email or password.' });
    expect(() => formErrors(new TypeError('bug'))).toThrow('bug');
  });
});
