import { useMemo, useCallback, useState, useRef, useEffect } from "react";
import {
  DataGrid,
  type DataGridRef,
  floatColumn,
  filterableSelectColumn,
  type GridColumn,
} from "src/components/data-grid";
import { Button } from "src/components/elements";
import { Patterns, PatternId } from "src/hydraulic-model";
import { useTranslate } from "src/hooks/use-translate";
import { DeleteIcon, AddIcon } from "src/icons";
import type {
  ComparisonReference,
  PropertyComparison,
} from "src/hooks/use-asset-comparison";
import {
  calculateAverageDemand,
  type Demand,
  type DemandAdjustment,
  resolveDemands,
} from "@epanet-js/hydraulic-model";
import { localizeDecimal } from "@epanet-js/i18n";
import { useAtomValue } from "jotai";
import { useMainActiveDemandAdjustment } from "src/hooks/use-active-demand-adjustment";
import { baseModelDerivedAtom } from "src/state/derived-branch-state";
import { worktreeAtom } from "src/state/scenarios";
import { UnitsSpec } from "@epanet-js/project-settings";
import { QuantityRow } from "./ui-components";
import {
  NestedSection,
  BlockComparisonField,
} from "src/components/form/fields";

type DemandCategoryRow = {
  baseDemand: number | null;
  patternId: PatternId | null;
};

type Props = {
  demands: Demand[];
  patterns: Patterns;
  onDemandsChange: (newDemands: Demand[]) => void;
  references?: DemandsReference[];
  readOnly?: boolean;
};

export type DemandsReference = {
  branchName: string;
  adjustmentLabel?: string;
  demands: Demand[];
  patterns: Patterns;
  hasChanged: boolean;
};

const patternLabel = (
  patternId: PatternId | undefined,
  patterns: Patterns,
  constantLabel: string,
) =>
  (patternId !== undefined && patterns.get(patternId)?.label) || constantLabel;

const adjustedFields = (demand: Demand, resolved: Demand) => ({
  baseDemand: resolved.baseDemand !== demand.baseDemand,
  pattern: resolved.patternId !== demand.patternId,
});

const resolvesDifferently = (demands: Demand[], resolvedDemands: Demand[]) =>
  demands.some((demand, index) => {
    const adjusted = adjustedFields(demand, resolvedDemands[index]);
    return adjusted.baseDemand || adjusted.pattern;
  });

const useReferenceNames = () => {
  const translate = useTranslate();
  const mainDemandAdjustment = useMainActiveDemandAdjustment();
  const worktree = useAtomValue(worktreeAtom);
  const baseLabel = translate("demandAdjustments.base");
  const mainLabel = translate("scenarios.main");
  return {
    baseLabel,
    mainLabel,
    currentBranchName:
      worktree.activeBranchId === worktree.mainId
        ? mainLabel
        : (worktree.branches.get(worktree.activeBranchId)?.name ?? mainLabel),
    mainAdjustmentLabel: mainDemandAdjustment?.label ?? baseLabel,
  };
};

export const differsFromAny = (references: { hasChanged: boolean }[]) =>
  references.some((reference) => reference.hasChanged);

export const useDemandsReferences = ({
  demands,
  patterns,
  demandAdjustment,
  mainComparison,
}: {
  demands: Demand[];
  patterns: Patterns;
  demandAdjustment?: DemandAdjustment;
  mainComparison: PropertyComparison<Demand[]>;
}): DemandsReference[] => {
  const names = useReferenceNames();
  const mainPatterns = useAtomValue(baseModelDerivedAtom).patterns;
  const references: DemandsReference[] = [];
  if (demandAdjustment) {
    references.push({
      branchName: names.currentBranchName,
      adjustmentLabel: names.baseLabel,
      demands,
      patterns,
      hasChanged: resolvesDifferently(
        demands,
        resolveDemands(demands, demandAdjustment, patterns),
      ),
    });
  }
  if (mainComparison.baseValue) {
    references.push({
      branchName: names.mainLabel,
      adjustmentLabel: names.mainAdjustmentLabel,
      demands: mainComparison.baseValue,
      patterns: mainPatterns,
      hasChanged: mainComparison.hasChanged,
    });
  }
  return references;
};

export const useAverageDemandComparison = () => {
  const names = useReferenceNames();
  return (
    mainComparison: PropertyComparison<number>,
    baseValue: number,
    resolvedValue: number,
    isAdjusted: boolean,
  ): PropertyComparison<number> => {
    const references: ComparisonReference<number>[] = [];
    const differsFromBase = isAdjusted && baseValue !== resolvedValue;
    if (differsFromBase) {
      references.push({
        label: `${names.currentBranchName} · ${names.baseLabel}`,
        value: baseValue,
      });
    }
    if (mainComparison.hasChanged && mainComparison.baseValue !== undefined) {
      references.push({
        label: `${names.mainLabel} · ${names.mainAdjustmentLabel}`,
        value: mainComparison.baseValue,
      });
    }
    return {
      hasChanged: mainComparison.hasChanged || differsFromBase,
      references,
    };
  };
};

const DemandsReferencesTooltip = ({
  references,
}: {
  references: DemandsReference[];
}) => (
  <div className="flex flex-col gap-3">
    {references
      .filter((reference) => reference.hasChanged)
      .map((reference, index) => (
        <DemandsReferenceBlock key={index} reference={reference} />
      ))}
  </div>
);

const DemandsReferenceBlock = ({
  reference,
}: {
  reference: DemandsReference;
}) => {
  const translate = useTranslate();
  const constantLabel = translate("constant");
  return (
    <div className="flex flex-col gap-1">
      <span>
        {reference.branchName}
        {reference.adjustmentLabel !== undefined &&
          ` · ${translate("demands")}: ${reference.adjustmentLabel}`}
      </span>
      {reference.demands.length === 0 ? (
        <span>{translate("none")}</span>
      ) : (
        <div className="grid grid-cols-[auto_1fr] gap-x-3">
          {reference.demands.map((demand, index) => (
            <div className="contents" key={index}>
              <span className="tabular-nums text-right">
                {localizeDecimal(demand.baseDemand)}
              </span>
              <span>
                {patternLabel(
                  demand.patternId,
                  reference.patterns,
                  constantLabel,
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const toRow = (demand: Demand, patterns: Patterns): DemandCategoryRow => {
  if (demand.patternId) {
    const pattern = patterns.get(demand.patternId);
    if (pattern) {
      return {
        baseDemand: demand.baseDemand,
        patternId: demand.patternId,
      };
    }
  }
  return {
    baseDemand: demand.baseDemand,
    patternId: null,
  };
};

const fromRow = (row: DemandCategoryRow): Demand => {
  return {
    baseDemand: row.baseDemand ?? 0,
    patternId: row.patternId ?? undefined,
  };
};

const createDefaultRow = (): DemandCategoryRow => ({
  baseDemand: 0,
  patternId: null,
});

export const DemandCategoriesEditor = ({
  demands,
  patterns,
  onDemandsChange,
  references = [],
  readOnly = false,
}: Props) => {
  const translate = useTranslate();
  const [showEmptyGrid, setShowEmptyGrid] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<DataGridRef>(null);

  useEffect(function clearSelectionOnClickOutside() {
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;

      if (containerRef.current?.contains(target)) {
        return;
      }

      if (
        (target as Element).closest?.("[data-radix-popper-content-wrapper]")
      ) {
        return;
      }

      gridRef.current?.clearSelection();
    };

    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, []);

  const rowData = useMemo(() => {
    if (demands.length === 0 && showEmptyGrid) {
      return [createDefaultRow()];
    }
    return demands.map((demand) => toRow(demand, patterns));
  }, [demands, patterns, showEmptyGrid]);

  const handleAddFirstDemand = useCallback(() => {
    setShowEmptyGrid(true);
  }, []);

  const patternOptions = useMemo(() => {
    const options: { value: number; label: string }[] = [];
    for (const [patternId, { label, type }] of patterns.entries()) {
      if (type === "demand") {
        options.push({ value: patternId, label });
      }
    }
    return options;
  }, [patterns]);

  const handleDeleteRow = useCallback(
    (rowIndex: number) => {
      const newRows = rowData.filter((_, i) => i !== rowIndex);
      const newDemands = newRows.map((row) => fromRow(row));
      onDemandsChange(newDemands);
    },
    [rowData, onDemandsChange],
  );

  const handleInsertRowAbove = useCallback(
    (rowIndex: number) => {
      const newRow = createDefaultRow();
      const newRows = [
        ...rowData.slice(0, rowIndex),
        newRow,
        ...rowData.slice(rowIndex),
      ];
      const newDemands = newRows.map((row) => fromRow(row));
      onDemandsChange(newDemands);
    },
    [rowData, onDemandsChange],
  );

  const handleInsertRowBelow = useCallback(
    (rowIndex: number) => {
      const newRow = createDefaultRow();
      const newRows = [
        ...rowData.slice(0, rowIndex + 1),
        newRow,
        ...rowData.slice(rowIndex + 1),
      ];
      const newDemands = newRows.map((row) => fromRow(row));
      onDemandsChange(newDemands);
    },
    [rowData, onDemandsChange],
  );

  const isDeleteDisabled = useCallback(
    (rowIndex: number) => {
      if (rowData.length > 1) return false;
      const row = rowData[rowIndex];
      return row?.baseDemand === 0 && row?.patternId === null;
    },
    [rowData],
  );

  const rowActions = useMemo(
    () => [
      {
        label: translate("delete"),
        icon: <DeleteIcon size="sm" />,
        onSelect: handleDeleteRow,
        disabled: isDeleteDisabled,
        variant: "destructive" as const,
      },
      {
        label: translate("insertRowAbove"),
        icon: <AddIcon size="sm" />,
        onSelect: handleInsertRowAbove,
      },
      {
        label: translate("insertRowBelow"),
        icon: <AddIcon size="sm" />,
        onSelect: handleInsertRowBelow,
      },
    ],
    [
      translate,
      handleDeleteRow,
      handleInsertRowAbove,
      handleInsertRowBelow,
      isDeleteDisabled,
    ],
  );

  const columns: GridColumn<DemandCategoryRow>[] = useMemo(
    () => [
      floatColumn("baseDemand", {
        header: translate("demand"),
        size: 60,
        emptyValue: 0,
      }),
      filterableSelectColumn("patternId", {
        header: translate("timePattern"),
        size: 80,
        options: patternOptions,
        placeholder: translate("constant"),
        emptyOptionLabel: translate("constant"),
        emptyValue: null,
      }),
    ],
    [translate, patternOptions],
  );

  const createRow = createDefaultRow;

  const handleChange = useCallback(
    (newRows: DemandCategoryRow[]) => {
      const newDemands = newRows.map((row) => fromRow(row));

      const isSingleDefaultDemand =
        newDemands.length === 1 &&
        newDemands[0].baseDemand === 0 &&
        newDemands[0].patternId === undefined;

      if (isSingleDefaultDemand) {
        setShowEmptyGrid(true);
        if (demands.length !== 0) onDemandsChange([]);
        return;
      }

      setShowEmptyGrid(false);

      const areEqual =
        newDemands.length === demands.length &&
        newDemands.every(
          (d, i) =>
            d.baseDemand === demands[i].baseDemand &&
            d.patternId === demands[i].patternId,
        );

      if (areEqual) {
        return;
      }

      onDemandsChange(newDemands);
    },
    [onDemandsChange, demands],
  );

  const handleDelete = useCallback(
    (rowsToDelete: DemandCategoryRow[]) => {
      const toRemove = new Set(rowsToDelete);
      handleChange(rowData.filter((row) => !toRemove.has(row)));
    },
    [handleChange, rowData],
  );

  if (demands.length === 0 && !showEmptyGrid) {
    if (readOnly) {
      return null;
    }

    return (
      <Button
        variant="default"
        size="sm"
        onClick={handleAddFirstDemand}
        className="w-full justify-center"
      >
        <AddIcon size="sm" />
        {translate("addDirectDemand")}
      </Button>
    );
  }

  const sharedProps = {
    data: rowData,
    columns,
    onChange: handleChange,
    onDelete: handleDelete,
    createRow,
    rowActions,
    addRowLabel: translate("addDemandCategory"),
    variant: "inline" as const,
    gutterColumn: "numbered" as const,
    readOnly,
  };

  return (
    <BlockComparisonField
      hasChanged={differsFromAny(references)}
      tooltipContent={<DemandsReferencesTooltip references={references} />}
    >
      <div ref={containerRef} className="flex flex-col gap-2">
        <label
          className="text-size-base text-subtle w-full shrink-0"
          aria-label={`label: ${translate("demandCategories")}`}
        >
          {translate("demandCategories")}
        </label>
        <NestedSection className="pb-2" indentation={0}>
          <DataGrid<DemandCategoryRow> ref={gridRef} {...sharedProps} />
        </NestedSection>
      </div>
    </BlockComparisonField>
  );
};

export const ResolvedDemandCategories = ({
  demands,
  patterns,
  adjustment,
  references,
}: {
  demands: Demand[];
  patterns: Patterns;
  adjustment: DemandAdjustment;
  references: DemandsReference[];
}) => {
  const translate = useTranslate();
  if (demands.length === 0) return null;

  const resolvedDemands = resolveDemands(demands, adjustment, patterns);
  const headerCell = "px-2 py-1 font-semibold text-subtle truncate";

  return (
    <BlockComparisonField
      hasChanged={differsFromAny(references)}
      tooltipContent={<DemandsReferencesTooltip references={references} />}
    >
      <div className="flex flex-col gap-2">
        <span className="text-size-base text-subtle w-full shrink-0">
          {translate("demandCategories")}
        </span>
        <NestedSection className="pb-2" indentation={0}>
          <div
            role="table"
            aria-label={translate("demandCategories")}
            aria-readonly="true"
            className="grid grid-cols-[auto_1fr_1fr] items-center text-size-base"
          >
            <div role="row" className="contents">
              <div role="columnheader" />
              <div role="columnheader" className={headerCell}>
                {translate("demand")}
              </div>
              <div role="columnheader" className={headerCell}>
                {translate("timePattern")}
              </div>
            </div>
            {demands.map((demand, index) => {
              const resolved = resolvedDemands[index];
              const adjusted = adjustedFields(demand, resolved);
              return (
                <div role="row" className="contents" key={index}>
                  <div
                    role="rowheader"
                    className="px-2 py-1 text-size-small text-subtle text-center"
                  >
                    {index + 1}
                  </div>
                  <div
                    role="cell"
                    className={`px-2 py-1 tabular-nums truncate min-w-0 ${adjusted.baseDemand ? "text-default" : "text-subtle"}`}
                  >
                    {localizeDecimal(resolved.baseDemand)}
                  </div>
                  <div
                    role="cell"
                    className={`px-2 py-1 truncate min-w-0 ${adjusted.pattern ? "text-default" : "text-subtle"}`}
                  >
                    {patternLabel(
                      resolved.patternId,
                      patterns,
                      translate("constant"),
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </NestedSection>
      </div>
    </BlockComparisonField>
  );
};

export const useDemandsComparison = ({
  demands,
  patterns,
  demandAdjustment,
  demandComparator,
  demandsComparator,
}: {
  demands: Demand[];
  patterns: Patterns;
  demandAdjustment?: DemandAdjustment;
  demandComparator: (demand: number) => PropertyComparison<number>;
  demandsComparator: (demands: Demand[]) => PropertyComparison<Demand[]>;
}) => {
  const averageComparison = useAverageDemandComparison();
  const baseAverageDemand = useMemo(
    () => calculateAverageDemand(demands, patterns),
    [demands, patterns],
  );
  const resolvedDemands = useMemo(
    () => resolveDemands(demands, demandAdjustment, patterns),
    [demands, demandAdjustment, patterns],
  );
  const averageDemand = useMemo(
    () =>
      demandAdjustment
        ? calculateAverageDemand(resolvedDemands, patterns)
        : baseAverageDemand,
    [demandAdjustment, resolvedDemands, patterns, baseAverageDemand],
  );
  const references = useDemandsReferences({
    demands,
    patterns,
    demandAdjustment,
    mainComparison: demandsComparator(resolvedDemands),
  });
  const demandComparison = averageComparison(
    demandComparator(averageDemand),
    baseAverageDemand,
    averageDemand,
    demandAdjustment !== undefined,
  );
  return {
    averageDemand,
    references,
    demandComparison,
    hasChanged: differsFromAny(references) || demandComparison.hasChanged,
  };
};

export type DemandsComparison = ReturnType<typeof useDemandsComparison>;

export const DemandsEditor = ({
  demands,
  patterns,
  units,
  name,
  onChange,
  readOnly,
  demandAdjustment,
  comparison,
}: {
  demands: Demand[];
  patterns: Patterns;
  units: UnitsSpec;
  name: string;
  onChange: (demands: Demand[]) => void;
  readOnly: boolean;
  demandAdjustment?: DemandAdjustment;
  comparison: DemandsComparison;
}) => (
  <BlockComparisonField hasChanged={comparison.hasChanged}>
    {demandAdjustment ? (
      <ResolvedDemandCategories
        demands={demands}
        patterns={patterns}
        adjustment={demandAdjustment}
        references={comparison.references}
      />
    ) : (
      <DemandCategoriesEditor
        demands={demands}
        patterns={patterns}
        onDemandsChange={onChange}
        references={comparison.references}
        readOnly={readOnly}
      />
    )}
    <QuantityRow
      name={name}
      value={comparison.averageDemand}
      unit={units.directDemand}
      comparison={comparison.demandComparison}
      readOnly={true}
    />
  </BlockComparisonField>
);
