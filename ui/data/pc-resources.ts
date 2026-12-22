// What this PC is using now (memory, processors, temperature): read every 2 s while the side menu shows it.
import { createLive, readFrom, unread, type Reading } from './live.ts';

type Gpu = { id: string | number; name?: string; usagePercent?: number | null; memoryUsedBytes?: number | null; memoryTotalBytes?: number | null; temperatureC?: number | null };
export type PcResources = {
  sampledAt?: string; cpu: { usagePercent?: number | null };
  memory: { usedBytes?: number | null; totalBytes?: number | null }; gpus: Gpu[];
};
export const pcResources = createLive<Reading<PcResources>>({
  initial: unread(), read: readFrom('/api/comfy/system/resources', 8000), delay: () => 2000, pauseWhenHidden: true,
});
