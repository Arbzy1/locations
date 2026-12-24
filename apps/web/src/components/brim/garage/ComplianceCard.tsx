import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../../ui/accordion";
import { Badge } from "../../ui/badge";
import { Card } from "../../ui/card";
import { InlineNote } from "../../ui/states";
import type { ZoneComplianceRow } from "./types";

/** Clean-air zone compliance summary and scheme list. */
export default function ComplianceCard({ compliance }: { compliance: ZoneComplianceRow[] }) {
  if (compliance.length === 0) return null;
  const compliantCount = compliance.filter((z) => z.verdict === "not_charged").length;
  const chargedOrRestrictedCount = compliance.filter(
    (z) => z.verdict === "charged" || z.verdict === "restricted",
  ).length;
  return (
    <Card>
      <Accordion type="single" collapsible>
        <AccordionItem value="compliance" className="border-0">
          <AccordionTrigger title="View UK clean-air and low-emission zone compliance">
            <div className="text-left">
              <p className="text-base font-medium">UK clean-air zone compliance</p>
              <p className="text-xs font-normal text-text-muted">
                {compliantCount} compliant ? {chargedOrRestrictedCount} charged or
                restricted across {compliance.length} UK schemes
              </p>
            </div>
          </AccordionTrigger>
          <AccordionContent>
            {compliance[0]?.caveat ? (
              <InlineNote tone="warning" className="mb-3 text-xs">{compliance[0].caveat}</InlineNote>
            ) : null}
            <ul className="grid gap-2 text-sm">
              {compliance.map((z) => (
                <li
                  key={z.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"
                >
                  <div>
                    <span>{z.name}</span>
                    {z.cazClass ? (
                      <span className="ml-1.5 text-xs text-text-muted">
                        (Class {z.cazClass})
                      </span>
                    ) : null}
                  </div>
                  {z.verdict === "not_charged" ? (
                    <Badge className="border-walk/40 bg-walk/10 text-walk-strong">
                      No charge
                    </Badge>
                  ) : z.verdict === "restricted" ? (
                    <Badge className="border-destructive/40 bg-destructive/10 text-destructive">
                      Penalty / restricted
                    </Badge>
                  ) : z.verdict === "charged" ? (
                    <Badge className="border-warning/40 bg-warning/10 text-warning">
                      {z.chargePence !== undefined
                        ? `?${(z.chargePence / 100).toFixed(2)}/day`
                        : "Daily charge"}
                    </Badge>
                  ) : (
                    <Badge>Check operator</Badge>
                  )}
                </li>
              ))}
            </ul>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </Card>
  );
}
