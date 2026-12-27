import type { KeepResult, PurgeResult, SampleCheckArea, SampleReport } from '../domain/sample-content';

/** The sample content the live site starts with (Admin › Settings › Sample content; super admins only). */
export interface SampleContentRepository {
  /** Is anything on the site still sample? Public: the ribbon and `noindex` depend on it. */
  hasSample(): Promise<boolean>;
  report(): Promise<SampleReport>;
  /** "Keep as it is": one setting or page (`key`), or a whole list. */
  keep(area: SampleCheckArea, key: string | null): Promise<KeepResult>;
  /** Deletes everything still marked as sample, or nothing at all. */
  purge(): Promise<PurgeResult>;
}
