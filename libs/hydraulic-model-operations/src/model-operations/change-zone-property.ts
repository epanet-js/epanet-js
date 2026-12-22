import type {
  ZoneDefinition,
  ZoneId,
  ZoneProperties,
} from "@epanet-js/hydraulic-model";
import type { ChangeSet } from "@epanet-js/change-set";
import { HydraulicModel } from "@epanet-js/hydraulic-model";
import { changeSet, setZone, type Fields } from "../change-sets";

type ChangeableZoneFields = ZoneProperties & {
  definition: ZoneDefinition | null;
};

export type ChangeableZoneProperty = keyof ChangeableZoneFields;

export type ChangeableZonePropertyValue<P extends ChangeableZoneProperty> =
  ChangeableZoneFields[P];

export type ZonePropertyChange = {
  [P in ChangeableZoneProperty]: {
    property: P;
    value: ChangeableZonePropertyValue<P>;
  };
}[ChangeableZoneProperty];

type ChangeZonePropertyData<P extends ChangeableZoneProperty> = {
  zoneIds: ZoneId[];
  property: P;
  value: ChangeableZonePropertyValue<P>;
};

type ChangeZonePropertiesData = {
  zoneIds: ZoneId[];
  changes: ZonePropertyChange[];
};

export function changeZoneProperty<P extends ChangeableZoneProperty>(
  model: HydraulicModel,
  { zoneIds, property, value }: ChangeZonePropertyData<P>,
): ChangeSet {
  assertZonesExist(model, zoneIds);

  return changeSet(model, "changeZoneProperty", [
    setZone(zoneIds, { [property]: value } as Fields),
  ]);
}

export function changeZoneProperties(
  model: HydraulicModel,
  { zoneIds, changes }: ChangeZonePropertiesData,
): ChangeSet {
  assertZonesExist(model, zoneIds);

  const fields: Fields = {};
  for (const { property, value } of changes) {
    fields[property] = value as Fields[string];
  }

  return changeSet(model, "changeZoneProperties", [setZone(zoneIds, fields)]);
}

function assertZonesExist(model: HydraulicModel, zoneIds: ZoneId[]) {
  for (const zoneId of zoneIds) {
    if (!model.zones.has(zoneId)) throw new Error(`Zone ${zoneId} not found`);
  }
}
