import type { PipeData } from "../network-data";

const placeholderDiameterInMm = 5000;

export const placeholderPipeDiameters = (
  pipes: PipeData[],
  toMm: (value: number) => number,
): Map<string, number> => {
  const isPlaceholder = (diameter: number | undefined) =>
    diameter !== undefined && toMm(diameter) > placeholderDiameterInMm;

  const widestAtNode = new Map<string, number>();
  let widestOverall: number | undefined;
  for (const { diameter, startNodeRef, endNodeRef } of pipes) {
    if (diameter === undefined || isPlaceholder(diameter)) continue;
    for (const node of [startNodeRef, endNodeRef]) {
      widestAtNode.set(node, Math.max(widestAtNode.get(node) ?? 0, diameter));
    }
    widestOverall = Math.max(widestOverall ?? 0, diameter);
  }

  const replacements = new Map<string, number>();
  for (const { ref, diameter, startNodeRef, endNodeRef } of pipes) {
    if (!isPlaceholder(diameter)) continue;
    const neighbours = [startNodeRef, endNodeRef].flatMap((node) => {
      const widest = widestAtNode.get(node);
      return widest === undefined ? [] : [widest];
    });
    const replacement =
      neighbours.length > 0 ? Math.max(...neighbours) : widestOverall;
    if (replacement !== undefined) replacements.set(ref, replacement);
  }
  return replacements;
};
