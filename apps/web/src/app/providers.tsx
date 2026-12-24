'use client';

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  type Query,
} from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { isSignedOut } from '../api-client.ts';

export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  // Created once per mount, so a re-render keeps the loaded data.
  const [client] = useState(() => {
    // The one rule for a 401 on any query or mutation: drop the loaded data and sign in again.
    const onError = (error: Error, failed?: Query<unknown, unknown, unknown>) => {
      if (!isSignedOut(error)) return;
      // The failed query is emptied, not removed: the page still on screen would ask for a
      // removed one again, over and over, until /sign-in has opened.
      failed?.setState({ data: undefined, errorUpdateCount: 0 });
      client.removeQueries({ predicate: (query) => query !== failed });
      client.getMutationCache().clear();
      router.replace('/sign-in');
    };
    const client: QueryClient = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError: (error) => onError(error) }),
      defaultOptions: {
        // 'always': offline, a request fails and says so instead of waiting for a connection.
        queries: {
          networkMode: 'always',
          retry: false,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
        },
        mutations: { networkMode: 'always' },
      },
    });
    return client;
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
