import { Junction, Pipe, getAttributes } from "@epanet-js/hydraulic-model";
import { buildModel } from "./build-model";
import {
  aCatalogue,
  aPipe,
  aJunction,
  anAttribute,
  aZone,
  aNetwork,
  getByLabel,
} from "./__helpers__/network-data";

describe("build custom attributes from network data", () => {
  it("defines an attribute on the kind that carries it", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "MATERIAL" })],
        junctions: [aJunction({ ref: "1" }), aJunction({ ref: "2" })],
        pipes: [
          aPipe({
            ref: "10",
            label: "PIPE",
            customAttributes: { "7": "HPPE/PE100" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(getAttributes(hydraulicModel.customAttributes, "pipe")).toEqual([
      { id: "custom-1", label: "MATERIAL", type: "text" },
    ]);
    expect(getAttributes(hydraulicModel.customAttributes, "junction")).toEqual(
      [],
    );

    const pipe = getByLabel(hydraulicModel.assets, "PIPE") as Pipe;
    expect(pipe.getProperty("custom-1")).toEqual("HPPE/PE100");
  });

  it("keeps a number attribute a number", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [
          anAttribute({ ref: "7", name: "DIAMETER", type: "number" }),
        ],
        junctions: [
          aJunction({ ref: "1", label: "J1", customAttributes: { "7": 125 } }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.getProperty("custom-1")).toEqual(125);
  });

  it("converts each value to the type of its attribute", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [
          anAttribute({ ref: "7", name: "DIAMETER", type: "number" }),
          anAttribute({ ref: "8", name: "CODE", type: "text" }),
        ],
        junctions: [
          aJunction({
            ref: "1",
            label: "J1",
            customAttributes: { "7": "125", "8": 40 },
          }),
          aJunction({
            ref: "2",
            label: "J2",
            customAttributes: { "7": "INS" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const first = getByLabel(hydraulicModel.assets, "J1") as Junction;
    const second = getByLabel(hydraulicModel.assets, "J2") as Junction;
    expect(first.getProperty("custom-1")).toEqual(125);
    expect(first.getProperty("custom-2")).toEqual("40");
    expect(second.hasProperty("custom-1")).toEqual(false);
  });

  it("gives each kind its own attribute even when the name repeats", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [
          anAttribute({ ref: "11", name: "DIAMETER", type: "number" }),
          anAttribute({ ref: "13", name: "DIAMETER" }),
        ],
        junctions: [
          aJunction({ ref: "1", label: "J1", customAttributes: { "11": 90 } }),
          aJunction({ ref: "2", label: "J2" }),
        ],
        pipes: [
          aPipe({
            ref: "10",
            label: "PIPE",
            startNodeRef: "1",
            endNodeRef: "2",
            customAttributes: { "13": "INS" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(getAttributes(hydraulicModel.customAttributes, "junction")).toEqual([
      { id: "custom-1", label: "DIAMETER", type: "number" },
    ]);
    expect(getAttributes(hydraulicModel.customAttributes, "pipe")).toEqual([
      { id: "custom-2", label: "DIAMETER", type: "text" },
    ]);

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.getProperty("custom-1")).toEqual(90);
    const pipe = getByLabel(hydraulicModel.assets, "PIPE") as Pipe;
    expect(pipe.getProperty("custom-2")).toEqual("INS");
  });

  it("shares one attribute across the assets of a kind", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "OWNERSHIP" })],
        junctions: [
          aJunction({
            ref: "1",
            label: "J1",
            customAttributes: { "7": "OWNER_A" },
          }),
          aJunction({
            ref: "2",
            label: "J2",
            customAttributes: { "7": "PRV" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(getAttributes(hydraulicModel.customAttributes, "junction")).toEqual([
      { id: "custom-1", label: "OWNERSHIP", type: "text" },
    ]);
    expect(
      (getByLabel(hydraulicModel.assets, "J2") as Junction).getProperty(
        "custom-1",
      ),
    ).toEqual("PRV");
  });

  it("leaves an asset without the attribute untouched", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "OWNERSHIP" })],
        junctions: [
          aJunction({
            ref: "1",
            label: "J1",
            customAttributes: { "7": "OWNER_A" },
          }),
          aJunction({ ref: "2", label: "J2" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J2") as Junction;
    expect(junction.getProperty("custom-1")).toBeUndefined();
  });

  it("defines a zone attribute and sets its value on the zone", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "AREA" })],
        zones: [
          aZone({ ref: "3", label: "NORTH", customAttributes: { "7": "LOW" } }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(getAttributes(hydraulicModel.customAttributes, "zone")).toEqual([
      { id: "custom-1", label: "AREA", type: "text" },
    ]);
    const [zone] = [...hydraulicModel.zones.values()];
    expect(zone.getProperty("custom-1")).toEqual("LOW");
  });

  it("keeps zones sharing a label apart when their attributes conflict", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "AREA" })],
        zones: [
          aZone({ ref: "3", label: "NORTH", customAttributes: { "7": "LOW" } }),
          aZone({
            ref: "4",
            label: "NORTH",
            customAttributes: { "7": "HIGH" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(
      [...hydraulicModel.zones.values()].map((zone) => zone.label),
    ).toEqual(["NORTH", "NORTH_1"]);
  });

  it("defines nothing when the source states no attributes", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ junctions: [aJunction({ ref: "1", label: "J1" })] }),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.customAttributes.size).toEqual(0);
  });
});
