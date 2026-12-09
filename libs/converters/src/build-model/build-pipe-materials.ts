import type { NetworkData } from "../network-data";
import {
  type PipeMaterial,
  findPipeMaterial,
  isValidPipeMaterialName,
} from "@epanet-js/hydraulic-model";

export const pipeMaterialsOf = ({
  pipeMaterials,
}: NetworkData): PipeMaterial[] => {
  const materials: PipeMaterial[] = [];
  for (const { label, entries } of pipeMaterials ?? []) {
    if (!isValidPipeMaterialName(label)) continue;
    if (findPipeMaterial(materials, label) !== undefined) continue;

    materials.push({
      label,
      entries: entries.map(({ age, roughness }) => ({ age, roughness })),
    });
  }
  return materials;
};
