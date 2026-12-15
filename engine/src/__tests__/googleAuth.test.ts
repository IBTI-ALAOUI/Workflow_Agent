import { describe, it, expect } from 'vitest';
import { googleHttpError } from '../lib/googleAuth';

describe('googleHttpError', () => {
    it('masque les access tokens dans le corps', () => {
        const err = googleHttpError('Gmail', 500, 'token ya29.a0AbCdEf-secret leaked');
        expect(err.message).not.toContain('ya29.a0AbCdEf-secret');
        expect(err.message).toContain('[REDACTED]');
    });

    it('traduit 401, 403 et 429', () => {
        expect(googleHttpError('Gmail', 401, '').message).toMatch(/expir/);
        expect(googleHttpError('Google Sheets', 403, '').message).toMatch(/refusé/);
        expect(googleHttpError('Gmail', 429, '').message).toMatch(/quota/);
    });
});
