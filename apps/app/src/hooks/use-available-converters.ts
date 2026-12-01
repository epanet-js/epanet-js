import { useMemo } from "react";
import {
  listConverters,
  type ConverterVendor,
  type RegisteredConverter,
} from "src/lib/converters";
import { useFeatureFlag } from "src/hooks/use-feature-flags";

export const useAvailableConverters = (): RegisteredConverter[] => {
  const isSynergiOn = useFeatureFlag("FLAG_SYNERGI");
  const isInfoworksOn = useFeatureFlag("FLAG_INFOWORKS");

  return useMemo(() => {
    const isVendorOn: Record<ConverterVendor, boolean> = {
      synergi: isSynergiOn,
      infoworks: isInfoworksOn,
    };
    return listConverters().filter(({ vendor }) => isVendorOn[vendor]);
  }, [isSynergiOn, isInfoworksOn]);
};
