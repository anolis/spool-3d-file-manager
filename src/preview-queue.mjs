// One thumbnail renderer at a time. Re-evaluate visibility at dispatch instead of
// keeping stale scroll positions in a promise chain. Cached images bypass this queue.
export function createPreviewQueue({prefetchDelay = 80} = {}) {
  const pending = [];
  let active, timer;
  function pump(allowPrefetch = false) {
    let best;
    for (const entry of pending) {
      const priority = entry.getPriority();
      if (priority > 0 && (!best || priority > best.getPriority())) best = entry;
    }
    if (active) {
      if (best && !active.signal.aborted && !active.preempted && best.getPriority() > active.getPriority() && active.onPreempt) {
        active.preempted = true;
        active.onPreempt();
      }
      return;
    }
    clearTimeout(timer); timer = undefined;
    if (!best) return;
    // Give visible cards time to finish their cache checks before speculative work.
    if (best.getPriority() < 2 && !allowPrefetch) {
      timer = setTimeout(() => pump(true), prefetchDelay);
      return;
    }
    pending.splice(pending.indexOf(best), 1);
    best.signal.removeEventListener('abort', best.cancel);
    active = best;
    let released = false;
    best.resolve(() => {
      if (released) return;
      released = true;
      active = undefined;
      queueMicrotask(() => pump());
    });
  }
  function acquire({getPriority, signal, onPreempt}) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(signal.reason || new DOMException('Preview cancelled.', 'AbortError')); return; }
      const entry = {getPriority, signal, resolve, onPreempt};
      entry.cancel = () => {
        const index = pending.indexOf(entry);
        if (index >= 0) pending.splice(index, 1);
        reject(signal.reason || new DOMException('Preview cancelled.', 'AbortError'));
        queueMicrotask(() => pump());
      };
      signal.addEventListener('abort', entry.cancel, {once:true});
      pending.push(entry);
      queueMicrotask(() => pump());
    });
  }
  return {acquire, refresh:() => pump()};
}
export const thumbnailQueue = createPreviewQueue();
