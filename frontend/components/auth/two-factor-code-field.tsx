import type { Ref } from "react";
import { Field } from "@/components/ui/field";

type TwoFactorCodeFieldProps = {
  name: string;
  value: string;
  error?: string | null;
  onChange: (value: string) => void;
  ref?: Ref<HTMLInputElement>;
};

export function TwoFactorCodeField({ name, value, error, onChange, ref }: TwoFactorCodeFieldProps) {
  return (
    // A numeric keypad couldn't type a recovery code, so there is no inputMode.
    <Field
      ref={ref}
      label="Code"
      name={name}
      appearance="code"
      hint="Can't use the app? Enter one of your recovery codes instead."
      value={value}
      error={error}
      onChange={(event) => onChange(event.target.value)}
      autoComplete="one-time-code"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      required
    />
  );
}
