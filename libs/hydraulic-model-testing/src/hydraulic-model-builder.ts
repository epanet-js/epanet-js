import { BBox, MultiPolygon, Position } from "geojson";
import { nanoid } from "nanoid";
import {
  PipeProperties,
  HydraulicModel,
  AssetsMap,
  getNode,
  Topology,
  JunctionBuildData,
  PipeBuildData,
  ReservoirBuildData,
  NodeAsset,
  AssetId,
  RawControls,
  createEmptyRawControls,
  createEmptyDemands,
  Demand,
  Demands,
  Patterns,
  PatternType,
  SimpleControl,
  RuleBasedControl,
  AssetFactory,
  Zone,
  type ZoneDefinition,
  type Zones,
  Controls,
  LevelSettingControl,
  VariableSpeedPumpControl,
  FlowModulatingValveControl,
  LevelOpeningControl,
  PumpTimedSettingStep,
  ValveTimedSettingStep,
  buildPumpTimedSetting,
  buildValveTimedSetting,
  buildVariableSpeedPump,
  buildFlowModulatingValve,
  buildLevelOpening,
  createControlId,
  createEmptyControls,
  setAssetControl,
  buildControlsLookup,
  AssetIndex,
  CustomerPointsLookup,
  PumpBuildData,
  TankBuildData,
  ValveBuildData,
  LabelManager,
  CustomerPointAllocationRule,
  CustomerPoint,
  CustomerPoints,
  initializeCustomerPoints,
  Curves,
  ICurve,
  PipeMaterial,
  CustomAttribute,
  CustomAttributeAssetType,
  CustomAttributesDefinition,
  emptyCustomAttributesDefinition,
  getAttributes,
  setAttributes,
} from "@epanet-js/hydraulic-model";
import { ConsecutiveIdsGenerator, IdGenerator } from "@epanet-js/id-generator";

type WithNullable<T, K extends keyof T> = Omit<T, K> & {
  [P in K]?: T[P] | null;
};

const NULLABLE_BUILD_FIELDS = {
  pipe: ["roughness", "length", "diameter"],
  valve: ["diameter", "setting"],
  junction: ["elevation"],
  reservoir: ["head", "elevation"],
  tank: ["initialLevel", "diameter", "minLevel", "maxLevel", "elevation"],
} as const;

const stripNulls = <D extends Record<string, unknown>>(
  data: D,
  fields: readonly string[],
): D => {
  const out = { ...data };
  for (const field of fields) {
    if (out[field] === null) delete out[field];
  }
  return out;
};

export const buildPipe = (data: PipeBuildData = {}) => {
  return new AssetFactory(
    new ConsecutiveIdsGenerator(),
    new LabelManager(),
  ).createPipe(data);
};
export const buildPump = (data: PumpBuildData = {}) => {
  return new AssetFactory(
    new ConsecutiveIdsGenerator(),
    new LabelManager(),
  ).createPump(data);
};

export const buildJunction = (data: JunctionBuildData = {}) => {
  return new AssetFactory(
    new ConsecutiveIdsGenerator(),
    new LabelManager(),
  ).createJunction(data);
};
export const buildReservoir = (data: ReservoirBuildData = {}) => {
  return new AssetFactory(
    new ConsecutiveIdsGenerator(),
    new LabelManager(),
  ).createReservoir(data);
};

export const buildCustomerPoint = (
  id: number,
  options: {
    coordinates?: Position;
    junctionId?: number;
    label?: string;
  } = {},
) => {
  const { coordinates = [0, 0], label = String(id) } = options;
  return new CustomerPoint(id, coordinates, {
    label,
  });
};

export type ZoneBuildData = {
  id: number;
  label: string;
  geometry: MultiPolygon;
  bbox: BBox;
  customAttributes?: Record<string, string | number | null>;
  definition?: ZoneDefinition | null;
};

export const buildZone = ({
  id,
  label,
  geometry,
  bbox,
  customAttributes = {},
  definition = null,
}: ZoneBuildData) => {
  const zone = new Zone(id, geometry, bbox, { label }, definition);
  for (const [attributeId, value] of Object.entries(customAttributes)) {
    if (value !== null) zone.setProperty(attributeId, value);
  }
  return zone;
};

export class WritableIdGenerator implements IdGenerator {
  private last: number;
  constructor() {
    this.last = 0;
  }

  newId(): number {
    this.last = this.last + 1;
    return this.last;
  }

  get totalGenerated(): number {
    return this.last;
  }

  observe(id: number): void {
    if (id > this.last) this.last = id;
  }

  copy(): IdGenerator {
    const copy = new WritableIdGenerator();
    copy.observe(this.last);
    return copy;
  }
}

export class HydraulicModelBuilder {
  private topology: Topology;
  private assets: AssetsMap;
  private assetFactory: AssetFactory;
  private labelManager: LabelManager;
  private demands: Demands;
  private customerPointsMap: CustomerPoints;
  private idGenerator: WritableIdGenerator;
  private customerPointIdGenerator: WritableIdGenerator;
  private curves: Curves;
  private patterns: Patterns;
  private pipeMaterialsValue: PipeMaterial[];
  private rawControlsValue: RawControls;
  private controlsValue: Controls;
  private customAttributesValue: CustomAttributesDefinition;
  private zonesValue: Zones;

  static with(
    options: {
      labelManager?: LabelManager;
      assetFactory?: AssetFactory;
      idGenerator?: WritableIdGenerator;
    } = {},
  ) {
    return new HydraulicModelBuilder(options);
  }

  static empty(): HydraulicModel {
    return HydraulicModelBuilder.with().build();
  }

  constructor(
    options: {
      labelManager?: LabelManager;
      assetFactory?: AssetFactory;
      idGenerator?: WritableIdGenerator;
    } = {},
  ) {
    this.assets = new Map();
    this.customerPointsMap = initializeCustomerPoints();
    this.labelManager = options.labelManager ?? new LabelManager();
    this.idGenerator = options.idGenerator ?? new WritableIdGenerator();
    this.customerPointIdGenerator = new WritableIdGenerator();
    this.assetFactory =
      options.assetFactory ??
      new AssetFactory(this.idGenerator, this.labelManager);
    this.topology = new Topology();
    this.demands = createEmptyDemands();
    this.curves = new Map();
    this.patterns = new Map();
    this.pipeMaterialsValue = [];
    this.rawControlsValue = createEmptyRawControls();
    this.controlsValue = createEmptyControls();
    this.customAttributesValue = emptyCustomAttributesDefinition();
    this.zonesValue = new Map();
  }

  aCustomAttribute(
    assetType: CustomAttributeAssetType,
    attribute: CustomAttribute,
  ) {
    this.customAttributesValue = setAttributes(
      this.customAttributesValue,
      assetType,
      [...getAttributes(this.customAttributesValue, assetType), attribute],
    );
    return this;
  }

  aNode(id: number, coordinates: Position = [0, 0]) {
    const node = this.assetFactory.createJunction({
      coordinates,
      id,
    });
    this.assets.set(id, node);
    this.idGenerator.observe(id);
    return this;
  }

  aJunction(
    id: number,
    data: Partial<WithNullable<JunctionBuildData, "elevation">> = {},
  ) {
    const junction = this.assetFactory.createJunction({
      id,
      ...(stripNulls(
        data,
        NULLABLE_BUILD_FIELDS.junction,
      ) as JunctionBuildData),
    });
    this.assets.set(id, junction);
    this.idGenerator.observe(id);
    return this;
  }

  aJunctionDemand(id: number, demands: Demand[]) {
    this.demands.junctions.set(id, demands);
    return this;
  }

  aReservoir(
    id: number,
    properties: Partial<
      WithNullable<ReservoirBuildData, "head" | "elevation">
    > = {},
  ) {
    const reservoir = this.assetFactory.createReservoir({
      id,
      ...(stripNulls(
        properties,
        NULLABLE_BUILD_FIELDS.reservoir,
      ) as ReservoirBuildData),
    });
    this.assets.set(id, reservoir);
    this.idGenerator.observe(id);
    return this;
  }

  aTank(
    id: number,
    data: Partial<
      WithNullable<
        TankBuildData,
        "initialLevel" | "diameter" | "minLevel" | "maxLevel" | "elevation"
      >
    > = {},
  ) {
    const tank = this.assetFactory.createTank({
      id,
      ...(stripNulls(data, NULLABLE_BUILD_FIELDS.tank) as TankBuildData),
    });
    this.assets.set(id, tank);
    this.idGenerator.observe(id);
    return this;
  }

  aPipe(
    id: number,
    data: Partial<
      WithNullable<PipeBuildData, "roughness" | "length" | "diameter"> & {
        startNodeId: number;
        endNodeId: number;
      }
    > = {},
  ) {
    const { startNodeId, endNodeId, coordinates, ...rest } = data;
    const startNode = this.getNodeOrCreate(startNodeId);
    const endNode = this.getNodeOrCreate(endNodeId);

    const pipe = this.assetFactory.createPipe({
      coordinates: coordinates || [startNode.coordinates, endNode.coordinates],
      connections: [startNode.id, endNode.id],
      id,
      ...(stripNulls(rest, NULLABLE_BUILD_FIELDS.pipe) as PipeBuildData),
    });
    this.assets.set(id, pipe);
    this.idGenerator.observe(id);
    this.topology.addLink(id, startNode.id, endNode.id);
    return this;
  }

  aPump(
    id: number,
    data: Partial<
      PumpBuildData & {
        startNodeId: number;
        endNodeId: number;
      }
    > = {},
  ) {
    const { startNodeId, endNodeId, ...properties } = data;
    const startNode = this.getNodeOrCreate(startNodeId);
    const endNode = this.getNodeOrCreate(endNodeId);
    const definitionType = properties.definitionType || "designPointCurve";
    const curve = properties.curve || [{ x: 1, y: 1 }];

    const pump = this.assetFactory.createPump({
      coordinates: [startNode.coordinates, endNode.coordinates],
      connections: [startNode.id, endNode.id],
      id,
      ...properties,
      definitionType,
      curve,
    });
    this.assets.set(id, pump);
    this.idGenerator.observe(id);
    this.topology.addLink(id, startNode.id, endNode.id);
    return this;
  }

  aValve(
    id: number,
    data: Partial<
      WithNullable<ValveBuildData, "diameter" | "setting"> & {
        startNodeId: number;
        endNodeId: number;
      }
    > = {},
  ) {
    const { startNodeId, endNodeId, ...properties } = data;
    const startNode = this.getNodeOrCreate(startNodeId);
    const endNode = this.getNodeOrCreate(endNodeId);

    const valve = this.assetFactory.createValve({
      coordinates: [startNode.coordinates, endNode.coordinates],
      connections: [startNode.id, endNode.id],
      id,
      ...(stripNulls(
        properties,
        NULLABLE_BUILD_FIELDS.valve,
      ) as ValveBuildData),
    });
    this.assets.set(id, valve);
    this.idGenerator.observe(id);
    this.topology.addLink(id, startNode.id, endNode.id);
    return this;
  }

  aLink(
    id: number,
    startNodeId: number,
    endNodeId: number,
    properties: Partial<PipeProperties> = {},
  ) {
    return this.aPipe(id, { startNodeId, endNodeId, ...properties });
  }

  aDemandPattern(patternId: number, patternLabel: string, factors: number[]) {
    return this.aPattern(patternId, patternLabel, factors, "demand");
  }

  aPattern(
    patternId: number,
    patternLabel: string,
    factors: number[],
    type?: PatternType,
  ) {
    this.patterns.set(patternId, {
      id: patternId,
      label: patternLabel,
      type,
      multipliers: factors.length ? factors : [1],
    });
    this.labelManager.register(patternLabel, "pattern", patternId);

    return this;
  }

  aCustomerPoint(
    id: number,
    options: {
      coordinates?: Position;
      label?: string;
      connection?: {
        pipeId: number;
        junctionId: number;
        snapPoint?: Position;
      };
    } = {},
  ) {
    const { connection, ...customerPointOptions } = options;
    const customerPoint = buildCustomerPoint(id, customerPointOptions);

    if (connection) {
      const { pipeId, junctionId, snapPoint } = connection;

      const pipe = this.assets.get(pipeId);
      if (!pipe || pipe.type !== "pipe") {
        throw new Error(
          `Pipe ${pipeId} must be created before connecting customer point ${id}`,
        );
      }

      const junction = this.assets.get(junctionId);
      if (!junction || junction.type !== "junction") {
        throw new Error(
          `Junction ${junctionId} must be created before connecting customer point ${id}`,
        );
      }

      const defaultSnapPoint = snapPoint || customerPoint.coordinates;

      customerPoint.connect({
        pipeId,
        snapPoint: defaultSnapPoint,
        junctionId,
      });
    }

    this.customerPointsMap.set(id, customerPoint);
    this.customerPointIdGenerator.observe(id);
    return this;
  }

  aCustomerPointDemand(id: number, demands: Demand[]) {
    this.demands.customerPoints.set(id, demands);
    return this;
  }

  aPumpCurve(
    rawCurve: Omit<ICurve, "type" | "label" | "assetIds"> & {
      label?: string;
      assetIds?: Set<number>;
    },
  ) {
    return this.aCurve({ ...rawCurve, type: "pump" });
  }

  aCurve(
    rawCurve: Omit<ICurve, "label" | "assetIds"> & {
      label?: string;
      assetIds?: Set<number>;
    },
  ) {
    const curve: ICurve = {
      ...rawCurve,
      label: rawCurve.label || String(rawCurve.id),
    };
    this.curves.set(curve.id, curve);
    this.labelManager.register(curve.label, "curve", curve.id);
    return this;
  }

  aZone(data: ZoneBuildData) {
    const zone = buildZone(data);
    this.zonesValue.set(zone.id, zone);
    this.labelManager.register(zone.label, "zone", zone.id);
    return this;
  }

  aPipeMaterial(material: PipeMaterial) {
    this.pipeMaterialsValue.push(material);
    return this;
  }

  aSimpleControl(data: {
    template: string;
    assetReferences: { assetId: AssetId; isActionTarget?: boolean }[];
  }) {
    const control: SimpleControl = {
      template: data.template,
      assetReferences: data.assetReferences.map((ref) => ({
        assetId: ref.assetId,
        isActionTarget: ref.isActionTarget ?? false,
      })),
    };
    this.rawControlsValue.simple.push(control);
    return this;
  }

  aRule(data: {
    ruleId: string;
    template: string;
    assetReferences: { assetId: AssetId; isActionTarget?: boolean }[];
  }) {
    const rule: RuleBasedControl = {
      ruleId: data.ruleId,
      template: data.template,
      assetReferences: data.assetReferences.map((ref) => ({
        assetId: ref.assetId,
        isActionTarget: ref.isActionTarget ?? false,
      })),
    };
    this.rawControlsValue.rules.push(rule);
    return this;
  }

  aPumpTimedSettingControl(data: {
    linkId: AssetId;
    steps: PumpTimedSettingStep[];
  }) {
    this.controlsValue = setAssetControl(
      this.controlsValue,
      data.linkId,
      buildPumpTimedSetting(data.linkId, data.steps),
    );
    return this;
  }

  aValveTimedSettingControl(data: {
    linkId: AssetId;
    steps: ValveTimedSettingStep[];
  }) {
    this.controlsValue = setAssetControl(
      this.controlsValue,
      data.linkId,
      buildValveTimedSetting(data.linkId, data.steps),
    );
    return this;
  }

  aLevelSettingControl(data: Omit<LevelSettingControl, "type" | "id">) {
    this.controlsValue = setAssetControl(this.controlsValue, data.linkId, {
      id: createControlId(),
      type: "level-setting",
      ...data,
    });
    return this;
  }

  aVariableSpeedPumpControl(
    data: Omit<VariableSpeedPumpControl, "type" | "id">,
  ) {
    this.controlsValue = setAssetControl(
      this.controlsValue,
      data.linkId,
      buildVariableSpeedPump(data),
    );
    return this;
  }

  aFlowModulatingValveControl(
    data: Omit<FlowModulatingValveControl, "type" | "id">,
  ) {
    this.controlsValue = setAssetControl(
      this.controlsValue,
      data.linkId,
      buildFlowModulatingValve(data),
    );
    return this;
  }

  aLevelOpeningControl(data: Omit<LevelOpeningControl, "type" | "id">) {
    this.controlsValue = setAssetControl(
      this.controlsValue,
      data.linkId,
      buildLevelOpening(data),
    );
    return this;
  }

  build(): HydraulicModel {
    const lookup = new CustomerPointsLookup();

    for (const customerPoint of this.customerPointsMap.values()) {
      if (customerPoint.connection) {
        lookup.addConnection(customerPoint);
      }
    }

    const assetIndex = new AssetIndex(this.idGenerator, this.assets);
    for (const asset of this.assets.values()) {
      if (asset.isLink) {
        assetIndex.addLink(asset.id);
      } else if (asset.isNode) {
        assetIndex.addNode(asset.id);
      }
    }

    return {
      version: nanoid(),
      assets: this.assets,
      customerPoints: this.customerPointsMap,
      customerPointsLookup: lookup,
      topology: this.topology,
      assetIndex,
      demands: this.demands,
      curves: this.curves,
      patterns: this.patterns,
      pipeMaterials: this.pipeMaterialsValue,
      rawControls: this.rawControlsValue,
      controls: this.controlsValue,
      controlsLookup: buildControlsLookup(this.controlsValue),
      customAttributes: this.customAttributesValue,
      zones: this.zonesValue,
    };
  }

  private getNodeOrCreate(nodeId: AssetId | undefined): NodeAsset {
    if (!nodeId) {
      return this.assetFactory.createJunction();
    }
    const node = getNode(this.assets, nodeId);
    if (!node) throw new Error(`Node provided missing in assets (${nodeId})`);
    return node;
  }
}

export const anAllocationRule = (
  overrides: Partial<CustomerPointAllocationRule> = {},
): CustomerPointAllocationRule => ({
  maxDistance: 10,
  maxDiameter: 200,
  ...overrides,
});
