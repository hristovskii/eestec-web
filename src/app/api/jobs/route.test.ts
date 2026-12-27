import { beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'a'.repeat(32);
const state = vi.hoisted(() => ({
  env: {} as { JOBS_SECRET?: string; DATA_SOURCE: string },
  accounts: vi.fn(),
  files: vi.fn(),
}));
vi.mock('@/shared/config/env', () => ({ env: state.env }));
vi.mock('@/features/members/server', () => ({ finishInterruptedDeletions: state.accounts }));
vi.mock('@/shared/data/supabase/clients', () => ({ serviceClient: () => ({}) }));
vi.mock('@/shared/data/supabase/storage-cleanup', () => ({ removeUnusedFiles: state.files }));

const { POST } = await import('./route');
const call = (authorization?: string) =>
  POST(
    new Request('http://localhost/api/jobs', {
      method: 'POST',
      headers: authorization ? { authorization } : {},
    }),
  );

describe('POST /api/jobs', () => {
  beforeEach(() => {
    Object.assign(state.env, { JOBS_SECRET: SECRET, DATA_SOURCE: 'supabase' });
    state.accounts.mockReset().mockResolvedValue(1);
    state.files.mockReset().mockResolvedValue({ removed: 2, failed: 0 });
  });

  it('runs the jobs for the timer', async () => {
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accounts: 1, files: { removed: 2, failed: 0 } });
  });

  it('does nothing for anybody else', async () => {
    expect((await call()).status).toBe(401);
    expect((await call('Bearer nope')).status).toBe(401);
    state.env.JOBS_SECRET = undefined;
    expect((await call('Bearer undefined')).status).toBe(404);
    Object.assign(state.env, { JOBS_SECRET: SECRET, DATA_SOURCE: 'mock' });
    expect((await call(`Bearer ${SECRET}`)).status).toBe(404);
    expect(state.accounts).not.toHaveBeenCalled();
    expect(state.files).not.toHaveBeenCalled();
  });

  it('goes on when one job fails, and says so', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.accounts.mockRejectedValue(new Error('down'));
    const response = await call(`Bearer ${SECRET}`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ accounts: 'failed', files: { removed: 2, failed: 0 } });
    expect(log).toHaveBeenCalled();
  });
});
