import type { Converter, ParserResult } from "@epanet-js/converters";
import { registerConverter, type ConverterVendor } from "../registry";

export const stubConverter = (
  vendor: ConverterVendor,
  result: ParserResult,
  overrides: Partial<Converter> = {},
): Converter => {
  const converter: Converter = {
    name: "Stub",
    extensions: [".stub"],
    requiredPostProcessingSteps: [],
    parseNetworkData: () => Promise.resolve(result),
    listModels: () =>
      Promise.resolve([{ ref: "model", label: "Model", isDefault: true }]),
    ...overrides,
  };
  registerConverter(vendor, converter);
  return converter;
};
