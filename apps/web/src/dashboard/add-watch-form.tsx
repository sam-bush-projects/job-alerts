'use client';

import { newWatchSchema } from '@job-alerts/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { addWatch, ApiError, isSignedOut } from '../api-client.ts';
import { Field } from '../components/field.tsx';
import { Button } from '../components/ui/button.tsx';
import { keywordsError, parseKeywords } from './keywords.ts';
import { applyToList } from './watch-list.ts';

const FIELDS = ['url', 'include', 'exclude'] as const;

type Issue = { code: string; path: PropertyKey[]; params?: Record<string, unknown> | undefined };

function urlError(issues: Issue[]) {
  if (issues.some((issue) => issue.code === 'too_big')) return 'This address is too long.';
  // Only the schema's own checks failed: the address itself is well formed.
  if (issues.every((issue) => issue.code === 'custom')) {
    // A username is reported before a single job.
    return issues.every((issue) => issue.params?.reason === 'single-job')
      ? 'This link is for one job. Paste the link to the company’s job list.'
      : 'Leave out the username and password.';
  }
  return 'Enter a web address that starts with http:// or https://.';
}

export function AddWatchForm({ onResult }: { onResult: (message: string) => void }) {
  const client = useQueryClient();
  const { register, handleSubmit, setError, clearErrors, reset, formState } = useForm({
    defaultValues: { url: '', include: '', exclude: '' },
  });
  const { mutateAsync } = useMutation({ mutationFn: addWatch });
  const { errors, isSubmitting } = formState;

  const send = handleSubmit(async ({ url, include, exclude }) => {
    clearErrors();
    onResult('');
    const parsed = newWatchSchema.safeParse({
      url,
      include: parseKeywords(include),
      exclude: parseKeywords(exclude),
    });
    if (!parsed.success) {
      let shouldFocus = true;
      for (const field of FIELDS) {
        const issues = parsed.error.issues.filter((issue) => issue.path[0] === field);
        if (issues.length === 0) continue;
        const message = field === 'url' ? urlError(issues) : keywordsError(issues);
        setError(field, { message }, { shouldFocus });
        shouldFocus = false;
      }
      return;
    }
    try {
      const watch = await mutateAsync(parsed.data);
      await applyToList(client, (watches) => [watch, ...watches.filter((w) => w.id !== watch.id)]);
      reset();
      onResult(`Added ${watch.url}.`);
    } catch (error) {
      // A 401 is on its way to /sign-in (see providers.tsx).
      if (error instanceof Error && isSignedOut(error)) return;
      setError('root', {
        message:
          error instanceof ApiError && error.status === 409
            ? 'You can have at most 20 watches.'
            : 'The watch wasn’t added. Try again.',
      });
      // If only the answer got lost, the reload shows the watch before the user adds it twice.
      void client.invalidateQueries({ queryKey: ['watches'] });
    }
  });

  return (
    <form
      method="post"
      noValidate
      className="mb-6 space-y-3"
      onSubmit={(event) => {
        if (isSubmitting) event.preventDefault();
        else void send(event);
      }}
    >
      <h2 className="text-xl font-semibold">Add a watch</h2>
      <Field label="Careers page URL" type="url" error={errors.url?.message} {...register('url')} />
      <Field
        label="Include keywords"
        hint="Separate keywords with commas. Leave empty to match every job."
        error={errors.include?.message}
        {...register('include')}
      />
      <Field
        label="Exclude keywords"
        hint="Jobs with any of these are left out."
        error={errors.exclude?.message}
        {...register('exclude')}
      />
      <Button type="submit" aria-disabled={isSubmitting}>
        Add watch
      </Button>
      {errors.root && (
        <p role="alert" className="text-red-700">
          {errors.root.message}
        </p>
      )}
    </form>
  );
}
