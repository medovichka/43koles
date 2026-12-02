import { useSearchParams } from "@solidjs/router";
import { Show } from "solid-js";
import { usePageTitle } from "../app/title";
import { user } from "../shared/api/session";
import { Badge, Skeleton } from "../shared/ui/display";
import { ButtonLink } from "../shared/ui/button";
import { Tabs } from "../shared/ui/overlays";
import { FavoritesTab } from "../features/profile/FavoritesTab";
import { NotificationsTab } from "../features/profile/NotificationsTab";
import { OrganizerApplyCard } from "../features/profile/OrganizerApplyCard";
import { ProfileTab } from "../features/profile/ProfileTab";
import { RegistrationsTab } from "../features/profile/RegistrationsTab";
import { SecurityTab } from "../features/profile/SecurityTab";
import { StatsTab } from "../features/profile/StatsTab";

const ROLE = { athlete: "Участник", organizer: "Организатор", admin: "Администратор" } as const;

export default function MePage() {
  usePageTitle("Личный кабинет");
  const [sp, setSp] = useSearchParams();
  const tab = () => { const t = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab; return t ?? "registrations"; };
  return (
    <Show when={user()}>
      {(u) => (
        <div class="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6">
          <header class="flex flex-wrap items-center gap-4">
            <span class="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border border-border-strong bg-surface-2 text-xl font-bold">
              <Show when={u().avatar_url} fallback={`${u().first_name[0] ?? ""}${u().last_name[0] ?? ""}`.toUpperCase()}><img src={u().avatar_url!} alt="" class="h-full w-full object-cover" /></Show>
            </span>
            <div class="min-w-0 flex-1"><h1 class="truncate">{u().last_name} {u().first_name}</h1><div class="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted"><Badge tone="accent">{ROLE[u().role]}</Badge><span class="truncate">{u().email}</span></div></div>
            <Show when={u().role === "organizer"}><ButtonLink href="/organizer" icon="flag" variant="secondary">Кабинет организатора</ButtonLink></Show>
          </header>
          <OrganizerApplyCard />
          <Tabs label="Разделы кабинета" value={tab()} onChange={(v) => setSp({ tab: v }, { replace: true })}
            items={[
              { value: "registrations", label: "Мои заявки", icon: "calendar" }, { value: "stats", label: "Статистика", icon: "trophy" },
              { value: "favorites", label: "Избранное", icon: "heart" }, { value: "profile", label: "Профиль", icon: "user" },
              { value: "notifications", label: "Уведомления", icon: "bell" }, { value: "security", label: "Безопасность", icon: "lock" },
            ]}
            panels={{ registrations: () => <RegistrationsTab />, stats: () => <StatsTab />, favorites: () => <FavoritesTab />, profile: () => <ProfileTab />, notifications: () => <NotificationsTab />, security: () => <SecurityTab /> }}
            fallback={() => <Skeleton lines={5} />} />
        </div>
      )}
    </Show>
  );
}
