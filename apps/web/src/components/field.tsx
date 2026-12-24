import { useId, type ComponentProps } from 'react';
import { Input } from './ui/input.tsx';

type Props = ComponentProps<'input'> & { label: string; hint?: string; error: string | undefined };

/** A labelled input whose hint and error are read with it. */
export function Field({ label, hint, error, ...props }: Props) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-sm">
          {hint}
        </p>
      )}
      <Input
        id={id}
        aria-invalid={!!error}
        aria-describedby={describedBy || undefined}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
