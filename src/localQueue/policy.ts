// → docs/spec/37-the-local-queue.md#configuration

export interface LocalQueuePolicy {
  on: boolean;
  url: string;
  startLimitMs: number;
  runLimitMs: number;
  stallLimitMs: number;
  /** The project's skill a run is told to start and drive the product with. */
  skill: string;
}

export const DEFAULT_LOCAL_QUEUE: LocalQueuePolicy = {
  on: false,
  url: '',
  startLimitMs: 5 * 60 * 1000,
  runLimitMs: 20 * 60 * 1000,
  stallLimitMs: 5 * 60 * 1000,
  skill: 'test-local',
};
