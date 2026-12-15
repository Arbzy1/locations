/**
 * Shared React Testing Library render for apps/web components.
 * Wraps the tree in QueryClient, MemoryRouter, ThemeProvider, and UnitsProvider.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "@locations/web/lib/theme";
import { UnitsProvider } from "@locations/web/lib/units";

export type RenderWithProvidersOptions = Omit<RenderOptions, "wrapper"> & {
  /** First history entry for MemoryRouter (default `/`). */
  route?: string;
  /** Full MemoryRouter initialEntries; overrides `route` when set. */
  initialEntries?: string[];
};

export function renderWithProviders(
  ui: ReactElement,
  {
    route = "/",
    initialEntries,
    ...renderOptions
  }: RenderWithProvidersOptions = {},
) {
  const entries = initialEntries ?? [route];
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={entries}>
          <ThemeProvider>
            <UnitsProvider>{children}</UnitsProvider>
          </ThemeProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  return {
    ...render(ui, { wrapper: Wrapper, ...renderOptions }),
    queryClient,
  };
}

export { userEvent } from "@testing-library/user-event";
export * from "@testing-library/react";
