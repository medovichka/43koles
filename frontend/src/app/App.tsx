import { QueryClientProvider } from "@tanstack/solid-query";
import { Route, Router } from "@solidjs/router";
import { onMount, type Component } from "solid-js";
import { queryClient } from "../shared/api/query-client";
import { initSession } from "../shared/api/session";
import { applyTheme, theme } from "./theme";
import { GuestOnly, guard } from "./guards";
import { Shell } from "./layout/Shell";
import { pages } from "./routes";

const guestOnly = (Page: Component) => () => (<GuestOnly><Page /></GuestOnly>);

export default function App() {
  onMount(() => {
    applyTheme(theme());
    void initSession();                 // тихое восстановление сессии по refresh-cookie
  });
  return (
    <QueryClientProvider client={queryClient}>
      <Router root={Shell}>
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
