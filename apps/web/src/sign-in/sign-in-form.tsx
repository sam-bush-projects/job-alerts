'use client';

import { SIGN_IN_LINK_TTL_MS, signInRequestSchema } from '@job-alerts/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError, requestSignInLink } from '../api-client.ts';
import { Button } from '../components/ui/button.tsx';
import { Input } from '../components/ui/input.tsx';

const focus = (element: HTMLElement | null) => element?.focus();

export function SignInForm() {
  const { register, handleSubmit, setError, clearErrors, reset, formState } = useForm({
    defaultValues: { email: '' },
  });
  // undefined: not sent yet. null: back for another address, so the field takes the focus.
  const [sentTo, setSentTo] = useState<string | null>();
  const { errors, isSubmitting } = formState;

  const send = handleSubmit(async (values) => {
    clearErrors();
    const parsed = signInRequestSchema.safeParse(values);
    if (!parsed.success) {
      setError('email', { message: 'Enter a valid email address.' }, { shouldFocus: true });
      return;
    }
    try {
      await requestSignInLink(parsed.data.email);
      setSentTo(parsed.data.email);
    } catch (error) {
      setError('root', {
        message:
          error instanceof ApiError && error.status === 429
            ? 'Too many sign-in attempts. Wait a minute and try again.'
            : 'We couldn’t send the link. Try again.',
      });
    }
  });

  if (sentTo)
    return (
      <div className="space-y-3">
        <h2 ref={focus} tabIndex={-1} className="text-xl font-semibold">
          Check your email
        </h2>
        <p className="break-words">
          We sent a sign-in link to {sentTo}. It works once and expires in{' '}
          {SIGN_IN_LINK_TTL_MS / 60_000} minutes.
        </p>
        <Button
          variant="outline"
          onClick={() => {
            reset();
            setSentTo(null);
          }}
        >
          Use another address
        </Button>
      </div>
    );
  return (
    <form
      method="post" // sent before the page's script runs, a GET would put the address in the URL
      noValidate
      className="space-y-3"
      onSubmit={(event) => {
        if (isSubmitting) event.preventDefault();
        else void send(event);
      }}
    >
      <label htmlFor="email" className="block font-medium">
        Email address
      </label>
      <Input
        id="email"
        type="email"
        autoComplete="email"
        autoFocus={sentTo === null}
        aria-invalid={!!errors.email}
        aria-describedby={errors.email ? 'email-error' : undefined}
        {...register('email')}
      />
      {errors.email && (
        <p id="email-error" className="text-red-700">
          {errors.email.message}
        </p>
      )}
      <Button type="submit" aria-disabled={isSubmitting}>
        Send sign-in link
      </Button>
      {errors.root && (
        <p role="alert" className="text-red-700">
          {errors.root.message}
        </p>
      )}
    </form>
  );
}
