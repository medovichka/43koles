/**
 * Дебаунс + отмена устаревших запросов (раздел 7.3): при каждом изменении точек через `delayMs` уходит запрос,
 * предыдущий незавершённый отменяется AbortController-ом; результат применяется только для самого свежего.
 */
export interface LatestRunner {
  trigger(): void;
  cancel(): void;
  readonly pending: boolean;
}

export interface LatestHandlers<T> {
  onStart?(): void;
  onResult(value: T): void;
  onError(error: unknown): void;
}

export function createLatestRunner<T>(task: (signal: AbortSignal) => Promise<T>, delayMs: number, h: LatestHandlers<T>): LatestRunner {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let seq = 0;
  let pending = false;

  const abortInflight = () => {
    controller?.abort();
    controller = undefined;
  };

  return {
    get pending() { return pending; },
    trigger() {
      clearTimeout(timer);
      abortInflight();
      pending = true;
      const mySeq = ++seq;
      timer = setTimeout(async () => {
        const ctrl = new AbortController();
        controller = ctrl;
        h.onStart?.();
        try {
          const value = await task(ctrl.signal);
          if (mySeq === seq && !ctrl.signal.aborted) {
            pending = false;
            h.onResult(value);
          }
        } catch (e) {
          if (mySeq === seq && !ctrl.signal.aborted) {
            pending = false;
            h.onError(e);
          }
        }
      }, delayMs);
    },
    cancel() {
      clearTimeout(timer);
      abortInflight();
      seq++;
      pending = false;
    },
  };
}

/** Простой debounce для событий карты (moveend → запрос bbox). */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): ((...args: A) => void) & { cancel(): void } {
  let t: ReturnType<typeof setTimeout> | undefined;
  const wrapped = (...args: A) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}
