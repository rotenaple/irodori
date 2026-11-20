/**
 * Monotonic job tracker for worker requests.
 *
 * The worker processes one message at a time, but a user can upload a new
 * image or cancel while a job is still running. Every response carries the
 * job id it belongs to; only the current id is allowed to update the UI.
 */
export class JobGuard {
  private sequence = 0;
  private current: number | null = null;

  /** Start a new job and invalidate every earlier in-flight response. */
  start(): number {
    this.current = ++this.sequence;
    return this.current;
  }

  /** True only for the job that is currently allowed to update the UI. */
  isCurrent(jobId: number | undefined): boolean {
    return typeof jobId === 'number' && jobId === this.current;
  }

  /** Invalidate the current job, e.g. after terminating the worker. */
  cancel(): void {
    this.current = null;
  }

  get activeJobId(): number | null {
    return this.current;
  }
}
