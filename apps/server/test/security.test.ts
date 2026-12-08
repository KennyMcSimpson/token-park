import { describe, expect, it } from 'vitest';
import { validateExternalBaseUrl } from '../src/drivers.js';

describe('BYOK SSRF Guard', () => {
  it('allows public HTTPS endpoints', () => {
    expect(validateExternalBaseUrl('https://api.deepseek.com/v1/')).toBe('https://api.deepseek.com/v1');
    expect(validateExternalBaseUrl('https://openrouter.ai/api/v1')).toBe('https://openrouter.ai/api/v1');
  });

  it('blocks private and metadata endpoints', () => {
    expect(() => validateExternalBaseUrl('http://127.0.0.1:9119/v1')).toThrow();
    expect(() => validateExternalBaseUrl('http://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => validateExternalBaseUrl('http://localhost:3000/v1')).toThrow();
    expect(() => validateExternalBaseUrl('http://192.168.1.1/v1')).toThrow();
  });
});
