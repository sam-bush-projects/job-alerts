'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { deleteAccount, isSignedOut } from '../api-client.ts';
import { Button } from '../components/ui/button.tsx';

export function DeleteAccount() {
  const client = useQueryClient();
  const router = useRouter();
  const question = useId();
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // Set at once, so that a second press before the next render is ignored too.
  const inFlight = useRef(false);
  const { mutate, reset, isPending, error } = useMutation({
    mutationFn: deleteAccount,
    onSuccess: () => {
      client.clear();
      router.push('/sign-in');
    },
    // Released only on failure: after a success there is no account left to delete.
    onError: () => {
      inFlight.current = false;
    },
  });

  return (
    <div>
      <Button
        ref={trigger}
        variant="outline"
        aria-disabled={isPending}
        onClick={() => {
          if (inFlight.current) return;
          reset();
          setAsking(true);
        }}
      >
        Delete account
      </Button>
      {asking && (
        <div role="group" aria-labelledby={question} className="mt-3 space-y-2">
          <p id={question}>
            Delete your account? Your watches and their history are deleted too. This can’t be
            undone.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              aria-disabled={isPending}
              onClick={() => {
                if (inFlight.current) return;
                inFlight.current = true;
                mutate();
              }}
            >
              Yes, delete account
            </Button>
            <Button
              autoFocus
              variant="outline"
              aria-disabled={isPending}
              onClick={() => {
                if (inFlight.current) return;
                reset();
                setAsking(false);
                trigger.current?.focus();
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {/* A 401 is on its way to /sign-in (see providers.tsx). */}
      {error && !isSignedOut(error) && (
        <p role="alert" className="mt-2 text-red-700">
          We couldn’t delete your account. Try again.
        </p>
      )}
    </div>
  );
}
