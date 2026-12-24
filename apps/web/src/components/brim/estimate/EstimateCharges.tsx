import { InlineNote } from "../../ui/states";
import type { ChargeLine } from "./estimate-types";

/** Toll, clean-air zone and restriction lines for one estimate. */
export default function EstimateCharges({ charges }: { charges: ChargeLine[] }) {
  if (charges.length === 0) return null;
  return (
    <ul className="mt-3 grid gap-2 text-sm">
      {charges.map((charge) => (
        <li
          key={charge.id}
          className="cq-stack flex flex-wrap items-baseline justify-between gap-2"
          title={charge.name}
        >
          <span>
            {charge.name}
            {charge.kind === "restriction" ? (
              <InlineNote live={false}>
                {charge.note ?? "Your vehicle cannot enter this zone."}
              </InlineNote>
            ) : null}
          </span>
          {charge.kind === "restriction" ? (
            <span className="text-text-muted">No charge</span>
          ) : (
            <span className="tabular-nums font-mono">
              ?{(charge.pence / 100).toFixed(2)}
            </span>
          )}
          {charge.operatorUrl ? (
            <a
              href={charge.operatorUrl}
              className="basis-full text-sm underline"
              target="_blank"
              rel="noreferrer"
            >
              Check with the operator
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
