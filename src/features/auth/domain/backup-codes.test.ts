import { describe, expect, it } from 'vitest';

import { newBackupCodes, normalizeBackupCode } from './backup-codes';

describe('backup codes', () => {
  it('makes ten different codes that are easy to type', () => {
    const codes = newBackupCodes();
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){2}$/);
  });

  it('does not mind capitals, spaces or missing dashes', () => {
    expect(normalizeBackupCode(' K7MP 2xqa-9tnd ')).toBe(normalizeBackupCode('k7mp-2xqa-9tnd'));
  });
});
