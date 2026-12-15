import { beforeEach, describe, expect, it, vi } from "vitest";
import ImportDropZone from "@locations/web/components/explorer/ImportDropZone";
import { renderWithProviders, screen, userEvent } from "@tests/helpers/render";

const importer = vi.hoisted(() => ({ prepareImport: vi.fn(), runImport: vi.fn() }));
vi.mock("@locations/web/lib/import/browser-import", () => importer);

const file = (name: string) => new File(["{}"], name, { type: "application/json" });
const picker = () => screen.getByTitle<HTMLInputElement>(/Choose a Google Timeline JSON/);
const prepared = {
  gps: false,
  preview: {
    chosenPath: "Timeline.json", candidates: [], visitCount: 3, activityCount: 2, dateMin: "2024-01-01", dateMax: "2024-01-02",
    newDays: 2, overlappingDays: 0, existingDays: 0, overlappingSample: [], timezoneWarning: { warn: false },
  },
};

describe("ImportDropZone errors", () => {
  beforeEach(() => {
    importer.prepareImport.mockReset();
    importer.runImport.mockReset();
  });

  it("says why a file could not be read, and lets you pick another", async () => {
    importer.prepareImport.mockRejectedValueOnce(new Error("This is not a Timeline file.")).mockResolvedValueOnce(prepared);
    renderWithProviders(<ImportDropZone />);
    await userEvent.upload(picker(), file("notes.json"));
    expect(await screen.findByRole("alert")).toHaveTextContent("This is not a Timeline file.");
    expect(screen.getByRole("button", { name: "Choose file" })).toBeEnabled();

    await userEvent.upload(picker(), file("Timeline.json"));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("3 visits, 2 journeys (2024-01-01 to 2024-01-02)");
    expect(screen.queryByText("This is not a Timeline file.")).not.toBeInTheDocument();
  });

  it("refuses several Timeline files without reading them", async () => {
    renderWithProviders(<ImportDropZone />);
    await userEvent.upload(picker(), [file("a.json"), file("b.json")]);
    expect(screen.getByRole("alert")).toHaveTextContent("Choose one Timeline file at a time");
    expect(importer.prepareImport).not.toHaveBeenCalled();
  });

  it("keeps the preview open when the import itself fails", async () => {
    importer.prepareImport.mockResolvedValue(prepared);
    importer.runImport.mockRejectedValue(new Error("The upload stopped."));
    const onCompleted = vi.fn();
    renderWithProviders(<ImportDropZone onCompleted={onCompleted} />);
    await userEvent.upload(picker(), file("Timeline.json"));
    await userEvent.click(await screen.findByRole("button", { name: "Import Timeline" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The upload stopped.");
    expect(screen.getByRole("button", { name: "Import Timeline" })).toBeEnabled();
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it("explains why it is switched off", () => {
    renderWithProviders(<ImportDropZone disabledReason="The demo is read-only." />);
    expect(screen.getByText("The demo is read-only.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose file" })).toBeDisabled();
  });
});
