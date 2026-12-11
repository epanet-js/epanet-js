import { memberOf } from "../members";
import type { Member, SectionDef } from "../types";

const TO_INP: Member = memberOf("Network")({
  name: "toInp",
  signature: "toInp(): string",
  summary:
    "The network as INP text, built the way File › Export INP builds it, from the model the script reads.",
  description:
    "Coordinates, label ids, customer demands and water quality are included. When the model needs **EPANET-LSX** — it has remote set-point PRVs, variable-speed pump controls, flow modulating valves or PCVs with a continuous level control — `toInp()` logs a console warning naming those assets. The file then carries a `[SCRIPT]` section that standard EPANET cannot run.",
  examples: [
    { code: 'ui.attachFile(network.name + ".inp", network.toInp());' },
  ],
});

const TO_INP_WITH_ADJUSTMENT: Member = {
  ...TO_INP,
  addedBy: "demandScaling",
  description: `${TO_INP.description} Demands are written with the active demand adjustment (\`network.activeDemandAdjustment\`) applied, and the file's demand multiplier is 1.`,
};

export const SECTION: SectionDef = {
  id: "export",
  title: "Export",
  members: [{ ...TO_INP, replacedBy: "demandScaling" }, TO_INP_WITH_ADJUSTMENT],
};
