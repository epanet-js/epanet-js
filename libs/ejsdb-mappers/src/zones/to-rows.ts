import type { Zone, Zones } from "@epanet-js/hydraulic-model";
import {
  zoneBboxSchema,
  zoneDefinitionSchema,
  zoneGeometrySchema,
  zoneRowSchema,
  type ZoneRow,
} from "@epanet-js/ejsdb";
import { serializeZoneCustomAttributes } from "./custom-attributes";

export const toZoneRow = (zone: Zone): ZoneRow => {
  const geometryResult = zoneGeometrySchema.safeParse(zone.geometry);
  if (!geometryResult.success) {
    throw new Error(
      `Zone ${zone.id} (${zone.label}): geometry must be a MultiPolygon of finite-number positions — ${geometryResult.error.message}`,
    );
  }
  const bboxResult = zoneBboxSchema.safeParse(zone.bbox);
  if (!bboxResult.success) {
    throw new Error(
      `Zone ${zone.id} (${zone.label}): bbox must be an array of finite numbers — ${bboxResult.error.message}`,
    );
  }
  const definition = serializeDefinition(zone);
  const candidate = {
    id: zone.id,
    label: zone.label,
    geometry: JSON.stringify(geometryResult.data),
    bbox: JSON.stringify(bboxResult.data),
    custom_attributes: serializeZoneCustomAttributes(zone),
    definition,
  };
  const rowResult = zoneRowSchema.safeParse(candidate);
  if (!rowResult.success) {
    throw new Error(
      `Zone ${zone.id} (${zone.label}): row does not match schema — ${rowResult.error.message}`,
    );
  }
  return rowResult.data;
};

const serializeDefinition = (zone: Zone): string | null => {
  if (zone.definition === null) return null;
  const result = zoneDefinitionSchema.safeParse(zone.definition);
  if (!result.success) {
    throw new Error(
      `Zone ${zone.id} (${zone.label}): definition does not match its schema — ${result.error.message}`,
    );
  }
  return JSON.stringify(result.data);
};

export const zonesToRows = (zones: Zones): ZoneRow[] => {
  const rows: ZoneRow[] = [];
  for (const zone of zones.values()) {
    rows.push(toZoneRow(zone));
  }
  return rows;
};
