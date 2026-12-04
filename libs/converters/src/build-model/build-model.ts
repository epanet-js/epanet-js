import type { Issue } from "../issues";
import type {
  ControlData,
  ControlLinkRef,
  ControlNodeRef,
  CustomAttributeValues,
  FlowModulatedSetpointControlData,
  TankFloatControlData,
  TankLevelControlData,
  TimedSettingControlData,
  VariableSpeedPumpControlData,
  CurvePointData,
  CustomerPointConnectionData,
  CustomerPointData,
  DemandData,
  JunctionData,
  LinkData,
  NetworkData,
  NodeData,
  RuleActionData,
  RuleData,
  RulePremiseData,
  PipeData,
  PumpData,
  ReservoirData,
  TankData,
  ValveData,
  ZoneData,
} from "../network-data";
import { IssueCollector } from "../issues";
import { buildZones } from "./build-zones";
import {
  resolveCustomAttributeValues,
  type CustomAttributePlan,
} from "./custom-attributes";
import {
  buildSelectionSets,
  type BuiltSelectionSet,
  type BuiltSelectionSetGroup,
} from "./build-selection-sets";
import { inferNodeIsActive } from "./active-topology";
import {
  HydraulicModel,
  createEmptyDemands,
  initializeHydraulicModel,
  Asset,
  AssetFactory,
  AssetId,
  CurveId,
  CurvePoint,
  CurveType,
  Demand,
  LinkAsset,
  PatternId,
  PatternType,
  LinkConnections,
  NodeAsset,
  HeadlossFormula,
  ValveKind,
  computeLinkLength,
  LabelManager,
  LabelType,
  ModelFactories,
  Controls,
  AssetType,
  CustomAttribute,
  CustomAttributeAssetType,
  CustomerPointFactory,
  type CustomerPointConnection,
  CustomAttributesDefinition,
  FlowModulatingValveControl,
  LevelOpeningControl,
  LevelSettingControl,
  SimpleControl,
  Tank,
  Valve,
  buildLevelOpening,
  VariableSpeedPumpControl,
  buildControlsLookup,
  buildCustomAttributeId,
  createControlId,
  emptyCustomAttributesDefinition,
  initializeModelFactories,
  setAttributes,
  type PipeMaterial,
  type AssetReference,
  type RuleBasedControl,
  findPipeMaterial,
  isValidPipeMaterialName,
} from "@epanet-js/hydraulic-model";
import { IdGenerator, IdPoolsGenerator } from "@epanet-js/id-generator";
import {
  EpanetUnitSystem,
  ProjectSettings,
  getDefaultRoughness,
  presets,
  withHeadlossDefaults,
  withPressureUnit,
} from "@epanet-js/project-settings";
import { convertTo, type FlowUnit, type Unit } from "@epanet-js/quantity";
import {
  WGS84,
  computeCentroid,
  createProjectionMapper,
  findProjectionByCode,
  type Proj4Projection,
  type Projection,
} from "@epanet-js/projections";
import type { BBox, Position } from "geojson";
import type { Maybe } from "purify-ts/Maybe";
import { getExtent } from "@epanet-js/geometry";

export type BuildModelOptions = {
  projections: Map<string, Proj4Projection>;
  labelMaxLength?: number;
  originalProjection?: Proj4Projection;
};

export type BuildModelResult = {
  hydraulicModel: HydraulicModel;
  selectionSetGroups: BuiltSelectionSetGroup[];
  selectionSets: BuiltSelectionSet[];
  issues: Issue[];
  factories: ModelFactories;
  idGenerator: IdGenerator;
  bounds: Maybe<BBox>;
  projectSettings: Pick<
    ProjectSettings,
    "units" | "defaults" | "headlossFormula" | "formatting" | "projection"
  >;
};

export const buildModel = (
  network: NetworkData,
  { projections, labelMaxLength, originalProjection }: BuildModelOptions,
): BuildModelResult => {
  const headlossFormula: HeadlossFormula = network.headlossFormula ?? "H-W";
  const baseSpec = presets[chooseUnitSystem(network.units.flow)];
  const spec = network.units.pressure
    ? withPressureUnit(baseSpec, network.units.pressure)
    : baseSpec;
  const defaults = withHeadlossDefaults(spec.defaults, headlossFormula);

  const idPools = new IdPoolsGenerator({
    asset: 0,
    customerPoint: 0,
    pattern: 0,
    curve: 0,
    zone: 0,
  });
  const labelManager = new LabelManager();
  const factories = initializeModelFactories({
    idPools,
    labelManager,
  });
  const idGenerator = factories.idGenerator;

  const customAttributes = planCustomAttributes(network);
  const hydraulicModel = initializeHydraulicModel({
    demands: createEmptyDemands(),
    idGenerator,
    customAttributes: customAttributes.definition,
    pipeMaterials: pipeMaterialsOf(network),
  });

  const issues = new IssueCollector();
  const sourceProjection = resolveProjection(network, projections);
  const { toWgs84 } = createProjectionMapper(sourceProjection);

  const patternIdByRef = addPatterns(hydraulicModel, network, {
    idGenerator: idPools.forPool("pattern"),
    labelManager,
    labelMaxLength,
  });

  const curveIdByRef = addCurves(hydraulicModel, network, {
    idGenerator: idPools.forPool("curve"),
    labelManager,
    labelMaxLength,
    toVolume: converterFor(network.units.volume, spec.units.volume),
    toLevel: converterFor(network.units.level, spec.units.initialLevel),
    toFlow: converterFor(network.units.flow, spec.units.flow),
    toHead: converterFor(network.units.elevation, spec.units.head),
  });

  const nodeIdByRef = new Map<string, BuiltNode>();
  const context: NodeContext = {
    labelManager,
    labelMaxLength,
    customAttributeIds: customAttributes.ids,
    toWgs84,
    toElevation: converterFor(network.units.elevation, spec.units.elevation),
    toLevel: converterFor(network.units.level, spec.units.initialLevel),
    toTankDiameter: converterFor(
      network.units.tankDiameter,
      spec.units.tankDiameter,
    ),
    nodeIdByRef,
    toDemand: converterFor(network.units.flow, spec.units.flow),
    patternIdByRef,
    curveIdByRef,
  };

  for (const junctionData of network.junctions) {
    addJunction(hydraulicModel, factories.assetFactory, junctionData, context);
  }

  for (const reservoirData of network.reservoirs) {
    addReservoir(
      hydraulicModel,
      factories.assetFactory,
      reservoirData,
      context,
    );
  }

  for (const tankData of network.tanks) {
    addTank(hydraulicModel, factories.assetFactory, tankData, context);
  }

  const linkContext: LinkContext = {
    ...context,
    linkIdByRef: new Map<string, AssetId>(),
    linkLabelByRef: new Map<string, string>(),
    lengthUnit: spec.units.length,
    defaultRoughness: getDefaultRoughness(headlossFormula),
    toLength: converterFor(network.units.length, spec.units.length),
    toDiameter: converterFor(network.units.diameter, spec.units.diameter),
    toPressure: converterFor(network.units.pressure, spec.units.pressure),
    toFlow: converterFor(network.units.flow, spec.units.flow),
  };

  for (const pipeData of network.pipes) {
    addPipe(hydraulicModel, factories.assetFactory, pipeData, linkContext);
  }

  for (const pumpData of network.pumps) {
    addPump(hydraulicModel, factories.assetFactory, pumpData, linkContext);
  }

  for (const valveData of network.valves) {
    addValve(
      hydraulicModel,
      factories.assetFactory,
      valveData,
      linkContext,
      issues,
    );
  }

  addCustomerPoints(hydraulicModel, network.customerPoints, issues, {
    nodeIdByRef: linkContext.nodeIdByRef,
    linkIdByRef: linkContext.linkIdByRef,
    customerPointFactory: factories.customerPointFactory,
    labelManager,
    labelMaxLength,
    customAttributeIds: customAttributes.ids,
    toWgs84,
    toCustomerDemand: converterFor(
      network.units.customerDemand ?? network.units.flow,
      spec.units.customerDemand,
    ),
    patternIdByRef,
  });

  deactivateStrandedNodes(hydraulicModel, network, linkContext);

  addControls(hydraulicModel, network, linkContext, issues);
  addRules(hydraulicModel, network, linkContext, issues);

  const { zones } = buildZones(
    reprojectZones(network.zones, toWgs84),
    factories.zoneFactory,
    customAttributes.ids.get("zone"),
  );
  hydraulicModel.zones = zones;

  const { selectionSetGroups, selectionSets } = buildSelectionSets(
    network.selectionSetGroups,
    network.selectionSets,
    {
      nodeIdByRef: (ref) => nodeIdByRef.get(ref)?.id,
      linkIdByRef: (ref) => linkContext.linkIdByRef.get(ref),
    },
    issues,
  );

  return {
    hydraulicModel,
    selectionSetGroups,
    selectionSets,
    issues: issues.build(),
    factories,
    idGenerator,
    bounds: getExtent(
      [...hydraulicModel.assets.values()].map((a) => a.feature),
    ),
    projectSettings: {
      units: spec.units,
      defaults,
      headlossFormula,
      formatting: { decimals: spec.decimals, defaultDecimals: 3 },
      projection: originalProjection ?? sourceProjection,
    },
  };
};

type CustomAttributeIds = Map<CustomAttributeAssetType, CustomAttributePlan>;

const customAttributeAssetTypes: CustomAttributeAssetType[] = [
  "junction",
  "reservoir",
  "tank",
  "pipe",
  "pump",
  "valve",
  "customerPoint",
  "zone",
];

const planCustomAttributes = (
  network: NetworkData,
): { definition: CustomAttributesDefinition; ids: CustomAttributeIds } => {
  const carriedByType = new Map<CustomAttributeAssetType, Set<string>>(
    customAttributeAssetTypes.map((type) => [type, new Set<string>()]),
  );

  const collect = (
    type: CustomAttributeAssetType,
    records: { customAttributes?: CustomAttributeValues }[],
  ) => {
    const carried = carriedByType.get(type) as Set<string>;
    for (const record of records) {
      for (const ref of Object.keys(record.customAttributes ?? {})) {
        carried.add(ref);
      }
    }
  };

  collect("junction", network.junctions);
  collect("reservoir", network.reservoirs);
  collect("tank", network.tanks);
  collect("pipe", network.pipes);
  collect("pump", network.pumps);
  collect("valve", network.valves);
  collect("customerPoint", network.customerPoints);
  collect("zone", network.zones);

  let definition = emptyCustomAttributesDefinition();
  const ids: CustomAttributeIds = new Map();
  let seed = 1;

  for (const type of customAttributeAssetTypes) {
    const carried = carriedByType.get(type) as Set<string>;
    const attributes: CustomAttribute[] = [];
    const plan: CustomAttributePlan = new Map();

    for (const { ref, name, type: valueType } of network.customAttributes) {
      if (!carried.has(ref)) continue;

      const id = buildCustomAttributeId(seed++);
      plan.set(ref, { id, type: valueType });
      attributes.push({ id, label: name, type: valueType });
    }

    ids.set(type, plan);
    if (attributes.length > 0) {
      definition = setAttributes(definition, type, attributes);
    }
  }

  return { definition, ids };
};

const resolveCustomAttributes = (
  values: CustomAttributeValues | undefined,
  plan: CustomAttributePlan | undefined,
): Record<string, string | number> | undefined => {
  if (values === undefined || plan === undefined) return undefined;

  return Object.fromEntries(
    resolveCustomAttributeValues({ customAttributes: values }, plan),
  );
};

const reprojectZones = (
  zones: ZoneData[],
  toWgs84: (coordinates: Position) => Position,
): ZoneData[] =>
  zones.map((zone) => ({
    ...zone,
    polygons: zone.polygons.map((polygon) =>
      polygon.map((ring) => ring.map(toWgs84)),
    ),
  }));

const resolveProjection = (
  network: NetworkData,
  projections: Map<string, Proj4Projection>,
): Projection => {
  const { crs } = network;
  if (crs.type === "xy-grid") return xyGridAround(network);
  if (crs.type !== "epsg") return WGS84;

  return findProjectionByCode(String(crs.code), projections) ?? WGS84;
};

const xyGridAround = (network: NetworkData): Projection => {
  const positions: Position[] = [];
  for (const nodes of [network.junctions, network.reservoirs, network.tanks]) {
    for (const node of nodes) positions.push(node.coordinates);
  }
  for (const links of [network.pipes, network.pumps, network.valves]) {
    for (const link of links) {
      for (const vertex of link.vertices ?? []) positions.push(vertex);
    }
  }

  return {
    type: "xy-grid",
    id: "xy-grid",
    name: "XY Grid",
    centroid: computeCentroid(positions),
  };
};

type BuiltNode = { id: AssetId; coordinates: Position };

type NodeContext = {
  labelManager: LabelManager;
  labelMaxLength?: number;
  customAttributeIds: CustomAttributeIds;
  toWgs84: (coordinates: Position) => Position;
  toElevation: (value: number) => number;
  toLevel: (value: number) => number;
  toTankDiameter: (value: number) => number;
  toDemand: (value: number) => number;
  nodeIdByRef: Map<string, BuiltNode>;
  curveIdByRef: Map<string, CurveId>;
  patternIdByRef: Map<string, PatternId>;
};

type LinkContext = NodeContext & {
  linkIdByRef: Map<string, AssetId>;
  linkLabelByRef: Map<string, string>;
  lengthUnit: Unit;
  defaultRoughness: number;
  toLength: (value: number) => number;
  toDiameter: (value: number) => number;
  toPressure: (value: number) => number;
  toFlow: (value: number) => number;
};

type LinkGeometry = {
  coordinates: Position[];
  connections: LinkConnections;
};

const addJunction = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  junctionData: JunctionData,
  context: NodeContext,
) => {
  const junction = assetFactory.createJunction({
    ...nodeProperties(junctionData, "junction", context),
  });

  registerNode(hydraulicModel, junction, junctionData.ref, context);
  hydraulicModel.demands.junctions.set(
    junction.id,
    demandsOf(junctionData.demands, context.toDemand, context.patternIdByRef),
  );
};

const demandsOf = (
  demands: DemandData[] | undefined,
  toDemand: (value: number) => number,
  patternIdByRef: Map<string, PatternId>,
): Demand[] =>
  (demands ?? []).map(({ baseDemand, patternRef }) => {
    const patternId =
      patternRef === undefined ? undefined : patternIdByRef.get(patternRef);

    return {
      baseDemand: toDemand(baseDemand),
      ...(patternId === undefined ? {} : { patternId }),
    };
  });

const customerPointConnectionOf = (
  { pipeRef, nodeRef, snapPoint }: CustomerPointConnectionData,
  hydraulicModel: HydraulicModel,
  { linkIdByRef, nodeIdByRef, toWgs84 }: CustomerPointContext,
): CustomerPointConnection | undefined => {
  const pipeId = linkIdByRef.get(pipeRef);
  const node = nodeIdByRef.get(nodeRef);
  if (pipeId === undefined || node === undefined) return undefined;

  const isPipe = hydraulicModel.assets.get(pipeId)?.type === "pipe";
  const isJunction = hydraulicModel.assets.get(node.id)?.type === "junction";
  if (!isPipe || !isJunction) return undefined;

  return {
    pipeId,
    junctionId: node.id,
    snapPoint: snapPoint === undefined ? node.coordinates : toWgs84(snapPoint),
  };
};

type CustomerPointContext = {
  nodeIdByRef: Map<string, BuiltNode>;
  linkIdByRef: Map<string, AssetId>;
  customerPointFactory: CustomerPointFactory;
  labelManager: LabelManager;
  labelMaxLength?: number;
  customAttributeIds: CustomAttributeIds;
  toWgs84: (coordinates: Position) => Position;
  toCustomerDemand: (value: number) => number;
  patternIdByRef: Map<string, PatternId>;
};

const addCustomerPoints = (
  hydraulicModel: HydraulicModel,
  customerPoints: CustomerPointData[],
  issues: IssueCollector,
  context: CustomerPointContext,
) => {
  const customAttributeIds = context.customAttributeIds.get("customerPoint");

  for (const customerPointData of customerPoints) {
    const customerPoint = context.customerPointFactory.create(
      context.toWgs84(customerPointData.coordinates),
      resolveLabel(
        context.labelManager,
        customerPointData,
        "customerPoint",
        context.labelMaxLength,
      ),
    );

    const values = resolveCustomAttributes(
      customerPointData.customAttributes,
      customAttributeIds,
    );
    for (const [id, value] of Object.entries(values ?? {})) {
      customerPoint.setProperty(id, value);
    }

    if (customerPointData.connection !== undefined) {
      const connection = customerPointConnectionOf(
        customerPointData.connection,
        hydraulicModel,
        context,
      );
      if (connection === undefined) {
        issues.add({
          code: "customerPointConnectionUnresolved",
          severity: "warning",
          ref: customerPointData.ref,
          label: customerPoint.label,
        });
      } else {
        customerPoint.connect(connection);
        hydraulicModel.customerPointsLookup.addConnection(customerPoint);
      }
    }

    hydraulicModel.customerPoints.set(customerPoint.id, customerPoint);
    hydraulicModel.demands.customerPoints.set(
      customerPoint.id,
      demandsOf(
        customerPointData.demands,
        context.toCustomerDemand,
        context.patternIdByRef,
      ),
    );
  }
};

type PatternContext = {
  idGenerator: IdGenerator;
  labelManager: LabelManager;
  labelMaxLength?: number;
};

const addPatterns = (
  hydraulicModel: HydraulicModel,
  { patterns, reservoirs, pumps }: NetworkData,
  { idGenerator, labelManager, labelMaxLength }: PatternContext,
): Map<string, PatternId> => {
  const typeByRef = patternTypesByRef(reservoirs, pumps);
  const patternIdByRef = new Map<string, PatternId>();

  for (const patternData of patterns) {
    const id = idGenerator.newId();
    const stated = resolveLabel(
      labelManager,
      patternData,
      "pattern",
      labelMaxLength,
    );
    if (stated !== undefined) labelManager.register(stated, "pattern", id);

    hydraulicModel.patterns.set(id, {
      id,
      label: stated ?? labelManager.generateFor("pattern", id),
      type: typeByRef.get(patternData.ref) ?? "demand",
      multipliers: patternData.multipliers,
    });
    patternIdByRef.set(patternData.ref, id);
  }

  return patternIdByRef;
};

const patternTypesByRef = (
  reservoirs: ReservoirData[],
  pumps: PumpData[],
): Map<string, PatternType> => {
  const types = new Map<string, PatternType>();

  for (const { headPatternRef } of reservoirs) {
    if (headPatternRef !== undefined)
      types.set(headPatternRef, "reservoirHead");
  }
  for (const { speedPatternRef } of pumps) {
    if (speedPatternRef !== undefined) types.set(speedPatternRef, "pumpSpeed");
  }

  return types;
};

const addReservoir = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  reservoirData: ReservoirData,
  context: NodeContext,
) => {
  const { head, headPatternRef } = reservoirData;
  const headPatternId =
    headPatternRef === undefined
      ? undefined
      : context.patternIdByRef.get(headPatternRef);

  const reservoir = assetFactory.createReservoir({
    ...nodeProperties(reservoirData, "reservoir", context),
    head: head === undefined ? undefined : context.toElevation(head),
    headPatternId,
  });

  registerNode(hydraulicModel, reservoir, reservoirData.ref, context);
};

const addTank = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  tankData: TankData,
  context: NodeContext,
) => {
  const { toLevel, toTankDiameter } = context;

  const tank = assetFactory.createTank({
    ...nodeProperties(tankData, "tank", context),
    minLevel: converted(tankData.minLevel, toLevel),
    initialLevel: converted(tankData.initialLevel, toLevel),
    maxLevel: converted(tankData.maxLevel, toLevel),
    diameter: converted(tankData.diameter, toTankDiameter),
    minVolume: tankData.minVolume,
    overflow: tankData.overflow,
    volumeCurveId:
      tankData.volumeCurveRef === undefined
        ? undefined
        : context.curveIdByRef.get(tankData.volumeCurveRef),
  });

  registerNode(hydraulicModel, tank, tankData.ref, context);
};

const registerNode = (
  hydraulicModel: HydraulicModel,
  node: NodeAsset,
  ref: string,
  { nodeIdByRef }: NodeContext,
) => {
  hydraulicModel.assets.set(node.id, node);
  hydraulicModel.assetIndex.addNode(node.id);
  nodeIdByRef.set(ref, { id: node.id, coordinates: node.coordinates });
};

const addPipe = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  pipeData: PipeData,
  context: LinkContext,
) => {
  const geometry = linkGeometry(pipeData, context);
  if (geometry === null) return;

  const pipe = assetFactory.createPipe({
    ...linkProperties(pipeData, "pipe", geometry, context),
    length: converted(pipeData.length, context.toLength),
    diameter: converted(pipeData.diameter, context.toDiameter),
    roughness: pipeData.roughness,
    minorLoss: pipeData.minorLoss,
    material: pipeData.material,
    year: pipeData.year,
    initialStatus: pipeData.initialStatus,
  });

  if (pipe.length === null) {
    pipe.setProperty("length", computeLinkLength(pipe, context.lengthUnit));

    if (pipe.roughness === null) {
      pipe.setProperty("roughness", context.defaultRoughness);
    }
  }

  registerLink(
    hydraulicModel,
    pipe,
    pipeData.ref,
    geometry.connections,
    context,
  );
};

const addPump = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  pumpData: PumpData,
  context: LinkContext,
) => {
  const geometry = linkGeometry(pumpData, context);
  if (geometry === null) return;

  const curveId =
    pumpData.curveRef === undefined
      ? undefined
      : context.curveIdByRef.get(pumpData.curveRef);

  const efficiencyCurveId =
    pumpData.efficiencyCurveRef === undefined
      ? undefined
      : context.curveIdByRef.get(pumpData.efficiencyCurveRef);

  const pump = assetFactory.createPump({
    ...linkProperties(pumpData, "pump", geometry, context),
    speed: pumpData.speed,
    speedPatternId:
      pumpData.speedPatternRef === undefined
        ? undefined
        : context.patternIdByRef.get(pumpData.speedPatternRef),
    initialStatus: pumpData.initialStatus,
    ...(curveId === undefined
      ? {}
      : { definitionType: "curveId" as const, curveId }),
    ...(efficiencyCurveId === undefined ? {} : { efficiencyCurveId }),
  });

  registerLink(
    hydraulicModel,
    pump,
    pumpData.ref,
    geometry.connections,
    context,
  );
};

type CurveContext = {
  idGenerator: IdGenerator;
  labelManager: LabelManager;
  labelMaxLength?: number;
  toVolume: (value: number) => number;
  toLevel: (value: number) => number;
  toFlow: (value: number) => number;
  toHead: (value: number) => number;
};

const addCurves = (
  hydraulicModel: HydraulicModel,
  { curves, pumps, tanks, valves }: NetworkData,
  context: CurveContext,
): Map<string, CurveId> => {
  const { idGenerator, labelManager, labelMaxLength } = context;
  const typeByRef = curveTypesByRef(pumps, tanks, valves);
  const curveIdByRef = new Map<string, CurveId>();

  for (const curveData of curves) {
    const id = idGenerator.newId();
    const stated = resolveLabel(
      labelManager,
      curveData,
      "curve",
      labelMaxLength,
    );
    if (stated !== undefined) labelManager.register(stated, "curve", id);

    const type = typeByRef.get(curveData.ref);

    hydraulicModel.curves.set(id, {
      id,
      label: stated ?? labelManager.generateFor("curve", id),
      ...(type === undefined ? {} : { type }),
      points: curvePoints(curveData.points, type, context),
    });
    curveIdByRef.set(curveData.ref, id);
  }

  return curveIdByRef;
};

const curvePoints = (
  points: CurvePointData[],
  type: CurveType | undefined,
  { toVolume, toLevel, toFlow, toHead }: CurveContext,
): CurvePoint[] => {
  if (type === "valve") return points.map(({ x, y }) => ({ x, y }));

  if (type === "efficiency")
    return points.map(({ x, y }) => ({ x: toFlow(x), y }));

  const [toX, toY] = type === "volume" ? [toLevel, toVolume] : [toFlow, toHead];

  return points.map(({ x, y }) => ({ x: toX(x), y: toY(y) }));
};

const curveTypesByRef = (
  pumps: PumpData[],
  tanks: TankData[],
  valves: ValveData[],
): Map<string, CurveType> => {
  const types = new Map<string, CurveType>();

  for (const { curveRef, efficiencyCurveRef } of pumps) {
    if (curveRef !== undefined) types.set(curveRef, "pump");
    if (efficiencyCurveRef !== undefined) {
      types.set(efficiencyCurveRef, "efficiency");
    }
  }
  for (const { volumeCurveRef } of tanks) {
    if (volumeCurveRef !== undefined) types.set(volumeCurveRef, "volume");
  }
  for (const { curveRef } of valves) {
    if (curveRef !== undefined) types.set(curveRef, "valve");
  }

  return types;
};

const addValve = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  valveData: ValveData,
  context: LinkContext,
  issues: IssueCollector,
) => {
  const geometry = linkGeometry(valveData, context);
  if (geometry === null) return;

  const kind = valveKindOf(valveData);
  const targetNodeId = remoteTargetOf(valveData, kind, context);
  const curveId =
    kind === "pcv" && valveData.curveRef !== undefined
      ? context.curveIdByRef.get(valveData.curveRef)
      : undefined;
  const valve = assetFactory.createValve({
    ...linkProperties(valveData, "valve", geometry, context),
    kind,
    setting: converted(valveData.setting, settingConverterFor(kind, context)),
    diameter: converted(valveData.diameter, context.toDiameter),
    minorLoss: valveData.minorLoss,
    initialStatus: valveData.initialStatus,
    ...(targetNodeId === undefined ? {} : { targetNodeId }),
    ...(curveId === undefined ? {} : { curveId }),
  });

  registerLink(
    hydraulicModel,
    valve,
    valveData.ref,
    geometry.connections,
    context,
  );

  const remoteSetpointIssue = remoteSetpointIssueOf(
    valveData,
    kind,
    targetNodeId,
  );
  if (remoteSetpointIssue !== undefined) {
    issues.add({
      code: remoteSetpointIssue,
      severity: "warning",
      ref: valveData.ref,
      label: valve.label,
    });
  }
};

const remoteSetpointIssueOf = (
  { targetNodeRef }: ValveData,
  kind: ValveKind,
  targetNodeId: AssetId | undefined,
): "remoteSetpointPsvUnsupported" | "remoteSetpointNodeMissing" | undefined => {
  if (targetNodeRef === undefined) return undefined;
  if (kind === "psv") return "remoteSetpointPsvUnsupported";

  const isMissingNode = kind === "prv" && targetNodeId === undefined;
  return isMissingNode ? "remoteSetpointNodeMissing" : undefined;
};

const remoteTargetOf = (
  { targetNodeRef }: ValveData,
  kind: ValveKind,
  { nodeIdByRef }: LinkContext,
): AssetId | undefined => {
  if (targetNodeRef === undefined) return undefined;

  const target = nodeIdByRef.get(targetNodeRef);
  return kind === "prv" ? target?.id : undefined;
};

const unknownValveFallback = "tcv" as const satisfies ValveKind;

const valveKindOf = ({ kind }: ValveData): ValveKind =>
  kind === "unknown" ? unknownValveFallback : kind;

const settingConverterFor = (
  kind: ValveKind,
  { toPressure, toFlow }: LinkContext,
): ((value: number) => number) => {
  if (kind === "prv" || kind === "psv" || kind === "pbv") return toPressure;
  if (kind === "fcv") return toFlow;

  return (value) => value;
};

const linkGeometry = (
  linkData: LinkData,
  { nodeIdByRef, toWgs84 }: LinkContext,
): LinkGeometry | null => {
  const start = nodeIdByRef.get(linkData.startNodeRef);
  const end = nodeIdByRef.get(linkData.endNodeRef);
  if (start === undefined || end === undefined) return null;

  const vertices = (linkData.vertices ?? []).map(toWgs84);

  return {
    coordinates: [start.coordinates, ...vertices, end.coordinates],
    connections: [start.id, end.id],
  };
};

const linkProperties = (
  linkData: LinkData,
  type: AssetType,
  { coordinates, connections }: LinkGeometry,
  { labelManager, labelMaxLength, customAttributeIds }: LinkContext,
) => ({
  label: resolveLabel(labelManager, linkData, type, labelMaxLength),
  coordinates,
  connections,
  isActive: linkData.isActive,
  customAttributes: resolveCustomAttributes(
    linkData.customAttributes,
    customAttributeIds.get(type),
  ),
});

const registerLink = (
  hydraulicModel: HydraulicModel,
  link: LinkAsset,
  ref: string,
  connections: LinkConnections,
  { linkIdByRef, linkLabelByRef }: LinkContext,
) => {
  hydraulicModel.assets.set(link.id, link);
  hydraulicModel.assetIndex.addLink(link.id);
  hydraulicModel.topology.addLink(link.id, connections[0], connections[1]);
  linkIdByRef.set(ref, link.id);
  linkLabelByRef.set(ref, link.label);
};

const deactivateStrandedNodes = (
  hydraulicModel: HydraulicModel,
  network: NetworkData,
  { nodeIdByRef }: LinkContext,
): void => {
  const { topology, assets } = hydraulicModel;
  const candidates = new Set<AssetId>();

  for (const link of [...network.pipes, ...network.pumps, ...network.valves]) {
    if (link.isActive !== false) continue;

    for (const ref of [link.startNodeRef, link.endNodeRef]) {
      const built = nodeIdByRef.get(ref);
      if (built !== undefined) candidates.add(built.id);
    }
  }

  const noDeletions = new Set<AssetId>();
  const noNewAssets: Asset[] = [];

  for (const nodeId of candidates) {
    const node = assets.get(nodeId) as NodeAsset;
    if (inferNodeIsActive(node, noDeletions, noNewAssets, topology, assets))
      continue;

    node.setProperty("isActive", false);
  }
};

const addControls = (
  hydraulicModel: HydraulicModel,
  { controls }: NetworkData,
  context: LinkContext,
  issues: IssueCollector,
): void => {
  const built: Controls = [];

  for (const controlData of controls) {
    const raw = rawControlsFor(controlData, hydraulicModel, context, issues);
    if (raw !== undefined) {
      hydraulicModel.rawControls.simple.push(...raw);
      continue;
    }

    const control = controlOf(controlData, hydraulicModel, context, issues);
    if (control === undefined) continue;

    built.push(control);
  }

  hydraulicModel.controls = built;
  hydraulicModel.controlsLookup = buildControlsLookup(built);
};

const controlOf = (
  controlData: ControlData,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
  issues: IssueCollector,
):
  | LevelSettingControl
  | VariableSpeedPumpControl
  | FlowModulatingValveControl
  | LevelOpeningControl
  | undefined => {
  switch (controlData.type) {
    case "tankLevel":
      return tankLevelControlOf(controlData, context);
    case "tankFloat":
      return tankFloatControlOf(controlData, hydraulicModel, context, issues);
    case "variableSpeedPump":
      return variableSpeedPumpControlOf(controlData, context, issues);
    case "flowModulatedSetpoint":
      return flowModulatingValveControlOf(
        controlData,
        hydraulicModel,
        context,
        issues,
      );
    default:
      return undefined;
  }
};

const rawControlsFor = (
  controlData: ControlData,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
  issues: IssueCollector,
): SimpleControl[] | undefined => {
  const linkId = context.linkIdByRef.get(controlData.link.ref);
  if (linkId === undefined) return [];

  switch (controlData.type) {
    case "timedSetting":
      reportScheduledRemoteTarget(
        controlData,
        linkId,
        hydraulicModel,
        context,
        issues,
      );
      return scheduleRows(controlData, linkId, hydraulicModel, context);
    case "tankLevel":
      return controlData.link.kind === "pump"
        ? undefined
        : levelRows(controlData, linkId, hydraulicModel, context);
    case "variableSpeedPump":
    case "flowModulatedSetpoint":
    case "tankFloat":
      return undefined;
    default:
      return [];
  }
};

const reportScheduledRemoteTarget = (
  { link }: TimedSettingControlData,
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
  issues: IssueCollector,
): void => {
  const asset = hydraulicModel.assets.get(linkId);
  if (asset?.type !== "valve" || (asset as Valve).targetNodeId === undefined)
    return;

  issues.add({
    code: "remoteSetpointScheduleUnsupported",
    severity: "warning",
    ref: link.ref,
    label: context.linkLabelByRef.get(link.ref),
  });
};

const linkRow = (
  linkId: AssetId,
  action: string,
  condition?: { nodeId: AssetId; direction: "ABOVE" | "BELOW"; level: number },
): SimpleControl =>
  condition === undefined
    ? {
        template: `LINK {{0}} ${action}`,
        assetReferences: [{ assetId: linkId, isActionTarget: true }],
      }
    : {
        template: `LINK {{0}} ${action} IF NODE {{1}} ${condition.direction} ${condition.level}`,
        assetReferences: [
          { assetId: linkId, isActionTarget: true },
          { assetId: condition.nodeId, isActionTarget: false },
        ],
      };

const scheduleRows = (
  { steps }: TimedSettingControlData,
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): SimpleControl[] => {
  const convert = settingConverter(linkId, hydraulicModel, context);
  if (convert === undefined) return [];

  return steps.map((step) =>
    linkRow(
      linkId,
      `${
        "setting" in step
          ? String(convert(step.setting))
          : step.status.toUpperCase()
      } AT TIME ${asClockTime(step.time)}`,
    ),
  );
};

const addRules = (
  hydraulicModel: HydraulicModel,
  { rules }: NetworkData,
  context: LinkContext,
  issues: IssueCollector,
): void => {
  const takenIds = new Set<string>();

  for (const ruleData of rules) {
    const rule = ruleOf(ruleData, takenIds, hydraulicModel, context);
    if (rule !== undefined) {
      hydraulicModel.rawControls.rules.push(rule);
      continue;
    }

    const [action] = ruleData.actions;
    issues.add({
      code: "controlScriptUnsupported",
      severity: "warning",
      ref: action?.link.ref,
      label: action && context.linkLabelByRef.get(action.link.ref),
    });
  }
};

const ruleIdMaxLength = 31;
const alwaysTrue = "SYSTEM TIME >= 0";
const ruleOperators = {
  "<": "<",
  "<=": "<=",
  "=": "=",
  ">=": ">=",
  ">": ">",
  "!=": "<>",
};

const ruleOf = (
  { name, premises, actions, priority }: RuleData,
  takenIds: Set<string>,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): RuleBasedControl | undefined => {
  const assetReferences: AssetReference[] = [];
  const placeholderFor = (assetId: AssetId, isActionTarget: boolean) => {
    assetReferences.push({ assetId, isActionTarget });
    return `{{${assetReferences.length - 1}}}`;
  };

  const conditions: string[] = [];
  for (const premise of premises) {
    const condition = ruleCondition(premise, placeholderFor, context);
    if (condition === undefined) return undefined;
    conditions.push(condition);
  }
  if (conditions.length === 0) conditions.push(alwaysTrue);

  const settings: string[] = [];
  for (const action of actions) {
    const setting = ruleAction(action, placeholderFor, hydraulicModel, context);
    if (setting === undefined) return undefined;
    settings.push(setting);
  }
  if (settings.length === 0) return undefined;

  return {
    ruleId: freeRuleId(name, takenIds),
    template: [
      "RULE {{id}}",
      ...conditions.map(
        (text, index) => `${index === 0 ? "IF" : "AND"} ${text}`,
      ),
      ...settings.map(
        (text, index) => `${index === 0 ? "THEN" : "AND"} ${text}`,
      ),
      ...(priority === undefined ? [] : [`PRIORITY ${priority}`]),
    ].join("\n"),
    assetReferences,
  };
};

const freeRuleId = (name: string, takenIds: Set<string>): string => {
  const base =
    name.replace(/[\s;"]+/g, "_").slice(0, ruleIdMaxLength) || "RULE";
  let id = base;
  for (let count = 2; takenIds.has(id.toUpperCase()); count++) {
    const suffix = `_${count}`;
    id = `${base.slice(0, ruleIdMaxLength - suffix.length)}${suffix}`;
  }
  takenIds.add(id.toUpperCase());
  return id;
};

const ruleCondition = (
  premise: RulePremiseData,
  placeholderFor: (assetId: AssetId, isActionTarget: boolean) => string,
  context: LinkContext,
): string | undefined => {
  switch (premise.subject) {
    case "node": {
      const node = context.nodeIdByRef.get(premise.node.ref);
      if (node === undefined) return undefined;

      const convert = {
        pressure: context.toPressure,
        head: context.toElevation,
        level: context.toLevel,
        demand: context.toDemand,
      }[premise.quantity];
      return `NODE ${placeholderFor(node.id, false)} ${premise.quantity.toUpperCase()} ${ruleOperators[premise.operator]} ${convert(premise.value)}`;
    }
    case "linkFlow": {
      const linkId = context.linkIdByRef.get(premise.link.ref);
      if (linkId === undefined) return undefined;

      return `LINK ${placeholderFor(linkId, false)} FLOW ${ruleOperators[premise.operator]} ${context.toFlow(premise.value)}`;
    }
    case "linkStatus": {
      const linkId = context.linkIdByRef.get(premise.link.ref);
      if (linkId === undefined) return undefined;

      return `LINK ${placeholderFor(linkId, false)} STATUS IS ${premise.status.toUpperCase()}`;
    }
    case "clockTime":
      return `SYSTEM CLOCKTIME ${ruleOperators[premise.operator]} ${asClockTime(premise.value)}`;
    case "elapsedTime":
      return `SYSTEM TIME ${ruleOperators[premise.operator]} ${asClockTime(premise.value)}`;
  }
};

const ruleAction = (
  action: RuleActionData,
  placeholderFor: (assetId: AssetId, isActionTarget: boolean) => string,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): string | undefined => {
  const linkId = context.linkIdByRef.get(action.link.ref);
  if (linkId === undefined) return undefined;

  const link = `LINK ${placeholderFor(linkId, true)}`;
  if ("status" in action) {
    if (action.status === "closed") return `${link} STATUS IS CLOSED`;

    const reopened = openAction(linkId, hydraulicModel);
    return reopened === "OPEN"
      ? `${link} STATUS IS OPEN`
      : `${link} SETTING IS ${reopened}`;
  }

  const convert = settingConverter(linkId, hydraulicModel, context);
  return convert === undefined
    ? undefined
    : `${link} SETTING IS ${convert(action.setting)}`;
};

const levelRows = (
  { tankRef, on, off }: TankLevelControlData,
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): SimpleControl[] => {
  const tank = context.nodeIdByRef.get(tankRef);
  if (tank === undefined) return [];

  const onAction =
    "status" in on ? openAction(linkId, hydraulicModel) : String(on.setting);

  return [
    linkRow(linkId, onAction, {
      nodeId: tank.id,
      direction: "BELOW",
      level: context.toLevel(on.level),
    }),
    linkRow(linkId, "CLOSED", {
      nodeId: tank.id,
      direction: "ABOVE",
      level: context.toLevel(off.level),
    }),
  ];
};

// A valve reopens to the position the source gave it, not to no loss at all —
// EPANET reads a bare OPEN on a throttle as "ignore the setting".
const openAction = (
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
): string => {
  const link = hydraulicModel.assets.get(linkId);
  if (link === undefined || link.type !== "valve") return "OPEN";

  const { setting } = link as Valve;
  return setting == null ? "OPEN" : String(setting);
};

const settingConverter = (
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): ((value: number) => number) | undefined => {
  const link = hydraulicModel.assets.get(linkId);
  if (link === undefined) return undefined;
  if (link.type !== "valve") return (value) => value;

  return settingConverterFor((link as Valve).kind, context);
};

const asClockTime = (seconds: number): string => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  return `${hours}:${String(minutes).padStart(2, "0")}`;
};

const variableSpeedPumpControlOf = (
  control: VariableSpeedPumpControlData,
  context: LinkContext,
  issues: IssueCollector,
): VariableSpeedPumpControl | undefined => {
  const { linkIdByRef } = context;
  const linkId = linkIdByRef.get(control.link.ref);
  const targetId = targetIdOf(control.target, context);
  const tankLevels = tankLevelsOf(control, context);
  if (linkId === undefined || targetId === undefined || tankLevels === null) {
    issues.add({
      code: "pumpSpeedControlUnsupported",
      severity: "warning",
      ref: control.link.ref,
      label: context.linkLabelByRef.get(control.link.ref),
    });
    return undefined;
  }

  const convert = targetConverterFor(control.quantity, context);
  const laggedPumpIds = control.laggedPumpRefs.flatMap((ref) => {
    const id = linkIdByRef.get(ref);
    return id === undefined ? [] : [id];
  });

  return {
    id: createControlId(),
    type: "variable-speed-pump",
    linkId,
    quantity: control.quantity,
    targetId,
    target: convert(control.value),
    minSpeed: control.minSpeed,
    maxSpeed: control.maxSpeed,
    laggedPumpIds,
    schedule: control.schedule.map(({ time, target }) => ({
      time,
      target: convert(target),
    })),
    ...(tankLevels === undefined ? {} : { tankLevels }),
  };
};

const targetIdOf = (
  target: ControlNodeRef | ControlLinkRef,
  { linkIdByRef, nodeIdByRef }: LinkContext,
): AssetId | undefined =>
  target.kind === "pipe" || target.kind === "pump" || target.kind === "valve"
    ? linkIdByRef.get(target.ref)
    : nodeIdByRef.get(target.ref)?.id;

const tankLevelsOf = (
  { tankLevels }: VariableSpeedPumpControlData,
  { nodeIdByRef, toLevel }: LinkContext,
): VariableSpeedPumpControl["tankLevels"] | null => {
  if (tankLevels === undefined) return undefined;

  const tank = nodeIdByRef.get(tankLevels.tankRef);
  if (tank === undefined) return null;

  return {
    tankId: tank.id,
    onLevel: toLevel(tankLevels.onLevel),
    offLevel: toLevel(tankLevels.offLevel),
  };
};

const targetConverterFor = (
  quantity: VariableSpeedPumpControlData["quantity"],
  { toPressure, toLevel, toFlow }: LinkContext,
): ((value: number) => number) => {
  switch (quantity) {
    case "pressure":
      return toPressure;
    case "level":
      return toLevel;
    case "flow":
      return toFlow;
  }
};

const flowModulatingValveControlOf = (
  control: FlowModulatedSetpointControlData,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
  issues: IssueCollector,
): FlowModulatingValveControl | undefined => {
  const { linkIdByRef, toFlow, toPressure } = context;
  const linkId = linkIdByRef.get(control.link.ref);
  const valve =
    linkId === undefined ? undefined : hydraulicModel.assets.get(linkId);
  const sensorLinkId = linkIdByRef.get(control.source.ref);
  const isPrv = valve?.type === "valve" && (valve as Valve).kind === "prv";
  if (
    linkId === undefined ||
    !isPrv ||
    sensorLinkId === undefined ||
    control.points.length === 0
  ) {
    issues.add({
      code: "flowModulatedSetpointUnsupported",
      severity: "warning",
      ref: control.link.ref,
      label: context.linkLabelByRef.get(control.link.ref),
    });
    return undefined;
  }

  const prv = valve as Valve;
  const points = control.points.map(({ flow, pressure }) => ({
    flow: toFlow(flow),
    pressure: toPressure(pressure),
  }));
  prv.setProperty("setting", points[0].pressure);

  return {
    id: createControlId(),
    type: "flow-modulating-valve",
    linkId,
    points,
    interpolate: control.interpolation !== "step",
    sensorLinkId,
    controlNodeId: prv.targetNodeId ?? prv.connections[1],
  };
};

const tankLevelControlOf = (
  { link, tankRef, on, off }: TankLevelControlData,
  { linkIdByRef, nodeIdByRef, toLevel }: LinkContext,
): LevelSettingControl | undefined => {
  const linkId = linkIdByRef.get(link.ref);
  const tank = nodeIdByRef.get(tankRef);
  if (linkId === undefined || tank === undefined) return undefined;

  return {
    id: createControlId(),
    type: "level-setting",
    linkId,
    tankId: tank.id,
    on: { level: toLevel(on.level), setting: "status" in on ? 1 : on.setting },
    off: { level: toLevel(off.level) },
  };
};

const tankFloatControlOf = (
  {
    link,
    tankRef,
    minLevel,
    closeLevel,
    continuousRegulation,
  }: TankFloatControlData,
  hydraulicModel: HydraulicModel,
  { linkIdByRef, linkLabelByRef, nodeIdByRef, toLevel }: LinkContext,
  issues: IssueCollector,
): LevelOpeningControl | undefined => {
  const linkId = linkIdByRef.get(link.ref);
  const tankId = nodeIdByRef.get(tankRef)?.id;
  const valve =
    linkId === undefined ? undefined : hydraulicModel.assets.get(linkId);
  const tank =
    tankId === undefined ? undefined : hydraulicModel.assets.get(tankId);
  const fullLevel =
    tank?.type === "tank" ? ((tank as Tank).maxLevel ?? undefined) : undefined;
  const close = closeLevel === undefined ? fullLevel : toLevel(closeLevel);
  const drop = toLevel(minLevel);

  if (
    linkId === undefined ||
    tankId === undefined ||
    close === undefined ||
    !(drop > 0) ||
    valve?.type !== "valve" ||
    (valve as Valve).kind !== "pcv" ||
    (valve as Valve).initialStatus === "closed"
  ) {
    issues.add({
      code: "tankFloatControlUnsupported",
      severity: "warning",
      ref: link.ref,
      label: linkLabelByRef.get(link.ref),
    });
    return undefined;
  }

  return buildLevelOpening({
    linkId,
    tankId,
    level: { open: close - drop, close },
    continuous: continuousRegulation === true,
  });
};

const nodeProperties = (
  nodeData: NodeData,
  type: AssetType,
  {
    labelManager,
    labelMaxLength,
    toWgs84,
    toElevation,
    customAttributeIds,
  }: NodeContext,
) => ({
  label: resolveLabel(labelManager, nodeData, type, labelMaxLength),
  coordinates: toWgs84(nodeData.coordinates),
  elevation:
    nodeData.elevation === undefined
      ? undefined
      : toElevation(nodeData.elevation),
  customAttributes: resolveCustomAttributes(
    nodeData.customAttributes,
    customAttributeIds.get(type),
  ),
});

const converted = (
  value: number | undefined,
  convert: (value: number) => number,
): number | undefined => (value === undefined ? undefined : convert(value));

const resolveLabel = (
  labelManager: LabelManager,
  { label }: { label?: string },
  type: LabelType,
  labelMaxLength?: number,
): string | undefined => {
  if (label === undefined) return undefined;

  const candidate = sanitize(label, type, labelMaxLength);
  if (candidate.trim() === "") return undefined;
  if (labelManager.isLabelAvailable(candidate, type)) return candidate;

  return labelManager.generateNextLabel(
    candidate,
    labelMaxLength === undefined
      ? {}
      : type === "customerPoint"
        ? { maxLength: labelMaxLength }
        : { maxByteLength: labelMaxLength },
    { continueCounter: false },
  );
};

const sanitize = (
  label: string,
  type: LabelType,
  labelMaxLength?: number,
): string =>
  labelMaxLength === undefined
    ? label
    : LabelManager.sanitizeLabel(label, type, labelMaxLength);

const converterFor = (
  sourceUnit: Unit | undefined,
  targetUnit: Unit,
): ((value: number) => number) => {
  if (
    sourceUnit === undefined ||
    targetUnit === null ||
    sourceUnit === targetUnit
  )
    return (value) => value;

  return (value) => convertTo({ value, unit: sourceUnit }, targetUnit);
};

const unitSystemByFlowUnit: Record<FlowUnit, EpanetUnitSystem | null> = {
  "l/s": "LPS",
  "l/min": "LPM",
  "Ml/d": "MLD",
  "m^3/h": "CMH",
  "m^3/d": "CMD",
  "gal/min": "GPM",
  "ft^3/s": "CFS",
  "Mgal/d": "MGD",
  "IMgal/d": "IMGD",
  "acft/d": "AFD",
  "l/h": null,
  "l/d": null,
  "gal/d": null,
  "ft^3/d": null,
};

const chooseUnitSystem = (flowUnit?: FlowUnit): EpanetUnitSystem =>
  (flowUnit && unitSystemByFlowUnit[flowUnit]) ?? "LPS";

const pipeMaterialsOf = ({ pipeMaterials }: NetworkData): PipeMaterial[] => {
  const materials: PipeMaterial[] = [];
  for (const { label, entries } of pipeMaterials ?? []) {
    if (!isValidPipeMaterialName(label)) continue;
    if (findPipeMaterial(materials, label) !== undefined) continue;

    materials.push({
      label,
      entries: entries.map(({ age, roughness }) => ({ age, roughness })),
    });
  }
  return materials;
};
