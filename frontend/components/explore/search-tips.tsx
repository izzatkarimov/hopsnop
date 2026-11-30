import { IconLock, IconPerson } from "@/components/ui/icons";

/** What a lookup can find, beside the page or, where there is no room, on it. */
export function SearchTips() {
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <span
        aria-hidden="true"
        className="inline-flex rounded-full bg-accent/24 p-3 text-ink inset-ring inset-ring-ink/16"
      >
        <IconPerson />
      </span>
      <h2 className="text-body font-semibold text-primary">Find your people</h2>
      <p className="text-meta text-secondary">
        Type someone&apos;s whole username, with or without the @.
      </p>
      <p className="flex w-full gap-2 rounded-chip bg-well p-3 text-meta text-secondary inset-ring inset-ring-edge/4">
        <IconLock size={16} className="shrink-0" />
        Accounts that aren&apos;t verified yet don&apos;t show up in search.
      </p>
    </div>
  );
}
