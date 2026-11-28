import type { ComponentPropsWithoutRef } from "react";

type Props = Omit<ComponentPropsWithoutRef<"input">, "type" | "value" | "defaultValue" | "onChange"> & {
  value: number;
  onValueChange: (value: number) => void;
};

// valueAsNumber represents a cleared field as NaN. Keep it empty until the next digit.
export function NumberInput({ value, onValueChange, step, ...props }: Props) {
  const decimal = step === "any" || (step !== undefined && !Number.isInteger(Number(step)));
  return <input type="number" step={step} inputMode={decimal ? "decimal" : "numeric"} {...props}
    value={Number.isFinite(value) ? value : ""} onChange={event => onValueChange(event.currentTarget.valueAsNumber)} />;
}
