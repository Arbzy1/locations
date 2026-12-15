import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { ErrorBoundary } from "@locations/web/components/ui/ErrorBoundary";
import { renderWithProviders, screen, userEvent } from "@tests/helpers/render";

const report = vi.hoisted(() => vi.fn());
vi.mock("@locations/web/lib/error-reports", () => ({ reportClientError: report }));

let broken = true;
function Broken() {
  if (broken) throw new Error("boom");
  return <p>Recovered</p>;
}

/** The same wiring as App.tsx: the boundary sits inside the router and resets on the path. */
function App() {
  const { pathname } = useLocation();
  return (
    <>
      <Link to="/fine">Go elsewhere</Link>
      <ErrorBoundary resetKey={pathname} title="This page encountered an error.">
        <Routes>
          <Route path="/broken" element={<Broken />} />
          <Route path="/fine" element={<p>A working page</p>} />
        </Routes>
      </ErrorBoundary>
    </>
  );
}

describe("ErrorBoundary", () => {
  beforeEach(() => {
    broken = true;
    report.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows the fallback and reports the error", () => {
    renderWithProviders(<App />, { route: "/broken" });
    expect(screen.getByRole("alert")).toHaveTextContent("This page encountered an error.");
    expect(screen.getByRole("button", { name: "Reload page" })).toBeEnabled();
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: "boom" }));
  });

  it("clears the fallback when you go to another page", async () => {
    renderWithProviders(<App />, { route: "/broken" });
    await userEvent.click(screen.getByRole("link", { name: "Go elsewhere" }));
    expect(screen.getByText("A working page")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders the page again on Try again", async () => {
    renderWithProviders(<App />, { route: "/broken" });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("alert"), "still broken").toBeInTheDocument();

    broken = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Recovered")).toBeInTheDocument();
  });
});
