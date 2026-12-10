import type { ParseNetworkData } from "./parser";
import type { ParserInput } from "./source-file";

export type SourceModelOption = {
  ref: string;
  label: string;
  isDefault?: boolean;
};

export type ListSourceModels = (
  input: ParserInput,
) => Promise<SourceModelOption[]>;

export type PostProcessingStep = "select-network" | "project";

export type Converter = {
  name: string;
  extensions: string[];
  requiredPostProcessingSteps: PostProcessingStep[];
  parseNetworkData: ParseNetworkData;
  listModels: ListSourceModels;
};
