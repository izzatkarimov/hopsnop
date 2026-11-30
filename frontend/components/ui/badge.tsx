import type { ReactNode } from "react";

/* Full class names are listed so Tailwind can detect them. */
const tones = {
  success: "bg-success/16 text-success",
  ink: "bg-ink/16 text-ink",
  neutral: "bg-edge/8 text-secondary",
};

type BadgeProps = {
  tone: keyof typeof tones;
  /** Leading, decorative; 12px. */
  icon?: ReactNode;
  children: ReactNode;
};

export function Badge({ tone, icon, children }: BadgeProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-meta font-semibold ${tones[tone]}`}
    >
      {icon}
      {children}
    </span>
  );
}
