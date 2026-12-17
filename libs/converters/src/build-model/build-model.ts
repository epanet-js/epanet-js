import { type Issue, IssueCollector } from "../issues";
import type { NetworkData } from "../network-data";
import {
  HydraulicModel,
  createEmptyDemands,
  initializeHydraulicModel,
  AssetId,
  HeadlossFormula,
  LabelManager,
  ModelFactories,
  initializeModelFactories,
} from "@epanet-js/hydraulic-model";
import { IdGenerator, IdPoolsGenerator } from "@epanet-js/id-generator";
import {
  ProjectSettings,
  getDefaultRoughness,
  presets,
  withHeadlossDefaults,
  withPressureUnit,
} from "@epanet-js/project-settings";
import {
  createProjectionMapper,
  type Proj4Projection,
  type Projection,
} from "@epanet-js/projections";
import type { BBox } from "geojson";
import type { Maybe } from "purify-ts/Maybe";
import { getExtent } from "@epanet-js/geometry";
import { planCustomAttributes } from "./custom-attributes";
import { reprojectZones, resolveProjection } from "./projection";
import { type BuiltNode, type NodeContext, type LinkContext } from "./context";
import { addJunction, addReservoir, addTank } from "./build-nodes";
import { addCustomerPoints } from "./build-customer-points";
import { addPatterns } from "./build-patterns";
import { addCurves } from "./build-curves";
import { addPipe, addPump, addValve } from "./build-links";
import { placeholderPipeDiameters } from "./placeholder-diameters";
import { deactivateStrandedNodes } from "./active-topology";
import { addControls } from "./build-controls";
import { addRules } from "./build-rules";
import { converterFor, chooseUnitSystem } from "./units";
import { pipeMaterialsOf } from "./build-pipe-materials";
import { buildZones } from "./build-zones";
import {
  buildSelectionSets,
  type BuiltSelectionSet,
  type BuiltSelectionSetGroup,
} from "./build-selection-sets";

export type BuildModelOptions = {
  projections: Map<string, Proj4Projection>;
  labelMaxLength?: number;
  originalProjection?: Proj4Projection;
  sourceProjection?: Projection;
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
  {
    projections,
    labelMaxLength,
    originalProjection,
    sourceProjection: chosenProjection,
  }: BuildModelOptions,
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
  const sourceProjection =
    chosenProjection ?? resolveProjection(network, projections);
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

  const replacedDiameters = placeholderPipeDiameters(
    network.pipes,
    converterFor(network.units.diameter ?? spec.units.diameter, "mm"),
  );
  for (const pipeData of network.pipes) {
    const diameter = replacedDiameters.get(pipeData.ref);
    if (diameter === undefined) {
      addPipe(hydraulicModel, factories.assetFactory, pipeData, linkContext);
      continue;
    }

    addPipe(
      hydraulicModel,
      factories.assetFactory,
      { ...pipeData, diameter },
      linkContext,
    );
    issues.add({
      code: "pipeDiameterImplausible",
      severity: "warning",
      ref: pipeData.ref,
      label: linkContext.linkLabelByRef.get(pipeData.ref),
    });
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
