import { For, Show, createSignal } from "solid-js";
import { A } from "@solidjs/router";
import { useQueryClient } from "@tanstack/solid-query";
import { api, user } from "../../shared/api/session";
import { qk } from "../../shared/api/keys";
import { formatDateTime } from "../../shared/lib/format";
import { Button } from "../../shared/ui/button";
import { Alert, Badge, Card, EmptyState, ErrorState, Skeleton } from "../../shared/ui/display";
import { cn } from "../../shared/ui/cn";
import { toast } from "../../shared/ui/toast";
import { useInbox, useVkLink } from "./api";

export function NotificationsTab() {
  const inbox = useInbox();
  const vk = useVkLink();
  const qc = useQueryClient();
  const [marking, setMarking] = createSignal(false);
  const unreadCount = () => (inbox.data?.items ?? []).filter((n) => !n.read_at).length;
  const markAllRead = async () => {
    setMarking(true);
    try {
      await api.post("/users/me/notifications/read", {});
      void qc.invalidateQueries({ queryKey: qk.me.notifications });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Не удалось отметить уведомления");
    } finally { setMarking(false); }
  };
  const [copied, setCopied] = createSignal(false);
  const copy = async (code: string) => { try { await navigator.clipboard.writeText(code); setCopied(true); toast.success("Код скопирован"); setTimeout(() => setCopied(false), 2000); } catch { toast.error("Не удалось скопировать"); } };
  return (
    <div class="grid gap-5 lg:grid-cols-[1fr_380px]">
      <section class="flex flex-col gap-3" aria-labelledby="inbox-h">
        <div class="flex flex-wrap items-center gap-2">
          <h2 id="inbox-h" class="text-lg">Входящие</h2>
          <Show when={unreadCount() > 0}>
            <Button size="sm" variant="ghost" class="ml-auto" loading={marking()} onClick={() => void markAllRead()}>Отметить все прочитанными</Button>
          </Show>
        </div>
        <Show when={!inbox.isError} fallback={<ErrorState error={inbox.error} onRetry={() => void inbox.refetch()} />}>
          <Show when={!inbox.isPending} fallback={<Skeleton lines={4} />}>
            <Show when={inbox.data?.items.length} fallback={<EmptyState icon="bell" title="Уведомлений пока нет" description="Здесь появятся подтверждения заявок, изменения событий и объявления организаторов." />}>
              <ul class="flex flex-col gap-2"><For each={inbox.data!.items}>{(n) => (
                <li><Card class={cn("flex flex-col gap-1", !n.read_at && "border-l-[3px] border-l-fg")}>
                  <div class="flex items-center gap-2"><b>{n.title}</b><Show when={!n.read_at}><Badge tone="accent">Новое</Badge></Show><time class="ml-auto text-xs text-muted" datetime={n.created_at}>{formatDateTime(n.created_at)}</time></div>
                  <Show when={n.body}><p class="text-sm text-muted">{n.body}</p></Show>
                  <Show when={n.link_url}><A href={n.link_url!} class="text-sm">Открыть →</A></Show>
                </Card></li>)}</For></ul>
            </Show>
          </Show>
        </Show>
      </section>
      <Card class="flex h-fit flex-col gap-3">
        <h2 class="text-lg">Уведомления во ВКонтакте</h2>
        <Show when={!user()?.vk_linked} fallback={<>
          <Alert tone="success" title="VK подключён">Уведомления приходят в личные сообщения сообщества «43Колеса».</Alert>
          <Button variant="secondary" class="self-start" loading={vk.unlink.isPending} onClick={() => vk.unlink.mutate()}>Отвязать VK</Button>
        </>}>
          <p class="text-sm text-muted">Получайте подтверждения заявок, напоминания о старте и предупреждения о погоде в VK. Для привязки отправьте одноразовый код сообществу.</p>
          <Show when={vk.code.data} fallback={<Button class="self-start" icon="mail" loading={vk.code.isPending} onClick={() => vk.code.mutate(undefined, { onError: (e) => toast.error(e instanceof Error ? e.message : "Не удалось получить код") })}>Получить код привязки</Button>}>
            {(c) => (<div class="flex flex-col gap-2">
              <p class="rounded-md border border-border-strong bg-surface px-4 py-3 text-center font-mono text-2xl font-semibold tracking-widest" aria-label={`Код привязки ${c().code}`}>{c().code}</p>
              <p class="text-xs text-muted">Отправьте этот код в сообщения сообщества. Действует до {formatDateTime(c().expires_at)}.</p>
              <div class="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => void copy(c().code)}>{copied() ? "Скопировано" : "Скопировать"}</Button>
                <Show when={c().bot_url}><a class="inline-flex min-h-9 items-center text-sm" href={c().bot_url!} target="_blank" rel="noopener noreferrer">Открыть сообщество ↗</a></Show></div>
            </div>)}
          </Show>
        </Show>
        <p class="text-xs text-muted">E-mail уведомления отправляются на {user()?.email}.</p>
      </Card>
    </div>
  );
}
