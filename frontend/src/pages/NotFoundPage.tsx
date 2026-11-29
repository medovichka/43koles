import { usePageTitle } from "../app/title";
import { ButtonLink } from "../shared/ui/button";
import { EmptyState } from "../shared/ui/display";

export default function NotFoundPage() {
  usePageTitle("Страница не найдена");
  return (
    <div class="mx-auto max-w-xl px-4 py-16">
      <EmptyState icon="map-pin" title="Здесь ничего нет" description="Страница не найдена или была перемещена. Проверьте адрес или вернитесь к календарю событий."
        action={<ButtonLink href="/" variant="primary" icon="calendar">К календарю</ButtonLink>} />
    </div>
  );
}
