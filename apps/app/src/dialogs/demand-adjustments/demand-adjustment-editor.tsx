import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type DemandDistribution,
  type PatternAverages,
  adjustedAverageDemand,
  adjustedPatternKey,
  factorForAverageDemand,
  swappedAverageDemand,
  totalAdjustedAverageDemand,
  weightedPatternFactor,
} from "src/hydraulic-model/demand-adjustments";
import { useAtomValue } from "jotai";
import {
  CONSTANT_PATTERN,
  type DemandAdjustment,
  type DemandPatternKey,
  type Patterns,
  demandAdjustmentDefaultFactor,
  ownPatternFactor,
  ownPatternSwap,
  withDefaultFactor,
  withPatternFactor,
  withPatternSwap,
  withoutPatternRule,
} from "@epanet-js/hydraulic-model";
import { localizeDecimal } from "@epanet-js/i18n";
import {
  DataGrid,
  type DataGridRef,
  type ExtraRow,
  type GridColumn,
  type RowAction,
  filterableSelectColumn,
  floatColumn,
  textColumn,
} from "src/components/data-grid";
import { NumericField } from "src/components/form/numeric-field";
import {
  PaywallUpgradeButton,
  UpgradeCard,
  useFeatureLock,
} from "src/components/form/paywall";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { useUserTracking } from "src/infra/user-tracking";
import { CloseIcon } from "src/icons";
import { projectSettingsAtom } from "src/state/project-settings";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { AddPatternRuleButton } from "./add-pattern-rule-button";
import {
  withPatternNameSorting,
  fixedWidth,
  wrappedHeader,
  patternLabel,
  sortPatternKeys,
} from "./adjustment-rows";

const DECIMALS = 3;

export type AdjustmentRow = {
  key: DemandPatternKey;
  label: string;
  swapTo: DemandPatternKey | null;
  base: number;
  averageDemand: number;
  factor: number | null;
  scaled: number | null;
};

type SwapOption = { value: DemandPatternKey; label: string };

export const swapOptions = (
  patterns: Patterns,
  labelOf: (key: DemandPatternKey) => string,
): SwapOption[] => {
  const keys: DemandPatternKey[] = [CONSTANT_PATTERN];
  for (const { id, type } of patterns.values()) {
    if (type === "demand") keys.push(id);
  }
  return sortPatternKeys(keys, labelOf).map((key) => ({
    value: key,
    label: labelOf(key),
  }));
};

const toPatternKey = (key: string): DemandPatternKey =>
  key === CONSTANT_PATTERN ? CONSTANT_PATTERN : Number(key);

export const existingPatternKeys = (
  keys: DemandPatternKey[],
  patterns: Patterns,
): DemandPatternKey[] =>
  keys.filter((key) => key === CONSTANT_PATTERN || patterns.has(key));

export const ruleKeys = (adjustment: DemandAdjustment): DemandPatternKey[] =>
  Object.keys(adjustment.byPattern ?? {}).map(toPatternKey);

export const buildAdjustmentRows = (
  keys: DemandPatternKey[],
  adjustment: DemandAdjustment,
  distribution: DemandDistribution,
  averages: PatternAverages,
  labelOf: (key: DemandPatternKey) => string,
): AdjustmentRow[] =>
  keys.map((key) => {
    const base = distribution.get(key) ?? 0;
    return {
      key,
      label: labelOf(key),
      swapTo: ownPatternSwap(adjustment, key) ?? null,
      base,
      averageDemand: swappedAverageDemand(base, adjustment, key, averages),
      factor: ownPatternFactor(adjustment, key) ?? null,
      scaled: null,
    };
  });

const totalSwappedAverageDemand = (
  distribution: DemandDistribution,
  adjustment: DemandAdjustment,
  averages: PatternAverages,
  keys: Iterable<DemandPatternKey> = distribution.keys(),
): number => {
  let total = 0;
  for (const key of keys) {
    total += swappedAverageDemand(
      distribution.get(key) ?? 0,
      adjustment,
      key,
      averages,
    );
  }
  return total;
};

export const unadjustedKeys = (
  distribution: DemandDistribution,
  keys: DemandPatternKey[],
): DemandPatternKey[] => {
  const taken = new Set(keys);
  return [...distribution.keys()].filter((key) => !taken.has(key));
};

export const applyRowEdits = (
  adjustment: DemandAdjustment,
  previous: AdjustmentRow[],
  next: AdjustmentRow[],
  averages: PatternAverages,
): DemandAdjustment => {
  const previousByKey = new Map(previous.map((row) => [row.key, row]));
  let result = adjustment;
  for (const row of next) {
    const before = previousByKey.get(row.key);
    if (!before) continue;
    if (row.swapTo !== before.swapTo) {
      result = withPatternSwap(result, row.key, row.swapTo ?? undefined);
    }
    if (row.scaled !== null) {
      const factor = factorForAverageDemand(
        row.scaled,
        row.base,
        adjustedPatternKey(result, row.key, averages),
        averages,
      );
      if (factor !== undefined) {
        result = withPatternFactor(result, row.key, factor);
      }
      continue;
    }
    if (row.factor !== before.factor) {
      result = withPatternFactor(result, row.key, row.factor ?? undefined);
    }
  }
  return result;
};

const placeholderRow = (): AdjustmentRow => ({
  key: -1,
  label: "",
  swapTo: null,
  base: 0,
  averageDemand: 0,
  factor: null,
  scaled: null,
});

type ColumnHeaders = {
  pattern: string;
  swapTo: string;
  averageDemand: string;
  factor: string;
  scaled: string;
};

type ColumnEditing = {
  isReadOnly: boolean;
  defaultFactor: () => number;
  defaultScaled: (rowIndex: number) => number;
  validateScaled: (value: number, rowIndex: number) => boolean;
  swap?: { options: SwapOption[]; noSwapLabel: string };
};

type ColumnSizes = Record<Exclude<keyof ColumnHeaders, "swapTo">, number> & {
  swapTo?: number;
};

const COLUMN_SIZES: ColumnSizes = {
  pattern: 120,
  swapTo: 120,
  averageDemand: 128,
  factor: 96,
  scaled: 104,
};

const EXAMPLE_COLUMN_SIZES: ColumnSizes = {
  pattern: 112,
  averageDemand: 104,
  factor: 80,
  scaled: 112,
};

const adjustmentColumns = (
  headers: ColumnHeaders,
  sizes: ColumnSizes,
  editing?: ColumnEditing,
): GridColumn<AdjustmentRow>[] => [
  textColumn("label", {
    header: headers.pattern,
    size: sizes.pattern,
    isReadOnly: true,
  }),
  ...(editing?.swap
    ? [
        filterableSelectColumn<DemandPatternKey, AdjustmentRow>("swapTo", {
          header: headers.swapTo,
          size: sizes.swapTo,
          options: editing.swap.options,
          placeholder: editing.swap.noSwapLabel,
          emptyOptionLabel: editing.swap.noSwapLabel,
          emptyValue: null,
          isReadOnly: editing.isReadOnly,
          isOptionDisabled: (option, row) => option === row.key,
        }),
      ]
    : []),
  fixedWidth(
    wrappedHeader(
      floatColumn("averageDemand", {
        header: headers.averageDemand,
        size: sizes.averageDemand,
        isReadOnly: true,
        decimals: DECIMALS,
      }),
    ),
  ),
  fixedWidth(
    floatColumn("factor", {
      header: headers.factor,
      size: sizes.factor,
      emptyValue: null,
      decimals: DECIMALS,
      defaultValue: editing?.defaultFactor,
      isReadOnly: editing?.isReadOnly ?? true,
    }),
  ),
  fixedWidth(
    wrappedHeader(
      floatColumn("scaled", {
        header: headers.scaled,
        size: sizes.scaled,
        emptyValue: null,
        decimals: DECIMALS,
        isReadOnly: editing?.isReadOnly ?? true,
        defaultValue: editing?.defaultScaled,
        validate: editing?.validateScaled,
      }),
    ),
  ),
];

const PatternRulesPaywall = ({
  headers,
  showExample,
}: {
  headers: ColumnHeaders;
  showExample: boolean;
}) => {
  const translate = useTranslate();
  const exampleColumns = useMemo(
    () => adjustmentColumns(headers, EXAMPLE_COLUMN_SIZES),
    [headers],
  );
  const exampleRows: AdjustmentRow[] = useMemo(
    () => [
      {
        key: -2,
        label: translate("demandAdjustments.exampleResidential"),
        swapTo: null,
        base: 10,
        averageDemand: 10,
        factor: 1.5,
        scaled: 15,
      },
      {
        key: -3,
        label: translate("demandAdjustments.exampleIndustrial"),
        swapTo: null,
        base: 4,
        averageDemand: 4,
        factor: 2,
        scaled: 8,
      },
    ],
    [translate],
  );

  return (
    <UpgradeCard
      title={translate("demandAdjustments.patternRulesUpgradeTitle")}
      description={translate("demandAdjustments.patternRulesDescription")}
      className="mx-1 mb-1 contain-inline-size"
    >
      {showExample && (
        <div
          role="img"
          aria-label={translate("demandAdjustments.patternRulesExample")}
          ref={(element) => element?.setAttribute("inert", "")}
          className="mb-3 flex flex-col min-w-0 rounded-sm border border-base overflow-hidden pointer-events-none select-none"
        >
          <DataGrid
            variant="form"
            data={exampleRows}
            columns={exampleColumns}
            onChange={() => {}}
            createRow={placeholderRow}
            getRowId={(row) => String(row.key)}
            readOnly
          />
        </div>
      )}
      <PaywallUpgradeButton feature="demandPatternRules" source="dialog" />
    </UpgradeCard>
  );
};

type DemandAdjustmentEditorProps = {
  distribution: DemandDistribution;
  averages: PatternAverages;
  adjustment: DemandAdjustment;
  rowKeys: DemandPatternKey[] | undefined;
  readOnly: boolean;
  onChange: (adjustment: DemandAdjustment) => void;
  onRowKeysChange: (keys: DemandPatternKey[]) => void;
};

export const DemandAdjustmentEditor = ({
  distribution,
  averages,
  adjustment,
  rowKeys: storedRowKeys,
  readOnly,
  onChange,
  onRowKeysChange,
}: DemandAdjustmentEditorProps) => {
  const { isLocked: rulesLocked } = useFeatureLock("demandPatternRules");
  const isPatternSwapOn = useFeatureFlag("FLAG_DEMAND_PATTERN_SWAP");
  const userTracking = useUserTracking();
  const [isPaywallShown, setPaywallShown] = useState(false);
  const rulesReadOnly = readOnly || rulesLocked;
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const projectSettings = useAtomValue(projectSettingsAtom);
  const { patterns } = useAtomValue(stagingModelDerivedAtom);
  const flowUnit = translateUnit(projectSettings.units.flow);
  const constantLabel = translate("constant");
  const gridRef = useRef<DataGridRef>(null);
  const [rowToFocus, setRowToFocus] = useState<number | null>(null);

  const labelOf = useCallback(
    (key: DemandPatternKey) => patternLabel(key, patterns, constantLabel),
    [patterns, constantLabel],
  );

  const rowKeys = useMemo(
    () =>
      existingPatternKeys(
        storedRowKeys ?? sortPatternKeys(ruleKeys(adjustment), labelOf),
        patterns,
      ),
    [storedRowKeys, adjustment, labelOf, patterns],
  );

  const rows = useMemo(
    () =>
      buildAdjustmentRows(rowKeys, adjustment, distribution, averages, labelOf),
    [rowKeys, adjustment, distribution, averages, labelOf],
  );

  const otherKeys = useMemo(
    () => unadjustedKeys(distribution, rowKeys),
    [distribution, rowKeys],
  );

  const format = useCallback(
    (value: number) => localizeDecimal(value, { decimals: DECIMALS }),
    [],
  );

  const changeAdjustment = useCallback(
    (next: DemandAdjustment, keys: DemandPatternKey[] = rowKeys) => {
      onChange(next);
      if (storedRowKeys === undefined || keys !== rowKeys)
        onRowKeysChange(keys);
    },
    [onChange, onRowKeysChange, rowKeys, storedRowKeys],
  );

  const removeRows = useCallback(
    (keys: DemandPatternKey[]) => {
      const removed = new Set(keys);
      const next = keys.reduce(
        (result, key) => withoutPatternRule(result, key),
        adjustment,
      );
      changeAdjustment(
        next,
        rowKeys.filter((key) => !removed.has(key)),
      );
    },
    [adjustment, changeAdjustment, rowKeys],
  );

  const addRows = useCallback(
    (keys: DemandPatternKey[]) => {
      changeAdjustment(adjustment, [...rowKeys, ...keys]);
      setRowToFocus(rowKeys.length);
    },
    [adjustment, changeAdjustment, rowKeys],
  );

  useEffect(
    function focusFirstAddedRow() {
      if (rowToFocus === null) return;
      setRowToFocus(null);
      gridRef.current?.focusRow(rowToFocus);
    },
    [rowToFocus],
  );

  const handleRowsChange = useCallback(
    (next: AdjustmentRow[]) =>
      changeAdjustment(applyRowEdits(adjustment, rows, next, averages)),
    [adjustment, rows, averages, changeAdjustment],
  );

  const fallbackFactor = demandAdjustmentDefaultFactor(adjustment);

  const headers = useMemo(
    () => ({
      pattern: translate("demandAdjustments.patternColumn"),
      swapTo: translate("demandAdjustments.swapColumn"),
      averageDemand: `${translate("demandAdjustments.averageDemand")} (${flowUnit})`,
      factor: translate("demandAdjustments.factorColumn"),
      scaled: `${translate("demandAdjustments.scaledDemand")} (${flowUnit})`,
    }),
    [translate, flowUnit],
  );

  const latestRef = useRef({ rows, adjustment, averages, fallbackFactor });
  latestRef.current = { rows, adjustment, averages, fallbackFactor };

  const swap = useMemo(
    () =>
      isPatternSwapOn
        ? {
            options: swapOptions(patterns, labelOf),
            noSwapLabel: translate("demandAdjustments.noSwap"),
          }
        : undefined,
    [isPatternSwapOn, patterns, labelOf, translate],
  );

  const columns = useMemo(
    () =>
      adjustmentColumns(headers, COLUMN_SIZES, {
        isReadOnly: rulesReadOnly,
        swap,
        defaultFactor: () => latestRef.current.fallbackFactor,
        defaultScaled: (rowIndex) => {
          const { rows, adjustment, averages } = latestRef.current;
          const { base, key } = rows[rowIndex];
          return adjustedAverageDemand(base, adjustment, key, averages);
        },
        validateScaled: (value, rowIndex) => {
          const { rows, adjustment, averages } = latestRef.current;
          const { base, key } = rows[rowIndex];
          return (
            factorForAverageDemand(
              value,
              base,
              adjustedPatternKey(adjustment, key, averages),
              averages,
            ) !== undefined
          );
        },
      }),
    [headers, rulesReadOnly, swap],
  );

  const sortableColumns = useMemo(
    () => withPatternNameSorting(columns, rows),
    [columns, rows],
  );

  const rowActions: RowAction[] = useMemo(
    () => [
      {
        label: translate("demandAdjustments.removePatternRule"),
        icon: <CloseIcon size="md" />,
        showAsButton: true,
        onSelect: (rowIndex) => removeRows([rows[rowIndex].key]),
      },
    ],
    [translate, removeRows, rows],
  );

  const headerRows: ExtraRow[] = [
    {
      id: "fallback",
      className: "bg-panel border-t border-base",
      cells: {
        label: translate("demandAdjustments.fallbackFactor"),
        factor: {
          fill: (
            <NumericField
              label={translate("demandAdjustments.fallbackFactor")}
              displayValue={
                adjustment.defaultFactor === undefined
                  ? ""
                  : format(adjustment.defaultFactor)
              }
              placeholder={format(1)}
              disabled={readOnly}
              styleOptions={{ padding: "sm", textSize: "sm" }}
              onChangeValue={(value, isEmpty) =>
                changeAdjustment(
                  withDefaultFactor(adjustment, isEmpty ? undefined : value),
                )
              }
            />
          ),
        },
      },
    },
  ];

  const footerRows: ExtraRow[] = [
    {
      id: "other",
      className: "bg-panel text-subtle border-t border-base",
      cells: {
        label: (
          <>
            <span className="min-w-0 truncate text-default">
              {translate(
                rowKeys.length
                  ? "demandAdjustments.otherPatterns"
                  : "demandAdjustments.allPatterns",
              )}
            </span>
            <span className="shrink-0">&nbsp;({otherKeys.length})</span>
          </>
        ),
        averageDemand: format(
          totalSwappedAverageDemand(
            distribution,
            adjustment,
            averages,
            otherKeys,
          ),
        ),
        factor: `×${format(weightedPatternFactor(distribution, adjustment, averages, otherKeys))}`,
        scaled: format(
          totalAdjustedAverageDemand(
            distribution,
            adjustment,
            averages,
            otherKeys,
          ),
        ),
      },
    },
    {
      id: "total",
      className: "bg-base font-semibold border-t border-base",
      cells: {
        label: translate("demandAdjustments.total"),
        averageDemand: format(
          totalSwappedAverageDemand(distribution, adjustment, averages),
        ),
        factor: `×${format(weightedPatternFactor(distribution, adjustment, averages))}`,
        scaled: format(
          totalAdjustedAverageDemand(distribution, adjustment, averages),
        ),
      },
    },
  ];

  const showPaywall = () => {
    userTracking.capture({
      name: "paywallLock.clicked",
      feature: "demandPatternRules",
    });
    if (!isPaywallShown)
      userTracking.capture({
        name: "paywall.seen",
        feature: "demandPatternRules",
        type: "paywall",
      });
    setPaywallShown(true);
  };

  const scrollFooter = readOnly ? undefined : (
    <>
      <AddPatternRuleButton
        label={translate("demandAdjustments.addPatternRule")}
        addAllLabel={translate("demandAdjustments.addAllPatternRules")}
        searchPlaceholder={translate("demandAdjustments.searchPatterns")}
        options={otherKeys.map((key) => ({
          value: key,
          label: labelOf(key),
          description: `${format(
            adjustedAverageDemand(
              distribution.get(key) ?? 0,
              adjustment,
              key,
              averages,
            ),
          )} ${flowUnit}`,
        }))}
        onSelect={(key) => {
          addRows([key]);
          userTracking.capture({
            name: "demandAdjustment.patternRulesAdded",
            source: "one",
            count: 1,
          });
        }}
        onSelectAll={() => {
          addRows(sortPatternKeys(otherKeys, labelOf));
          userTracking.capture({
            name: "demandAdjustment.patternRulesAdded",
            source: "all",
            count: otherKeys.length,
          });
        }}
        onLockedClick={rulesLocked ? showPaywall : undefined}
      />
      {rulesLocked && isPaywallShown && (
        <PatternRulesPaywall
          headers={headers}
          showExample={rowKeys.length === 0}
        />
      )}
    </>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <DataGrid
        ref={gridRef}
        variant="form"
        data={rows}
        columns={sortableColumns}
        onChange={handleRowsChange}
        createRow={placeholderRow}
        getRowId={(row) => String(row.key)}
        sortable
        readOnly={rulesReadOnly}
        rowActions={rowActions}
        headerRows={headerRows}
        footerRows={footerRows}
        scrollFooter={scrollFooter}
      />
    </div>
  );
};
