import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { cvFileNames, cvZipStream, groupCvExports } from './cv-export';

const AT = new Date('2026-10-05T08:00:00.000Z');
const unzip = async (stream: ReadableStream<Uint8Array>) =>
  unzipSync(
    new Uint8Array(await new Response(stream as ReadableStream<Uint8Array<ArrayBuffer>>).arrayBuffer()),
  );
const pdf = (size: number) => new Uint8Array(size).fill(7);

describe('cvFileNames', () => {
  it('names the file after the person, numbers a repeated name and keeps folders out', () => {
    expect(cvFileNames(['Ана Петрова', 'ана петрова', '../../etc/x', ' ', 'A/B:C'])).toEqual([
      'Ана Петрова.pdf',
      'ана петрова 2.pdf',
      expect.not.stringMatching(/[\\/]|^\./),
      'CV.pdf',
      'A B C.pdf',
    ]);
  });
});

describe('cvZipStream', () => {
  it('holds every CV and a list, also when one cannot be read (first, in the middle or last)', async () => {
    const missing = (name: string) => ({ name, read: () => Promise.resolve(null) });
    const files = await unzip(
      cvZipStream('Voltline', AT, [
        missing('First'),
        { name: 'Ана Петрова', read: () => Promise.resolve(pdf(300_000)) },
        missing('Middle'),
        { name: 'Bojan', read: () => Promise.resolve(pdf(10)) },
        missing('Last'),
      ]),
    );
    expect(Object.keys(files).sort()).toEqual(['Bojan.pdf', 'README.txt', 'Ана Петрова.pdf']);
    expect(files['Ана Петрова.pdf']).toEqual(pdf(300_000));
    const readme = strFromU8(files['README.txt']!);
    expect(readme).toContain('for Voltline');
    expect(readme).toContain('Middle: the file could not be read');
  });

  it('breaks the download when reading fails, instead of sending half a list as if it were whole', async () => {
    const broken = cvZipStream('Voltline', AT, [
      { name: 'Ana', read: () => Promise.reject(new Error('down')) },
    ]);
    await expect(unzip(broken)).rejects.toThrow('down');
  });
});

describe('groupCvExports', () => {
  it('makes one export of the lines written together, newest first, without deleted members', () => {
    const line = { at: '2026-10-05T08:00:00.000Z', byId: 'u-1', by: 'Ana', partner: 'Voltline' };
    expect(
      groupCvExports([
        { ...line, member: 'Zoran' },
        { ...line, member: null },
        { ...line, member: 'Bojan' },
        { ...line, at: '2026-10-06T08:00:00.000Z', byId: null, by: null, member: 'Bojan' },
        { ...line, byId: 'u-2', by: 'Ana', member: 'Bojan' },
      ]),
    ).toEqual([
      { at: '2026-10-06T08:00:00.000Z', by: null, partner: 'Voltline', members: ['Bojan'] },
      { at: '2026-10-05T08:00:00.000Z', by: 'Ana', partner: 'Voltline', members: ['Bojan', 'Zoran'] },
      { at: '2026-10-05T08:00:00.000Z', by: 'Ana', partner: 'Voltline', members: ['Bojan'] },
    ]);
  });
});
