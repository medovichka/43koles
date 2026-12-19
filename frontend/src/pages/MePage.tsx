import { useSearchParams } from "@solidjs/router";
import { Show } from "solid-js";
import { usePageTitle } from "../app/title";
import { user } from "../shared/api/session";
import { Badge, Skeleton, ROLE_LABEL } from "../shared/ui/display";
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
          <header class="relative overflow-hidden rounded-3xl border border-border/70 bg-surface p-5 md:p-7">
            <div aria-hidden="true" class="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-accent/15 blur-3xl" />
            <div class="relative flex flex-wrap items-center gap-4 md:gap-5">
              <span class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-accent-soft text-xl font-extrabold text-accent md:h-20 md:w-20 md:text-2xl">
                <Show when={u().avatar_url} fallback={`${u().first_name[0] ?? ""}${u().last_name[0] ?? ""}`.toUpperCase()}><img src={u().avatar_url!} alt="" class="h-full w-full object-cover" /></Show>
              </span>
              <div class="min-w-0 flex-1">
                <h1 class="truncate">{u().first_name} {u().last_name}</h1>
                <div class="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted"><Badge tone="accent">{ROLE_LABEL[u().role]}</Badge><span class="truncate">{u().email}</span></div>
              </div>
              <div class="flex w-full flex-wrap gap-2 sm:w-auto">
                <Show when={u().role === "organizer"}><ButtonLink href="/organizer" icon="flag" variant="primary" class="flex-1 sm:flex-none">Кабинет организатора</ButtonLink></Show>
                <ButtonLink href="/me?tab=profile" icon="edit" variant="secondary" class="flex-1 sm:flex-none">Редактировать профиль</ButtonLink>
              </div>
            </div>
            <Show when={stats.data && stats.data.totals.starts > 0}>
              <div class="relative mt-5 grid grid-cols-3 gap-2 md:gap-3">
                <StatTile label="Стартов" icon="flag" value={String(stats.data!.totals.starts)} hint={`финишей: ${stats.data!.totals.finishes}`} />
                <StatTile label="Километров" icon="bike" value={formatKm(stats.data!.totals.total_km, 0).replace(" км", "")} />
                <StatTile label="Набор, м" icon="mountain" value={formatMeters(stats.data!.totals.total_ascent_m).replace(" м", "")} />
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
