import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { GapsPage, MonthPage, OnThisDayPage, WeekPage } from "@locations/web/components/catalog/TimePages";
import DayTripsView from "@locations/web/components/explorer/DayTripsView";
import OnThisDayCard from "@locations/web/components/explorer/OnThisDayCard";
import YearReviewView from "@locations/web/components/explorer/YearReviewView";
import { renderWithProviders, screen, userEvent } from "@tests/helpers/render";

// Signed in, so the hooks really ask for data.
vi.mock("@locations/web/lib/auth", () => ({
  useSession: () => ({ data: { user: { id: "test-user" } }, isPending: false, error: null }),
}));
vi.mock("@locations/web/components/explorer/Map", () => ({ default: () => <div data-testid="map" /> }));

vi.mock("@locations/web/hooks/useAreaStats", () => ({ useAreaStats: () => ({ stats: undefined }) }));

/** Answers by path; anything not listed is an empty list. */
let replies: Record<string, unknown>;
const FAIL = Symbol("fail");
const HANG = Symbol("hang");

beforeEach(() => {
  replies = {};
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string) => {
      const path = String(input).split("?")[0];
      const reply = path in replies ? replies[path] : [];
      if (reply === HANG) return new Promise<Response>(() => {});
      return Promise.resolve(reply === FAIL ? new Response("{}", { status: 500 }) : Response.json(reply));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const at = (route: string, path: string, element: React.ReactElement) =>
  renderWithProviders(
    <Routes>
      <Route path={path} element={element} />
    </Routes>,
    { route },
  );

const VIEWS = [
  {
    name: "month",
    show: () => at("/month/2024-03", "/month/:ym", <MonthPage />),
    api: "/api/days",
    error: "Your days did not load.",
  },
  {
    name: "month heatmap",
    show: () => at("/month/2024-03", "/month/:ym", <MonthPage />),
    api: "/api/heatmap",
    error: "This month's heatmap did not load.",
  },
  {
    name: "week",
    show: () => at("/week/2024-03-04", "/week/:date", <WeekPage />),
    api: "/api/days",
    error: "Your days did not load.",
  },
  {
    name: "gaps",
    show: () => at("/gaps", "/gaps", <GapsPage />),
    api: "/api/days",
    error: "Your days did not load.",
    empty: "No gaps between the first and last imported day.",
  },
  {
    name: "on this day",
    show: () => at("/on-this-day", "/on-this-day", <OnThisDayPage />),
    api: "/api/on-this-day",
    error: "This date did not load.",
    empty: "No imported days for this date.",
    none: { years: [] },
  },
  {
    name: "on this day card",
    show: () => at("/", "/", <OnThisDayCard />),
    api: "/api/on-this-day",
    error: "Earlier years did not load.",
    none: { years: [] },
  },
  {
    name: "trips",
    show: () => at("/trips", "/trips", <DayTripsView onSelectDate={() => {}} />),
    api: "/api/analytics/day-trips",
    error: "Your trips did not load.",
    empty: "No day trips yet.",
  },
  {
    name: "year review",
    show: () => at("/review/2024", "/review/:year", <YearReviewView />),
    api: "/api/analytics/year-in-review",
    error: "This year's review did not load.",
    empty: "No review for this year yet.",
  },
  {
    name: "year review without its list of years",
    show: () => at("/review", "/review", <YearReviewView />),
    api: "/api/analytics/yearly",
    error: "This year's review did not load.",
  },
];

describe("views say when a request failed", () => {
  it.each(VIEWS)("$name: error, then retry recovers", async ({ show, api, error, empty, none = [] }) => {
    replies[api] = FAIL;
    show();
    expect(await screen.findByText(error)).toBeInTheDocument();
    if (empty) expect(screen.queryByText(empty)).not.toBeInTheDocument();

    replies[api] = none;
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(screen.queryByText(error)).not.toBeInTheDocument());
    if (empty) expect(await screen.findByText(empty)).toBeInTheDocument();
  });

  it.each(VIEWS.filter((v) => v.empty))("$name: waiting is not shown as empty", async ({ show, api, error, empty }) => {
    replies[api] = HANG;
    const { container } = show();
    await vi.waitFor(() => expect(container.querySelector('[aria-busy="true"]')).not.toBeNull());
    expect(screen.queryByText(empty!)).not.toBeInTheDocument();
    expect(screen.queryByText(error)).not.toBeInTheDocument();
  });
});
