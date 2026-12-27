import { cvExportResponse } from '@/features/members/server';

// The board's CV export. POST: it writes to the log, so a link or a preview must never start it.
export const POST = (request: Request) => cvExportResponse(request);
