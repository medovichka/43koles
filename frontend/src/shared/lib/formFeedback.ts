/**
 * Ошибки форм для скринридеров (гайд accessible-error-announcement).
 *
 * Одна polite-область на страницу объявляет ошибку, которая появилась при уходе из поля или у группы
 * полей без собственного фокуса. Каждое сообщение под полем отдельным live-регионом делать нельзя:
 * показ уже существующего узла объявляется ненадёжно. Описание поля и текст ошибки связывает
 * `aria-describedby` (см. `errorProps` в shared/ui/fields.tsx).
 */
let region: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

function getRegion(): HTMLElement {
  if (region?.isConnected) return region;
  region = document.createElement("div");
  region.setAttribute("aria-live", "polite");
  region.setAttribute("aria-atomic", "true");
  region.className = "visually-hidden";
  document.body.append(region);
  return region;
}

/**
 * Объявить ошибки формы коротко: одна — целиком, несколько — количеством и первой.
 * Задержка даёт скринридеру дочитать название поля, на которое уже перешёл фокус.
 */
export function announceFormErrors(messages: ReadonlyArray<string>): void {
  const box = getRegion();
  clearTimeout(timer);
  box.textContent = "";
  if (!messages.length) return;
  const text = messages.length === 1 ? messages[0]! : `Ошибок: ${messages.length}. ${messages[0]}`;
  timer = setTimeout(() => { box.textContent = text; }, 500);
}

/** Фокус на элемент по id и мягкая прокрутка к нему (с учётом липкой шапки через scroll-margin). */
export function focusById(id: string | undefined | null): void {
  if (!id) return;
  const el = document.getElementById(id);
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
