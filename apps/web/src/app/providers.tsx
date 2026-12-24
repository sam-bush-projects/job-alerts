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
      // A query the page still shows is emptied, not removed: the page would ask for a removed
      // one again, over and over, until /sign-in has opened.
      const shown = (query: Query) => query === failed || query.getObserversCount() > 0;
      // A reload still open would bring the data back.
      void client.cancelQueries({ predicate: (query) => query !== failed });
      for (const query of client.getQueryCache().findAll({ predicate: shown }))
        query.setState({ data: undefined, errorUpdateCount: 0 });
      client.removeQueries({ predicate: (query) => !shown(query) });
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
