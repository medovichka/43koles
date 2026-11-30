import { QueryClientProvider } from "@tanstack/solid-query";
import { Route, Router, useCurrentMatches, useParams } from "@solidjs/router";
import { For, createEffect, createMemo, createSignal, onMount, type Component } from "solid-js";
import { queryClient } from "../shared/api/query-client";
import { initSession } from "../shared/api/session";
import { applyTheme, theme } from "./theme";
import { GuestOnly, guard } from "./guards";
import { Shell } from "./layout/Shell";
import { pages } from "./routes";

const guestOnly = (Page: Component) => () => (<GuestOnly><Page /></GuestOnly>);

interface Tab { key: string; Page: Component }

/**
 * Слои страниц (не путать с View Transitions): каждая открытая страница остаётся в DOM со своими данными
 * и отрисовкой, а не размонтируется при переходе. Активный слой — первый; лишние отбрасываются (MAX_TABS),
 * чтобы не копить DOM.
 */
const MAX_TABS = 4;

function RouterRoot() {
  const matches = useCurrentMatches();
  const params = useParams();
  const [tabs, setTabs] = createSignal<Tab[]>([]);
  const route = createMemo(() => matches()[matches().length - 1]);
  const key = createMemo(() => (route() ? route()!.route.originalPath + "|" + Object.values(params).join("/") : ""));
  createEffect(() => {
    const k = key();
    const Page = (route()?.route as { component?: Component } | undefined)?.component;
    if (!k || !Page) return;
    setTabs((prev) => {
      if (prev.at(0)?.key === k) return prev;
      // Возврат на ранее открытую страницу — без пересоздания: берём уже смонтированный слой
      // (со своим состоянием и прокруткой) и поднимаем его наверх.
      const existing = prev.find((t) => t.key === k);
      if (existing) return [existing, ...prev.filter((t) => t.key !== k)];
      const kept = prev.slice(0, MAX_TABS - 1);
      return [{ key: k, Page }, ...kept];
    });
  });
  return (
    <Shell>
      <For each={tabs()}>
        {(tab, i) => (
          /* Скрытый слой выключен из порядка Tab и Accessibility Tree через `inert` на обёртке:
              сама страница занимает позиционный слот Solid, поэтому обёртку не трогаем. */
          <div class="page-layer" data-active={i() === 0 ? "" : undefined}>
            <div data-page-body inert={i() !== 0}>
              <tab.Page />
            </div>
          </div>
        )}
      </For>
    </Shell>
  );
}

export default function App() {
  onMount(() => {
    applyTheme(theme());
    void initSession();                 // тихое восстановление сессии по refresh-cookie
  });
  return (
    <QueryClientProvider client={queryClient}>
      <Router root={RouterRoot}>
        <Route path="/" component={pages.home} />
        <Route path="/archive" component={pages.archive} />
        <Route path="/events/:slug" component={pages.event} />
        <Route path="/auth/login" component={guestOnly(pages.login)} />
        <Route path="/auth/register" component={guestOnly(pages.register)} />
        <Route path="/auth/verify-email" component={pages.verifyEmail} />
        <Route path="/auth/forgot-password" component={guestOnly(pages.forgot)} />
        <Route path="/auth/reset-password" component={pages.reset} />
        <Route path="/me" component={guard("athlete", pages.me)} />
        <Route path="/organizer" component={guard("organizer", pages.organizer)} />
        <Route path="/organizer/events/new" component={guard("organizer", pages.organizerEvent)} />
        <Route path="/organizer/events/:id" component={guard("athlete", pages.organizerEvent)} />
        <Route path="/organizer/events/:id/route" component={guard("organizer", pages.routeEditor)} />
        <Route path="/admin" component={guard("admin", pages.admin)} />
        <Route path="*404" component={pages.notFound} />
      </Router>
    </QueryClientProvider>
  );
}
