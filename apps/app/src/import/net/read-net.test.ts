import { optionProps } from "./net-project";
import { readNet } from "./read-net";
import { NetFileError } from "./value-reader";
import {
  epanet20Example,
  epanet22Example,
  readFixture,
} from "./__helpers__/fixtures";

describe("readNet", () => {
  it("reads a project saved by EPANET 2.0", () => {
    const project = readNet(readFixture(epanet20Example));

    expect(project.title).toEqual(" EPANET Example Network 1");
    expect(project.notes).toHaveLength(2);
    expect(project.options).toHaveLength(36);
    expect(project.options.slice(0, 2)).toEqual(["GPM", "H-W"]);
    expect(project.patterns).toEqual([
      {
        id: "1",
        comment: "Demand Pattern",
        multipliers: [
          "1.0",
          "1.2",
          "1.4",
          "1.6",
          "1.4",
          "1.2",
          "1.0",
          "0.8",
          "0.6",
          "0.4",
          "0.6",
          "0.8",
        ],
      },
    ]);
    expect(project.curves).toEqual([
      {
        id: "1",
        comment: "Pump Curve for Pump 9",
        type: "PUMP",
        xValues: ["1500"],
        yValues: ["250"],
      },
    ]);
    expect(project.junctions).toHaveLength(9);
    expect(project.junctions[1]).toMatchObject({
      id: "11",
      x: 30,
      y: 70,
      demands: ["150\r \r "],
    });
    expect(project.junctions[1].data.slice(0, 4)).toEqual([
      "",
      "",
      "710",
      "150",
    ]);
    expect(project.reservoirs.map(({ id }) => id)).toEqual(["9"]);
    expect(project.tanks.map(({ id }) => id)).toEqual(["2"]);
    expect(project.pipes).toHaveLength(12);
    expect(project.pipes[0]).toMatchObject({
      id: "10",
      startNodeId: "10",
      endNodeId: "11",
      vertices: [],
    });
    expect(project.pumps).toHaveLength(1);
    expect(project.valves).toHaveLength(0);
    expect(project.simpleControls.slice(0, 2)).toEqual([
      " LINK 9 OPEN IF NODE 2 BELOW 110",
      " LINK 9 CLOSED IF NODE 2 ABOVE 140",
    ]);
    expect(project.labels.map(({ text }) => text)).toEqual([
      "Source",
      "Pump",
      "Tank",
    ]);
  });

  it("reads a project saved by EPANET 2.2", () => {
    const project = readNet(readFixture(epanet22Example));

    expect(project.options).toHaveLength(45);
    expect(project.options[optionProps.demandModel]).toEqual("PDA");
    expect(project.junctions).toHaveLength(9);
    expect(project.reservoirs.map(({ id }) => id)).toEqual(["R1", "R2"]);
    expect(project.pipes).toHaveLength(14);
    expect(project.pipes[0]).toMatchObject({
      id: "P1",
      startNodeId: "R1",
      endNodeId: "1",
    });
  });

  it("rejects a file that is not an EPANET project", () => {
    const otherNetFile = new TextEncoder().encode("(edif netlist)");

    expect(() => readNet(otherNetFile)).toThrow(NetFileError);
    expect(() => readNet(header("<OTHER>", 20201))).toThrow(
      "Not an EPANET project",
    );
  });

  it("rejects versions EPANET does not open", () => {
    expect(() => readNet(header("<EPANET2>", 20004))).toThrow(
      "Unsupported EPANET project version 20004",
    );
    expect(() => readNet(header("<EPANET2>", 20202))).toThrow(
      "Unsupported EPANET project version 20202",
    );
  });

  const header = (signature: string, version: number) =>
    new Uint8Array([
      6,
      signature.length,
      ...new TextEncoder().encode(signature),
      3,
      version & 0xff,
      version >> 8,
    ]);
});
