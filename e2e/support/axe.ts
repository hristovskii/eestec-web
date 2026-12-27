import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

type Violation = Awaited<ReturnType<AxeBuilder['analyze']>>['violations'][number];

/**
 * Decided exception (handoff Main › Colors): white on brand red #e52a30 is 4.46:1, accepted by the
 * design as long as the text is Roboto 500/700 and at least 14 px. Only that exact pair is ignored.
 */
function isAcceptedBrandRedPair(node: Violation['nodes'][number]): boolean {
  const data = node.any[0]?.data as { fgColor?: string; bgColor?: string } | undefined;
  return data?.fgColor === '#ffffff' && data.bgColor === '#e52a30';
}

/** Serious and critical axe violations, minus the accepted brand-red pair. */
export async function seriousViolations(page: Page) {
  // Colours that are still fading (a button's hover, an opening panel) would be read half-way:
  // wait for every finite transition and animation to end first (endless ones, like a marquee, stay).
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  let { violations } = await new AxeBuilder({ page }).analyze();
  // Next takes the title away for a moment when a Server Action or a new address renders the page again. Look once
  // more when it is back; a page that really has no title still fails.
  if (violations.some((violation) => violation.id === 'document-title')) {
    await page.waitForFunction(() => document.title !== '', undefined, { timeout: 5000 }).catch(() => null);
    ({ violations } = await new AxeBuilder({ page }).analyze());
  }
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({
      ...v,
      nodes: v.id === 'color-contrast' ? v.nodes.filter((n) => !isAcceptedBrandRedPair(n)) : v.nodes,
    }))
    .filter((v) => v.nodes.length > 0)
    .map((v) => ({ id: v.id, help: v.help, targets: v.nodes.map((n) => n.target.join(' ')) }));
}

/** Waits until the element's open/close animations are done (axe misreads half-faded colours). */
export async function settled(locator: Locator) {
  await locator.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
}
