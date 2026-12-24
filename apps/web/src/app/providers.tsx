'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

export function Providers({ children }: { children: ReactNode }) {
  // Created once per mount, so a re-render keeps the loaded data.
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // 'always': offline, a request fails and says so instead of waiting for a connection.
          queries: {
            networkMode: 'always',
            retry: false,
            refetchOnWindowFocus: false,
            refetchOnReconnect: false,
          },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
