/**
 * jsdom setup for the Vitest `web-dom` project.
 * Loads Testing Library matchers and stubs browser APIs components expect.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Without Vitest globals, Testing Library does not unmount between tests by itself.
afterEach(cleanup);

Object.defineProperty(window, "matchMedia", {
  writable: true,
  configurable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// UnitsProvider reads the session; keep unsigned-in so /api/me is never fetched.
vi.mock("@locations/web/lib/auth", () => ({
  useSession: () => ({ data: null, isPending: false, error: null }),
  signIn: {},
  signOut: vi.fn(),
  signUp: {},
  authClient: {},
  continueWithGoogle: vi.fn(),
}));
