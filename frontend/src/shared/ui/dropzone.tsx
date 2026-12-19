import { Show, createSignal, createUniqueId } from "solid-js";
import { cn } from "./cn";
import { Icon } from "./icon";
import { Spinner } from "./button";

export interface FileDropzoneProps {
  /** Атрибут accept, напр. ".gpx,application/gpx+xml" */
  accept: string;
  /** Допустимые расширения в нижнем регистре, напр. [".gpx"] — проверяются на клиенте до отправки */
  extensions?: string[];
  maxBytes: number;
  label: string;
  hint?: string;
  busy?: boolean;
  error?: string;
  fileName?: string;
  onFile: (file: File) => void;
  onReject?: (message: string) => void;
}

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} МБ`;

/** Загрузка перетаскиванием или выбором файла. Ограничения проверяются на клиенте, окончательно — на сервере. */
export function FileDropzone(props: FileDropzoneProps) {
  const id = createUniqueId();
  const [over, setOver] = createSignal(false);

  const accept = (file: File | undefined) => {
    if (!file) return;
    const name = file.name.toLowerCase();
    if (props.extensions?.length && !props.extensions.some((e) => name.endsWith(e))) return props.onReject?.(`Допустимые форматы: ${props.extensions.join(", ")}`);
    if (file.size > props.maxBytes) return props.onReject?.(`Файл больше ${mb(props.maxBytes)}`);
    if (file.size === 0) return props.onReject?.("Файл пуст");
    props.onFile(file);
  };

  return (
    <div class="flex flex-col gap-1.5">
      <label
        for={id}
        class={cn("flex min-h-[132px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors focus-within:border-accent",
          over() ? "border-accent bg-accent-soft" : "border-border-strong bg-surface hover:bg-surface-2", props.error && "border-danger")}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); accept(e.dataTransfer?.files?.[0]); }}
      >
        <Show when={props.busy} fallback={<Icon name="upload" size={28} class="text-muted" />}><Spinner size={28} /></Show>
        <span class="text-sm font-medium text-fg">{props.busy ? "Обработка файла…" : props.label}</span>
        <Show when={props.fileName && !props.busy}><span class="text-xs text-accent">{props.fileName}</span></Show>
        <Show when={props.hint}><span class="text-xs text-muted">{props.hint}</span></Show>
        <input id={id} type="file" accept={props.accept} class="visually-hidden" disabled={props.busy}
          onChange={(e) => { accept(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} />
      </label>
      <Show when={props.error}><p role="alert" class="text-sm text-danger">{props.error}</p></Show>
    </div>
  );
}
