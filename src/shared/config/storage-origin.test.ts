import { describe, expect, it } from 'vitest';

import { storageAccess } from './storage-origin';

describe('storageAccess', () => {
  it('allows nothing without a database', () => {
    for (const url of [undefined, '', ' '])
      expect(storageAccess(url)).toEqual({ cspSource: null, imagePatterns: [], isLocal: false });
  });

  it('allows only the storage of the live project, and only its public files as images', () => {
    const access = storageAccess('https://abc.supabase.co/');
    expect(access.cspSource).toBe('https://abc.supabase.co/storage/v1/');
    expect(access.imagePatterns.map(String)).toEqual(['https://abc.supabase.co/storage/v1/object/public/**']);
    expect(access.isLocal).toBe(false);
  });

  it('knows a developer’s own stack', () => {
    expect(storageAccess('http://127.0.0.1:54321').isLocal).toBe(true);
    expect(storageAccess('http://localhost.example.com').isLocal).toBe(false);
  });
});
