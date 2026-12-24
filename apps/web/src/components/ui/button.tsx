// From shadcn/ui, trimmed to the variants in use.
import type { ComponentProps } from 'react';

const VARIANTS = {
  default: 'bg-primary text-primary-foreground hover:bg-primary/90',
  outline: 'border border-input bg-background hover:bg-accent',
};

type Props = ComponentProps<'button'> & { variant?: keyof typeof VARIANTS };

export function Button({ variant = 'default', className = '', ...props }: Props) {
  return (
    <button
      type="button"
      className={`min-h-11 rounded-md px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}
