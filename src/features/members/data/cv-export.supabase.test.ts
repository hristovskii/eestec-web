import { afterAll, describe, expect, it } from 'vitest';

import { createTestUser, serviceClient } from '../../../../tests/supabase/harness';
import { createSupabaseMembersRepository } from './members.supabase';

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

const PDF = new Uint8Array([37, 80, 68, 70, 45, 49]);
const service = serviceClient();
const board = createSupabaseMembersRepository(service, 'service');
const created: TestUser[] = [];
afterAll(async () => {
  for (const user of created) {
    await createSupabaseMembersRepository(user.client(), 'session').removeCv(user.id);
    await service.from('cv_export_log').delete().or(`profile_id.eq.${user.id},exported_by.eq.${user.id}`);
    await user.cleanup();
  }
});

async function memberWithCv(status: 'active' | 'alumni' | 'inactive', now = new Date()) {
  const name = `CV ${status} ${crypto.randomUUID().slice(0, 6)}`;
  const user = await createTestUser({ member: 'active', name });
  created.push(user);
  await service.from('member_accounts').insert({ profile_id: user.id, data_consent_at: now.toISOString() });
  const mine = createSupabaseMembersRepository(user.client(), 'session');
  await mine.setConsents(user.id, { cvOptIn: true }, now);
  expect((await mine.storeCv(user.id, { fileName: 'cv.pdf', bytes: PDF }, now)).status).toBe('stored');
  await service.from('profiles').update({ status }).eq('id', user.id);
  return { user, name, mine };
}

describe('the board’s CV export (supabase)', () => {
  it('offers the CVs of active members and alumni who share them, until they stop', async () => {
    const active = await memberWithCv('active');
    const alumni = await memberWithCv('alumni');
    const inactive = await memberWithCv('inactive');
    const ids = async () => (await board.listSharedCvs()).map(({ userId }) => userId);
    expect(await ids()).toEqual(expect.arrayContaining([active.user.id, alumni.user.id]));
    expect(await ids()).not.toContain(inactive.user.id);
    expect((await board.getCvFile(active.user.id))?.bytes).toEqual(PDF);

    await active.mine.setConsents(active.user.id, { cvOptIn: false }, new Date());
    expect(await ids()).not.toContain(active.user.id);
    expect(await board.getCvFile(active.user.id)).toBeNull();
  });

  it('logs who, when, which partner and which members, and the member sees the count', async () => {
    const one = await memberWithCv('active');
    const two = await memberWithCv('active');
    const editor = await createTestUser({ role: 'editor', name: 'Export Editor' });
    created.push(editor);
    const sponsor = (await service.from('sponsors').select('id, name').limit(1).single()).data!;
    // Later than anything else in the log.
    const at = new Date(Date.now() + 60_000);
    await board.logCvExport({
      by: { userId: editor.id, name: 'Export Editor' },
      partner: sponsor,
      userIds: [one.user.id, two.user.id],
      at,
    });
    expect((await board.listCvExports(1))[0]).toEqual({
      at: at.toISOString(),
      by: 'Export Editor',
      partner: sponsor.name,
      members: [one.name, two.name].sort(),
    });
    const count = await one.user.client().rpc('my_cv_export_count', { p_year: at.getUTCFullYear() });
    expect(count.data).toBe(1);
  });

  it('gives a member or an editor nothing with their own session: only the server may', async () => {
    const { user } = await memberWithCv('active');
    const other = await createTestUser({ member: 'active' });
    const editor = await createTestUser({ role: 'editor' });
    created.push(other, editor);
    for (const person of [other, editor]) {
      const own = createSupabaseMembersRepository(person.client(), 'session');
      expect((await own.getCvFile(user.id).catch(() => null))?.bytes ?? null).toBeNull();
      await expect(
        own.logCvExport({
          by: { userId: person.id, name: 'x' },
          partner: { id: crypto.randomUUID(), name: 'x' },
          userIds: [user.id],
          at: new Date(),
        }),
      ).rejects.toMatchObject({ kind: 'forbidden' });
    }
  });
});
