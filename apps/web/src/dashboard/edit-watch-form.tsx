'use client';

import { watchPatchSchema, type Watch, type WatchPatch } from '@job-alerts/shared';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Field } from '../components/field.tsx';
import { Button } from '../components/ui/button.tsx';
import { keywordsError, parseKeywords } from './keywords.ts';

type Props = {
  watch: Watch;
  busy: boolean;
  describedBy: string;
  onSave: (patch: WatchPatch) => Promise<void>;
  onCancel: () => void;
};

/** Changes a watch's keywords. The typed text is read once, so no reload resets it. */
export function EditWatchForm({ watch, busy, describedBy, onSave, onCancel }: Props) {
  const { register, handleSubmit, setError, clearErrors, setFocus, formState } = useForm({
    defaultValues: { include: watch.include.join(', '), exclude: watch.exclude.join(', ') },
  });
  const { errors } = formState;
  useEffect(() => setFocus('include'), [setFocus]);

  const save = handleSubmit(async ({ include, exclude }) => {
    clearErrors();
    const parsed = watchPatchSchema.safeParse({
      include: parseKeywords(include),
      exclude: parseKeywords(exclude),
    });
    if (parsed.success) return onSave(parsed.data);
    let shouldFocus = true;
    for (const field of ['include', 'exclude'] as const) {
      const issues = parsed.error.issues.filter((issue) => issue.path[0] === field);
      if (issues.length === 0) continue;
      setError(field, { message: keywordsError(issues) }, { shouldFocus });
      shouldFocus = false;
    }
  });

  return (
    <form
      method="post"
      noValidate
      className="mt-3 space-y-3"
      onSubmit={(event) => {
        if (busy) event.preventDefault();
        else void save(event);
      }}
    >
      <p className="text-sm">To watch a different address, add a new watch.</p>
      <Field label="Include keywords" error={errors.include?.message} {...register('include')} />
      <Field label="Exclude keywords" error={errors.exclude?.message} {...register('exclude')} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" aria-disabled={busy} aria-describedby={describedBy}>
          Save
        </Button>
        <Button
          variant="outline"
          aria-disabled={busy}
          aria-describedby={describedBy}
          onClick={() => {
            if (!busy) onCancel();
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
