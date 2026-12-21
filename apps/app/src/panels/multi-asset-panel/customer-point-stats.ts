import { UnitsSpec, FormattingSpec } from "@epanet-js/project-settings";
import { getDecimals } from "@epanet-js/project-settings";
import {
  type CustomerPoint,
  type DemandAdjustment,
  resolveDemands,
} from "@epanet-js/hydraulic-model";
import type {
  Demands,
  Patterns,
  PatternAverageCache,
} from "src/hydraulic-model";
import {
  calculateAverageDemand,
  getCustomerPointDemands,
} from "src/hydraulic-model";
import { convertTo } from "@epanet-js/quantity";
import {
  type PropertyStats,
  updateBooleanStats,
  updateLinkStats,
  updateQuantityStats,
} from "./stats";
import {
  type PropertyStats as SummaryPropertyStats,
  type Accumulator,
  finalizeStats,
  updateBooleanStats as updateBooleanSummary,
  updateLinkStats as updateLinkSummary,
  updateQuantityStats as updateQuantitySummary,
} from "./summary-stats";

export type CustomerPointPropertySections = {
  connections: PropertyStats[];
  demands: PropertyStats[];
};

export type CustomerPointPropertySummarySections = {
  connections: SummaryPropertyStats[];
  demands: SummaryPropertyStats[];
};

const BATCH_SIZE = 5000;

const yieldToMain = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

type CustomerPointDemandFacts = {
  demandsCount: number;
  patternLabels: Set<string | undefined>;
  averageDemandPerDay: number;
};

const customerPointDemandFacts = (
  customerPoint: CustomerPoint,
  demands: Demands,
  patterns: Patterns,
  units: UnitsSpec,
  demandAdjustment: DemandAdjustment | undefined,
  patternAvgCache: PatternAverageCache,
): CustomerPointDemandFacts => {
  const storedDemands = getCustomerPointDemands(demands, customerPoint.id);
  const resolvedDemands = resolveDemands(
    storedDemands,
    demandAdjustment,
    patterns,
  );
  const patternLabels = new Set<string | undefined>();
  for (const demand of resolvedDemands) {
    const pattern = demand.patternId
      ? patterns.get(demand.patternId)
      : undefined;
    patternLabels.add(pattern?.label);
  }
  const averageDemand = calculateAverageDemand(
    resolvedDemands,
    patterns,
    patternAvgCache,
  );
  return {
    demandsCount: storedDemands.length,
    patternLabels,
    averageDemandPerDay: convertTo(
      { value: averageDemand, unit: units.customerDemand },
      units.customerDemandPerDay,
    ),
  };
};

export const computeCustomerPointsStats = async (
  customerPoints: CustomerPoint[],
  demands: Demands,
  patterns: Patterns,
  units: UnitsSpec,
  formatting: FormattingSpec,
  demandAdjustment?: DemandAdjustment,
): Promise<CustomerPointPropertySections> => {
  const connectionsStats = new Map<string, PropertyStats>();
  const demandsStats = new Map<string, PropertyStats>();
  const patternAvgCache: PatternAverageCache = new Map();
  const customerDemandOverrides = {
    unit: units.customerDemandPerDay,
    decimals: getDecimals(formatting, "customerDemandPerDay") ?? 3,
  };
  const demandsCountOverrides = { isInteger: true, decimals: 0 };

  for (let i = 0; i < customerPoints.length; i++) {
    const cp = customerPoints[i];
    const { demandsCount, patternLabels, averageDemandPerDay } =
      customerPointDemandFacts(
        cp,
        demands,
        patterns,
        units,
        demandAdjustment,
        patternAvgCache,
      );

    updateBooleanStats(connectionsStats, "connected", !!cp.connection, cp.id);

    updateQuantityStats(
      demandsStats,
      "demandsCount",
      demandsCount,
      units,
      formatting,
      cp.id,
      demandsCountOverrides,
    );

    for (const label of patternLabels) {
      updateLinkStats(
        demandsStats,
        "customerPattern",
        label,
        cp.id,
        "constant",
      );
    }

    updateQuantityStats(
      demandsStats,
      "customerDemand",
      averageDemandPerDay,
      units,
      formatting,
      cp.id,
      customerDemandOverrides,
    );

    if (i > 0 && i % BATCH_SIZE === 0) {
      await yieldToMain();
    }
  }

  return {
    connections: Array.from(connectionsStats.values()),
    demands: Array.from(demandsStats.values()),
  };
};

export const computeCustomerPointsSummary = async (
  customerPoints: CustomerPoint[],
  demands: Demands,
  patterns: Patterns,
  units: UnitsSpec,
  formatting: FormattingSpec,
  demandAdjustment?: DemandAdjustment,
): Promise<CustomerPointPropertySummarySections> => {
  const connectionsStats = new Map<string, Accumulator>();
  const demandsStats = new Map<string, Accumulator>();
  const patternAvgCache: PatternAverageCache = new Map();
  const customerDemandOverrides = {
    unit: units.customerDemandPerDay,
    decimals: getDecimals(formatting, "customerDemandPerDay") ?? 3,
  };
  const demandsCountOverrides = { isInteger: true, decimals: 0 };

  for (let i = 0; i < customerPoints.length; i++) {
    const cp = customerPoints[i];
    const { demandsCount, patternLabels, averageDemandPerDay } =
      customerPointDemandFacts(
        cp,
        demands,
        patterns,
        units,
        demandAdjustment,
        patternAvgCache,
      );

    updateBooleanSummary(connectionsStats, "connected", !!cp.connection, cp.id);

    updateQuantitySummary(
      demandsStats,
      "demandsCount",
      demandsCount,
      units,
      formatting,
      cp.id,
      demandsCountOverrides,
    );

    for (const label of patternLabels) {
      updateLinkSummary(
        demandsStats,
        "customerPattern",
        label,
        cp.id,
        "constant",
      );
    }

    updateQuantitySummary(
      demandsStats,
      "customerDemand",
      averageDemandPerDay,
      units,
      formatting,
      cp.id,
      customerDemandOverrides,
    );

    if (i > 0 && i % BATCH_SIZE === 0) {
      await yieldToMain();
    }
  }

  return {
    connections: Array.from(connectionsStats.values()).map(finalizeStats),
    demands: Array.from(demandsStats.values()).map(finalizeStats),
  };
};
