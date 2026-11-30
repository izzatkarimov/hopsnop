import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { IconChevron } from "@/components/ui/icons";

/* Full class names are listed so Tailwind can detect them. */

const bubbles = {
  default: "surface-raised text-secondary",
  success: "bg-success/14 text-success inset-ring inset-ring-success/24",
  danger: "bg-danger/14 text-danger inset-ring inset-ring-danger/24",
};

const rowClass =
  "relative flex w-full items-center gap-3 px-4 py-3 text-left data-divided:after:absolute data-divided:after:inset-x-4 data-divided:after:bottom-0 data-divided:after:h-px data-divided:after:bg-edge/6";

export function RowIcon({ icon, tone = "default" }: { icon: ReactNode; tone?: keyof typeof bubbles }) {
  return (
    <span
      aria-hidden="true"
      className={`flex size-11 shrink-0 items-center justify-center rounded-full ${bubbles[tone]}`}
    >
      {icon}
    </span>
  );
}

type SettingsRowProps = {
  icon: ReactNode;
  tone?: keyof typeof bubbles;
  title: ReactNode;
  badge?: ReactNode;
  detail?: ReactNode;
  /** On the right, e.g. a button. */
  action?: ReactNode;
  /** The whole row is then a button that opens a dialog. */
  onOpen?: () => void;
  /** A hairline under it. */
  divided?: boolean;
};

export function SettingsRow({
  icon,
  tone,
  title,
  badge,
  detail,
  action,
  onOpen,
  divided,
}: SettingsRowProps) {
  const content = (
    <>
      <RowIcon icon={icon} tone={tone} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-x-2">
          <span className="text-body font-semibold text-primary">{title}</span>
          {badge && " "}
          {badge}
        </span>
        {detail && " "}
        {detail && <span className="text-meta text-secondary wrap-break-word">{detail}</span>}
      </span>
    </>
  );

  if (onOpen) {
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onOpen}
        data-divided={divided || undefined}
        className={`${rowClass} rounded-field focus-ring hover:bg-edge/4`}
      >
        {content}
        <IconChevron className="shrink-0 text-muted" />
      </button>
    );
  }
  return (
    <div data-divided={divided || undefined} className={rowClass}>
      {content}
      {action}
    </div>
  );
}

export function SettingsRowSkeleton() {
  return (
    <div aria-hidden="true" className={`${rowClass} motion-safe:animate-pulse`}>
      <span className="size-11 shrink-0 rounded-full bg-edge/6" />
      <span className="flex flex-1 flex-col gap-2">
        <span className="h-3 w-1/3 rounded-full bg-edge/6" />
        <span className="h-3 w-1/2 rounded-full bg-edge/6" />
      </span>
    </div>
  );
}

type SettingsCardProps = {
  id: string;
  title: string;
  hint?: string;
  danger?: boolean;
  /** Between the heading and the rows. */
  notice?: ReactNode;
  children: ReactNode;
};

export function SettingsCard({ id, title, hint, danger, notice, children }: SettingsCardProps) {
  return (
    <Card surface="shell" as="section" aria-labelledby={id}>
      <div className="flex flex-col px-2 pt-2">
        <h2 id={id} className={`text-body font-semibold ${danger ? "text-danger" : "text-primary"}`}>
          {title}
        </h2>
        {hint && <p className="text-meta text-muted">{hint}</p>}
      </div>
      {notice}
      {danger ? (
        <div className="rounded-tile bg-tile bg-linear-to-b from-danger/6 to-danger/6 py-1 inset-ring inset-ring-danger/20">
          {children}
        </div>
      ) : (
        <Card className="py-1">{children}</Card>
      )}
    </Card>
  );
}
