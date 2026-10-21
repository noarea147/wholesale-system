import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

const control =
  "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-100 aria-[invalid=true]:border-red-400";

interface FieldProps {
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
}

/** Label, control, hint and error, wired together for screen readers. */
export function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children({ id, "aria-invalid": Boolean(error), ...(describedBy ? { "aria-describedby": describedBy } : {}) })}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type Labelled = { label: ReactNode; error?: string; hint?: ReactNode };

export function TextField({ label, error, hint, className = "", ...props }: InputHTMLAttributes<HTMLInputElement> & Labelled) {
  return <Field label={label} error={error} hint={hint}>{(a11y) => <input className={`${control} ${className}`} {...a11y} {...props} />}</Field>;
}

export function TextArea({ label, error, hint, className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & Labelled) {
  return <Field label={label} error={error} hint={hint}>{(a11y) => <textarea className={`${control} min-h-24 ${className}`} {...a11y} {...props} />}</Field>;
}

export function SelectField({ label, error, hint, className = "", children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & Labelled) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(a11y) => (
        <select className={`${control} ${className}`} {...a11y} {...props}>
          {children}
        </select>
      )}
    </Field>
  );
}

export function Checkbox({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 rounded border-slate-300 text-brand-600" {...props} />
      <span>
        <span className="font-medium text-slate-800">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}

export const inputClass = control;
/** For selects next to buttons (page headers, table rows): as wide as their content. */
export const compactInputClass = control.replace("block w-full", "inline-block w-auto");
