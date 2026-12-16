import { LogoutButton } from "@/components/auth/logout-button";
import { PrimaryNav } from "@/components/navigation/primary-nav";
import { Wordmark } from "@/components/ui/wordmark";
import { NewPostButton } from "./new-post-button";
import { ProfileChip } from "./profile-chip";

export function Sidebar() {
  return (
    <header className="sticky top-6 hidden h-[calc(100dvh-3rem)] w-18 shrink-0 flex-col justify-between sm:flex lg:w-60 short:top-3 short:h-[calc(100dvh-1.5rem)] short:py-1 max-lg:short:overflow-y-auto">
      <div className="flex flex-col items-center gap-9 lg:items-stretch short:gap-2">
        <Wordmark compactOnTablet />
        <PrimaryNav />
      </div>

      <div className="flex flex-col items-center gap-4 lg:items-stretch short:gap-2">
        <NewPostButton placement="sidebar" />
        <div className="flex flex-wrap items-center justify-center gap-1 lg:justify-start">
          <ProfileChip />
          <LogoutButton variant="icon" />
        </div>
      </div>
    </header>
  );
}
