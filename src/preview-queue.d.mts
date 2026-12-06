export interface PreviewQueue {
  acquire(options: {getPriority: () => number; signal: AbortSignal; onPreempt?: () => void}): Promise<() => void>;
  refresh(): void;
}
export function createPreviewQueue(options?: {prefetchDelay?: number}): PreviewQueue;
export const thumbnailQueue: PreviewQueue;
