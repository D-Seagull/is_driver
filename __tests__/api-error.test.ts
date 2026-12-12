import { describe, it, expect } from '@jest/globals';
import { AxiosError, AxiosHeaders } from 'axios';

import { apiErrorMessage } from '@/lib/api-error';

const withBody = (data: unknown) =>
  new AxiosError('Request failed with status code 400', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 400,
    statusText: '',
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });
const t = (key: string) => `T:${key}`;

describe('apiErrorMessage', () => {
  it('reads the nested shape prod sends (the iOS crash)', () => {
    const e = withBody({
      statusCode: 400,
      message: { message: ['Номер має бути в міжнародному форматі'], error: 'Bad Request' },
    });
    expect(apiErrorMessage(e, 'fb', t)).toBe('Номер має бути в міжнародному форматі');
  });

  it('reads a string and an array', () => {
    expect(apiErrorMessage(withBody({ message: 'Невірний код' }), 'fb')).toBe('Невірний код');
    expect(apiErrorMessage(withBody({ message: ['a', 'b'] }), 'fb')).toBe('a');
  });

  it('translates raw backend keys', () => {
    expect(apiErrorMessage(withBody({ message: 'errors.phoneFormat' }), 'fb', t)).toBe(
      'T:auth.errors.phoneFormat',
    );
  });

  it('falls back for anything else — never an object', () => {
    expect(apiErrorMessage(withBody({ message: { foo: 1 } }), 'fb')).toBe('fb');
    expect(apiErrorMessage(withBody('<html>'), 'fb')).toBe('fb');
    expect(apiErrorMessage(new Error('x'), 'fb')).toBe('fb');
  });
});
