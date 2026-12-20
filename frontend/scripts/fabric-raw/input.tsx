import * as React from "react";
import "./input.css";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export type FieldProps = React.HTMLAttributes<HTMLElement> & {
  /** "label" (the default) when it holds one control; "div" when its label points at the control with htmlFor. */
  as?: "label" | "div";
};

/**
 * A field: a label, the box, and an optional hint or error, stacked.
 *
 *   <Field>
 *     <FieldLabel>Email</FieldLabel>
 *     <Input type="email" placeholder="you@studio.com" />
 *     <FieldHint>We'll never share it.</FieldHint>
 *   </Field>
 */
export const Field = React.forwardRef<HTMLElement, FieldProps>(function Field({ as = "label", className, ...props }, ref) {
  const Comp = as as "div";
  return <Comp ref={ref as React.Ref<HTMLDivElement>} className={cx("fui fui-input field", className)} {...props} />;
});

/** The field's name. A <label> when given htmlFor, otherwise a <span> (inside a <Field>, which is the label). */
export function FieldLabel({ className, htmlFor, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return htmlFor !== undefined
    ? <label className={cx("field__label", className)} htmlFor={htmlFor} {...props} />
    : <span className={cx("field__label", className)} {...props} />;
}

/** A dim line under the box. */
export function FieldHint({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) {
  return <span className={cx("field__hint", className)} {...props} />;
}

/** What's wrong, in red. Pair it with aria-invalid="true" on the box. */
export function FieldError({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) {
  return <span className={cx("field__error", className)} {...props} />;
}

/** It worked, in green. */
export function FieldSuccess({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) {
  return <span className={cx("field__success", className)} {...props} />;
}

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

/**
 * Input. 36px tall; focus shows the ring, aria-invalid="true" turns it red,
 * disabled fades it.
 */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cx("fui fui-input input", className)} {...props} />;
});

/**
 * The box with an icon, a key hint or a button inside it: put an
 * <InputGroupInput /> in it, with an <svg className="icon"> before or a
 * <kbd> or a small <Button className="btn"> after. The box shows the ring
 * while its input has focus.
 */
export const InputGroup = React.forwardRef<HTMLSpanElement, React.HTMLAttributes<HTMLSpanElement>>(function InputGroup({ className, ...props }, ref) {
  return <span ref={ref} className={cx("fui fui-input input", className)} {...props} />;
});

/** The <input> inside an <InputGroup>. */
export const InputGroupInput = React.forwardRef<HTMLInputElement, InputProps>(function InputGroupInput({ className, ...props }, ref) {
  return <input ref={ref} className={cx("input__el", className)} {...props} />;
});

/**
 * Strength, 0…4: a point each for 8+ characters, 12+ characters, a mix of
 * capitals and lower case, and a number or symbol. The tip names the next
 * thing that would help.
 */
function strength(v: string) {
  const checks: [boolean, string][] = [
    [v.length >= 8, "Use at least 8 characters."],
    [v.length >= 12, "Longer is stronger: aim for 12 or more."],
    [/[a-z]/.test(v) && /[A-Z]/.test(v), "Mix in a capital letter."],
    [/[\d\W_]/.test(v), "Add a number or a symbol."],
  ];
  const score = v ? Math.max(1, checks.filter(c => c[0]).length) : 0; // anything typed is at least "Weak"
  const words = ["", "Weak.", "Fair.", "Good.", "Strong."];
  const tip = !v ? "At least 12 characters." : score === 4 ? "Nicely done." : checks.find(c => !c[0])![1];
  return { score, word: words[score], tip };
}

export type PasswordStrengthProps = React.HTMLAttributes<HTMLDivElement> & {
  /** The password to rate. */
  value: string;
};

/**
 * Password strength: four steps under the field that fill as the password
 * gets stronger, a word for where it is, and a tip for what would help.
 */
export function PasswordStrength({ value, className, ...props }: PasswordStrengthProps) {
  const { score, word, tip } = strength(value);
  return (
    <div className={cx("fui fui-input strength", className)} data-score={score} aria-live="polite" {...props}>
      <div className="strength__bar" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div className="strength__text"><span className="strength__word">{word}</span> <span className="strength__tip">{tip}</span></div>
    </div>
  );
}
