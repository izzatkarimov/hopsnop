import { Card } from "@/components/ui/card";

export function ProfileSkeleton() {
  return (
    <Card surface="shell">
      <Card role="status" className="relative overflow-clip">
        <span className="sr-only">Loading profile…</span>
        <div aria-hidden="true" className="h-24 profile-cover" />
        <div aria-hidden="true" className="absolute top-12 left-4 rounded-full bg-tile p-1">
          <div className="size-22 rounded-full bg-edge/6 motion-safe:animate-pulse" />
        </div>
        <div
          aria-hidden="true"
          className="flex flex-col gap-4 px-4 pt-19 pb-5 motion-safe:animate-pulse"
        >
          <div className="h-5 w-2/5 rounded-full bg-edge/6" />
          <div className="h-3 w-1/4 rounded-full bg-edge/6" />
          <div className="h-3 w-full rounded-full bg-edge/6" />
          <div className="h-3 w-2/3 rounded-full bg-edge/6" />
        </div>
      </Card>
    </Card>
  );
}
