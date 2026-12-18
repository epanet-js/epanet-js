import { NetFileError, ValueReader } from "./value-reader";
import type {
  NetCurve,
  NetJunction,
  NetLabel,
  NetLink,
  NetNode,
  NetPattern,
  NetProject,
  NetVertex,
} from "./net-project";

const signature = "<EPANET2>";
const oldestVersion = 20005;
const newestVersion = 20201;
const componentTypes = 10;

export const readNet = (bytes: Uint8Array): NetProject => {
  const reader = new ValueReader(bytes);

  if (reader.readString().trim() !== signature)
    throw new NetFileError("Not an EPANET project");

  const version = reader.readInteger();
  if (version < oldestVersion || version > newestVersion)
    throw new NetFileError(`Unsupported EPANET project version ${version}`);

  skipComponentCounts(reader);

  return {
    title: reader.readString(),
    notes: reader.readList(),
    options: readStrings(reader),
    isAutoLengthOn: reader.readBoolean(),
    patterns: readMany(reader, readPattern),
    curves: readMany(reader, readCurve),
    junctions: readMany(reader, readJunction),
    reservoirs: readMany(reader, readNode),
    tanks: readMany(reader, readNode),
    pipes: readMany(reader, readLink),
    pumps: readMany(reader, readLink),
    valves: readMany(reader, readLink),
    simpleControls: reader.readList(),
    ruleBasedControls: reader.readList(),
    labels: readMany(reader, readLabel),
  };
};

const skipComponentCounts = (reader: ValueReader) => {
  for (let type = 0; type < componentTypes; type++) reader.readInteger();
};

const readMany = <T>(
  reader: ValueReader,
  readItem: (reader: ValueReader) => T,
): T[] => {
  const count = reader.readInteger();
  const items: T[] = [];
  for (let i = 0; i < count; i++) items.push(readItem(reader));
  return items;
};

const readStrings = (reader: ValueReader): string[] =>
  readMany(reader, (r) => r.readString());

const readPattern = (reader: ValueReader): NetPattern => ({
  id: reader.readString(),
  comment: reader.readString(),
  multipliers: reader.readList(),
});

const readCurve = (reader: ValueReader): NetCurve => ({
  id: reader.readString(),
  comment: reader.readString(),
  type: reader.readString(),
  xValues: reader.readList(),
  yValues: reader.readList(),
});

const readNode = (reader: ValueReader): NetNode => ({
  id: reader.readString(),
  x: reader.readFloat(),
  y: reader.readFloat(),
  data: readStrings(reader),
});

const readJunction = (reader: ValueReader): NetJunction => ({
  ...readNode(reader),
  demands: reader.readList(),
});

const readVertex = (reader: ValueReader): NetVertex => ({
  x: reader.readFloat(),
  y: reader.readFloat(),
});

const readLink = (reader: ValueReader): NetLink => ({
  id: reader.readString(),
  startNodeId: reader.readString(),
  endNodeId: reader.readString(),
  vertices: readMany(reader, readVertex),
  data: readStrings(reader),
});

const readLabel = (reader: ValueReader): NetLabel => ({
  text: reader.readString(),
  x: reader.readFloat(),
  y: reader.readFloat(),
  anchorNodeId: reader.readString(),
  fontName: reader.readString(),
  fontSize: reader.readInteger(),
  isBold: reader.readBoolean(),
  isItalic: reader.readBoolean(),
  meterType: reader.readInteger(),
  meterId: reader.readString(),
});
