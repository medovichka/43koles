import { useSearchParams } from "@solidjs/router";
import { Show } from "solid-js";
import { usePageTitle } from "../app/title";
import { user } from "../shared/api/session";
import { Skeleton, ROLE_LABEL } from "../shared/ui/display";
import { ButtonLink } from "../shared/ui/button";
import { Tabs } from "../shared/ui/overlays";
import { FavoritesTab } from "../features/profile/FavoritesTab";
import { NotificationsTab } from "../features/profile/NotificationsTab";
import { OrganizerApplyCard } from "../features/profile/OrganizerApplyCard";
import { ProfileTab } from "../features/profile/ProfileTab";
import { RegistrationsTab } from "../features/profile/RegistrationsTab";
import { SecurityTab } from "../features/profile/SecurityTab";
import { StatsTab } from "../features/profile/StatsTab";
import { useStatsQuery } from "../features/profile/api";
import { formatKm, formatMeters } from "../shared/lib/format";
import { StatTile } from "../shared/ui/layout";

export default function MePage() {
  usePageTitle("Личный кабинет");
  const [sp, setSp] = useSearchParams();
  const tab = () => { const t = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab; return t ?? "registrations"; };
  const stats = useStatsQuery(() => null);   // общий кэш с вкладкой «Статистика»
  return (
    <Show when={user()}>
      {(u) => (
        <div class="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5 md:py-8">
          {/* Шапка профиля: кто я + главные цифры сезона, чтобы кабинет не начинался с голого списка */}
          {/* Шапка профиля: имя и роль, цифры сезона строкой протокола (только если есть старты) */}
          <header class="flex flex-col gap-5">
            <div class="flex flex-wrap items-center gap-4 border-b border-fg pb-4">
              <span class="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border-strong/60 bg-surface-2 text-lg font-semibold">
                <Show when={u().avatar_url} fallback={`${u().first_name[0] ?? ""}${u().last_name[0] ?? ""}`.toUpperCase()}><img src={u().avatar_url!} alt="" class="h-full w-full object-cover" /></Show>
              </span>
              <div class="min-w-0 flex-1">
                <h1 class="truncate">{u().first_name} {u().last_name}</h1>
                <p class="mt-1 text-sm text-muted">{ROLE_LABEL[u().role]}</p>
              </div>
              <Show when={u().role === "organizer"}><ButtonLink href="/organizer" icon="flag" variant="primary" class="w-full sm:w-auto">Кабинет организатора</ButtonLink></Show>
            </div>
            <Show when={stats.data && stats.data.totals.starts > 0}>
              <div class="grid grid-cols-3 gap-4">
                <StatTile label="Стартов" value={String(stats.data!.totals.starts)} hint={`финишей ${stats.data!.totals.finishes}`} />
                <StatTile label="Километров" value={formatKm(stats.data!.totals.total_km, 0).replace(" км", "")} />
                <StatTile label="Набор, м" value={formatMeters(stats.data!.totals.total_ascent_m).replace(" м", "")} />
              </div>
            </Show>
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
