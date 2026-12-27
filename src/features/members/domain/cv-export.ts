import { strToU8, Zip, ZipPassThrough } from 'fflate';

import type { CvExport } from '../types';

export type CvExportLine = {
  at: string;
  byId: string | null;
  by: string | null;
  partner: string;
  member: string | null;
};

/** The log has one line per member; an export is the lines one person wrote at one moment for one partner. */
export function groupCvExports(lines: CvExportLine[]): CvExport[] {
  const groups = Map.groupBy(lines, (line) => `${line.at}|${line.byId}|${line.partner}`);
  return [...groups.values()]
    .map(([first, ...rest]) => ({
      at: first!.at,
      by: first!.by,
      partner: first!.partner,
      members: [first!, ...rest].flatMap((line) => (line.member ? [line.member] : [])).sort(),
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** "Marija Stojanovska.pdf"; two people with one name get " 2". Nothing in a name can make a folder. */
export function cvFileNames(names: string[]): string[] {
  const used = new Map<string, number>();
  return names.map((name) => {
    const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/^[.\s]+|\s+$/g, '') || 'CV';
    const count = (used.get(safe.toLowerCase()) ?? 0) + 1;
    used.set(safe.toLowerCase(), count);
    return `${safe}${count > 1 ? ` ${count}` : ''}.pdf`;
  });
}

/**
 * A ZIP that is sent while it is made, one CV in memory at a time: all of them together can be larger than the
 * server's memory or its limit for a whole answer. A CV that cannot be read is named in README.txt.
 */
export function cvZipStream(
  partner: string,
  at: Date,
  cvs: { name: string; read: () => Promise<Uint8Array | null> }[],
): ReadableStream<Uint8Array> {
  const files = cvFileNames(cvs.map((cv) => cv.name));
  const list: string[] = [];
  let next = 0;
  let zip: Zip;
  const add = (name: string, bytes: Uint8Array) => {
    const file = new ZipPassThrough(name);
    zip.add(file);
    file.push(bytes, true);
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      zip = new Zip((error, chunk, final) => {
        if (error) return controller.error(error);
        controller.enqueue(chunk);
        if (final) controller.close();
      });
    },
    async pull() {
      // The stream asks again only after it got something, so a CV that cannot be read must not end the turn.
      while (next < cvs.length) {
        const index = next++;
        const bytes = await cvs[index]!.read();
        list.push(bytes ? files[index]! : `${cvs[index]!.name}: the file could not be read`);
        if (bytes) return add(files[index]!, bytes);
      }
      add(
        'README.txt',
        strToU8(
          [
            `CVs from EESTEC LC Skopje for ${partner}`,
            `Created on ${at.toISOString()}`,
            'The members agreed to share them for internships and jobs.',
            '',
            ...list,
            '',
          ].join('\n'),
        ),
      );
      zip.end();
    },
  });
}
