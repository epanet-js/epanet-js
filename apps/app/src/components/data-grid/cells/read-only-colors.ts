import type { DataGridVariant } from "../types";

export const readOnlyCellColors = (variant?: DataGridVariant) =>
  variant === "form" ? "text-default bg-transparent" : "text-subtle bg-panel";
