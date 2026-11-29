import { A, useSearchParams } from "@solidjs/router";
import { Match, Switch, createResource } from "solid-js";
import { AuthLayout } from "../../features/auth/AuthLayout";
import { usePageTitle } from "../../app/title";
import { api, isAuthed, updateUser } from "../../shared/api/session";
import type { UserOut } from "../../shared/api/types";
import { ApiError } from "../../shared/api/client";
import { Alert, Skeleton } from "../../shared/ui/display";
import { ButtonLink } from "../../shared/ui/button";

export default function VerifyEmailPage() {
  usePageTitle("Подтверждение e-mail");
  const [sp] = useSearchParams();
  const token = () => (Array.isArray(sp.token) ? sp.token[0] : sp.token) ?? "";

  const [result] = createResource(token, async (t) => {
    if (!t) throw new ApiError(400, "invalid_token", "В ссылке нет токена подтверждения");
    await api.post("/auth/email/verify", { token: t }, { auth: false });
    if (isAuthed()) {                       // обновляем профиль, чтобы пропал баннер «подтвердите e-mail»
      try { updateUser(await api.get<UserOut>("/users/me")); } catch { /* не критично */ }
    }
    return true;
  });

  return (
    <AuthLayout title="Подтверждение e-mail" icon="mail">
      <Switch>
        <Match when={result.loading}><div class="flex flex-col gap-3" role="status" aria-label="Проверяем ссылку"><Skeleton class="h-6" /><Skeleton lines={2} /></div></Match>
        <Match when={result.error}>
          <Alert tone="danger" title="Не удалось подтвердить e-mail">
            {(result.error as Error).message}. Ссылка могла устареть — запросите новое письмо в личном кабинете.
          </Alert>
          <div class="mt-4 flex justify-center"><ButtonLink href="/me" variant="primary">В личный кабинет</ButtonLink></div>
        </Match>
        <Match when={result()}>
          <Alert tone="success" title="E-mail подтверждён">Теперь вы можете записываться на старты.</Alert>
          <div class="mt-4 flex justify-center gap-2"><ButtonLink href="/" variant="primary">К календарю</ButtonLink><ButtonLink href="/me" variant="secondary">Кабинет</ButtonLink></div>
        </Match>
      </Switch>
      <p class="mt-4 text-center text-sm text-muted"><A href="/">На главную</A></p>
    </AuthLayout>
  );
}
