type SQLStatement = {
  bind: (values: unknown[]) => SQLStatement;
  stepReset: () => SQLStatement;
  finalize: () => void;
};

type DB = {
  exec: (
    sql: string,
    opts?: {
      bind?: unknown[];
      returnValue?: "this" | "resultRows" | "saveSql";
      rowMode?: "array" | "object";
    },
  ) => unknown;
  prepare: (sql: string) => SQLStatement;
};

type Settings = Record<string, unknown> & { globalDemandMultiplier?: unknown };

type Adjustment = {
  id: string;
  version: string;
  label: string;
  defaultFactor?: number;
};

type ScenarioRow = {
  scenario_id: string;
  simulation_settings: string | null;
  demand_adjustments: string | null;
  active_demand_adjustment_id: string | null;
};

type MainAdjustments = { adjustments: Adjustment[]; activeId: string };

const BASE = "base";

const readRows = <T>(db: DB, sql: string): T[] =>
  db.exec(sql, { returnValue: "resultRows", rowMode: "object" }) as T[];

const multiplierOf = (settings: Settings): number =>
  typeof settings.globalDemandMultiplier === "number"
    ? settings.globalDemandMultiplier
    : 1;

const hasMultiplier = (settings: Settings): boolean =>
  "globalDemandMultiplier" in settings;

const withoutMultiplier = (settings: Settings): string => {
  const rest: Settings = { ...settings };
  delete rest.globalDemandMultiplier;
  return JSON.stringify(rest);
};

const adjustmentFor = (multiplier: number): Adjustment => ({
  id: crypto.randomUUID(),
  version: crypto.randomUUID(),
  label: `×${multiplier}`,
  defaultFactor: multiplier,
});

const parseJson = (data: string): unknown => {
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
};

const parseSettings = (data: string): Settings | undefined => {
  const parsed = parseJson(data);
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Settings)
    : undefined;
};

const parseAdjustments = (data: string): Adjustment[] | undefined => {
  const parsed = parseJson(data);
  return Array.isArray(parsed) ? (parsed as Adjustment[]) : undefined;
};

const availableActiveId = (
  adjustments: Adjustment[],
  activeId: string | null,
): string =>
  activeId !== null &&
  (activeId === BASE || adjustments.some(({ id }) => id === activeId))
    ? activeId
    : BASE;

const convertMain = (
  db: DB,
): { multiplier: number; main: MainAdjustments | null } | null => {
  const [settingsRow] = readRows<{ data: string }>(
    db,
    "SELECT data FROM simulation_settings WHERE id = 1",
  );
  const [adjustmentsRow] = readRows<{ data: string }>(
    db,
    "SELECT data FROM demand_adjustments WHERE id = 1",
  );
  const [projectRow] = readRows<{ active_demand_adjustment_id: string | null }>(
    db,
    "SELECT active_demand_adjustment_id FROM project WHERE id = 1",
  );
  const storedActiveId = projectRow?.active_demand_adjustment_id ?? null;
  const storedAdjustments = adjustmentsRow
    ? parseAdjustments(adjustmentsRow.data)
    : [];
  const stored =
    adjustmentsRow || storedActiveId !== null
      ? {
          adjustments: storedAdjustments ?? [],
          activeId: availableActiveId(storedAdjustments ?? [], storedActiveId),
        }
      : null;

  if (!settingsRow) return { multiplier: 1, main: stored };
  const settings = parseSettings(settingsRow.data);
  if (!settings) return null;
  const multiplier = multiplierOf(settings);
  if (multiplier === 1) {
    if (hasMultiplier(settings)) {
      db.exec("UPDATE simulation_settings SET data = ? WHERE id = 1", {
        bind: [withoutMultiplier(settings)],
      });
    }
    return { multiplier, main: stored };
  }
  if (!storedAdjustments) return null;

  const added = adjustmentFor(multiplier);
  const adjustments = [...storedAdjustments, added];
  db.exec(
    "INSERT INTO demand_adjustments (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data",
    { bind: [JSON.stringify(adjustments)] },
  );
  db.exec("UPDATE project SET active_demand_adjustment_id = ? WHERE id = 1", {
    bind: [added.id],
  });
  db.exec("UPDATE simulation_settings SET data = ? WHERE id = 1", {
    bind: [withoutMultiplier(settings)],
  });
  return { multiplier, main: { adjustments, activeId: added.id } };
};

type ScenarioUpdate = Pick<
  ScenarioRow,
  "simulation_settings" | "demand_adjustments" | "active_demand_adjustment_id"
>;

const convertScenario = (
  scenario: ScenarioRow,
  mainMultiplier: number,
  main: MainAdjustments | null,
): ScenarioUpdate | null => {
  const settings =
    scenario.simulation_settings === null
      ? null
      : parseSettings(scenario.simulation_settings);
  if (settings === undefined) return null;
  const multiplier = settings ? multiplierOf(settings) : mainMultiplier;
  const converted: ScenarioUpdate =
    settings && hasMultiplier(settings)
      ? { ...scenario, simulation_settings: withoutMultiplier(settings) }
      : scenario;
  const changed = (update: ScenarioUpdate): ScenarioUpdate | null =>
    update === scenario ? null : update;

  if (scenario.demand_adjustments !== null) {
    if (multiplier === 1) return changed(converted);
    const own = parseAdjustments(scenario.demand_adjustments);
    if (!own) return null;
    const added = adjustmentFor(multiplier);
    return {
      ...converted,
      demand_adjustments: JSON.stringify([...own, added]),
      active_demand_adjustment_id: added.id,
    };
  }
  if (multiplier !== mainMultiplier) {
    if (multiplier === 1) {
      return scenario.active_demand_adjustment_id === null
        ? { ...converted, active_demand_adjustment_id: BASE }
        : changed(converted);
    }
    const own = adjustmentFor(multiplier);
    return {
      ...converted,
      demand_adjustments: JSON.stringify([own]),
      active_demand_adjustment_id: own.id,
    };
  }
  if (scenario.active_demand_adjustment_id === null && main) {
    return { ...converted, active_demand_adjustment_id: main.activeId };
  }
  return changed(converted);
};

const convertDemandMultiplierMigration = (db: DB): void => {
  const convertedMain = convertMain(db);
  if (!convertedMain) return;
  const { multiplier, main } = convertedMain;

  const scenarios = readRows<ScenarioRow>(
    db,
    "SELECT scenario_id, simulation_settings, demand_adjustments, active_demand_adjustment_id FROM scenarios ORDER BY rowid",
  );
  const update = db.prepare(
    "UPDATE scenarios SET simulation_settings = ?, demand_adjustments = ?, active_demand_adjustment_id = ? WHERE scenario_id = ?",
  );
  try {
    for (const scenario of scenarios) {
      const converted = convertScenario(scenario, multiplier, main);
      if (!converted) continue;
      update
        .bind([
          converted.simulation_settings,
          converted.demand_adjustments,
          converted.active_demand_adjustment_id,
          scenario.scenario_id,
        ])
        .stepReset();
    }
  } finally {
    update.finalize();
  }
};

export default convertDemandMultiplierMigration;
