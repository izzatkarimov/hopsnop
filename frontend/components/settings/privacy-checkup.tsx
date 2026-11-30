import { Button } from "@/components/ui/button";
import { IconCheckCircleFilled, IconShieldCheck } from "@/components/ui/icons";
import { RowIcon } from "./settings-row";

const SUMMARY = ["Two steps to go", "You're almost there", "All done"];

type PrivacyCheckupProps = {
  twoFactorOn: boolean;
  otherSessions: number;
  onReviewSessions: () => void;
  onSetUpTwoFactor: () => void;
};

/** In the right panel, from what the page has loaded; nothing is guessed. */
export function PrivacyCheckup({
  twoFactorOn,
  otherSessions,
  onReviewSessions,
  onSetUpTwoFactor,
}: PrivacyCheckupProps) {
  const steps = [
    {
      done: twoFactorOn,
      text: twoFactorOn ? "Two-factor login is on" : "Turn on two-factor login",
    },
    {
      done: otherSessions === 0,
      text:
        otherSessions === 0
          ? "Only this browser is logged in"
          : `Review ${otherSessions} other ${otherSessions === 1 ? "session" : "sessions"}`,
    },
  ];
  const done = steps.filter((step) => step.done).length;

  return (
    <section
      aria-labelledby="privacy-checkup"
      className="relative flex flex-col gap-4 overflow-clip rounded-tile surface-shell p-4"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 glow-success" />
      <div className="relative flex items-center gap-3">
        <RowIcon icon={<IconShieldCheck />} tone="success" />
        <div className="flex min-w-0 flex-col">
          <h2 id="privacy-checkup" className="text-body font-semibold text-primary">
            Privacy checkup
          </h2>
          <p className="text-meta text-muted">{SUMMARY[done]}</p>
        </div>
      </div>

      <div className="relative flex flex-col gap-2">
        <p className="flex items-center justify-between text-meta">
          <span className="text-secondary">Steps done</span>
          <span className="font-semibold text-success">
            {done} of {steps.length}
          </span>
        </p>
        <div aria-hidden="true" className="flex gap-2">
          {steps.map((step, index) => (
            <span
              key={step.text}
              className={`h-2 flex-1 rounded-full ${
                index < done ? "bg-success shadow-[0_0_8px] shadow-success/48" : "bg-edge/8"
              }`}
            />
          ))}
        </div>
      </div>

      <ul className="relative flex flex-col gap-3">
        {steps.map((step) => (
          <li key={step.text} className="flex items-center gap-2 text-meta">
            {step.done ? (
              <IconCheckCircleFilled className="shrink-0 text-success" />
            ) : (
              <span
                aria-hidden="true"
                className="size-5 shrink-0 rounded-full inset-ring-2 inset-ring-edge/24"
              />
            )}
            <span className={step.done ? "text-secondary" : "font-semibold text-primary"}>
              <span className="sr-only">{step.done ? "Done: " : "To do: "}</span>
              {step.text}
            </span>
          </li>
        ))}
      </ul>

      {otherSessions > 0 ? (
        <Button onClick={onReviewSessions} className="relative">
          Review sessions
        </Button>
      ) : (
        !twoFactorOn && (
          <Button aria-haspopup="dialog" onClick={onSetUpTwoFactor} className="relative">
            Set up two-factor
          </Button>
        )
      )}
    </section>
  );
}
