import { useCallback } from "react";
import type { ConverterVendor } from "src/lib/converters";
import { usePermissions } from "src/hooks/use-permissions";

export const useCanImportModel = (): ((vendor: ConverterVendor) => boolean) => {
  const { canImportSynergi, canImportInfoworks } = usePermissions();

  return useCallback(
    (vendor: ConverterVendor) => {
      const canImport: Record<ConverterVendor, boolean> = {
        synergi: canImportSynergi,
        infoworks: canImportInfoworks,
      };
      return canImport[vendor];
    },
    [canImportSynergi, canImportInfoworks],
  );
};
