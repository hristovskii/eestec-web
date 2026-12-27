import type { Page } from '@playwright/test';

/** The kinds of the e-mails one address got, newest first. */
export async function mailKinds(page: Page, to: string): Promise<string[]> {
  const response = await page.request.get(`/api/dev-mailbox?to=${encodeURIComponent(to)}`);
  return ((await response.json()) as { mail: { kind: string }[] }).mail.map((mail) => mail.kind);
}
