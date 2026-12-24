'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { signOut } from '../api-client.ts';
import { Button } from '../components/ui/button.tsx';

export function SignOutButton() {
  const client = useQueryClient();
  const router = useRouter();
  const { mutate, isPending, isError } = useMutation({
    mutationFn: signOut,
    onSuccess: () => {
      client.clear();
      // push, not replace: Back opens `/` again, which loads with nothing kept.
      router.push('/sign-in');
    },
  });

  return (
    <div className="ml-auto flex flex-col items-end gap-2">
      <Button
        variant="outline"
        aria-disabled={isPending}
        onClick={() => {
          if (!isPending) mutate();
        }}
      >
        Sign out
      </Button>
      {isError && (
        <p role="alert" className="text-red-700">
          We couldn’t sign you out. Try again.
        </p>
      )}
    </div>
  );
}
