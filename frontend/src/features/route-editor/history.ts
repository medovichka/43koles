/** Стек Undo/Redo неизменяемых снимков состояния (раздел 7.3). Чистый класс — реактивность добавляет компонент. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private present: T;
  private readonly limit: number;
  constructor(initial: T, limit = 100) {
    this.present = initial;
    this.limit = limit;
  }
  get state(): T { return this.present; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  get undoDepth(): number { return this.past.length; }

  /** Новое состояние. Идентичное текущему (по ссылке) игнорируется; redo-ветка сбрасывается. */
  push(next: T): boolean {
    if (Object.is(next, this.present)) return false;
    this.past.push(this.present);
    if (this.past.length > this.limit) this.past.shift();
    this.present = next;
    this.future = [];
    return true;
  }
  undo(): T | undefined {
    const prev = this.past.pop();
    if (prev === undefined) return undefined;
    this.future.push(this.present);
    this.present = prev;
    return prev;
  }
  redo(): T | undefined {
    const next = this.future.pop();
    if (next === undefined) return undefined;
    this.past.push(this.present);
    this.present = next;
    return next;
  }
  reset(state: T): void {
    this.past = [];
    this.future = [];
    this.present = state;
  }
}
