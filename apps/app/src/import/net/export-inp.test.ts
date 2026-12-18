import { exportInp } from "./export-inp";
import {
  commentIndex,
  junctionProps,
  optionProps,
  pipeProps,
  pumpProps,
  reservoirProps,
  tagIndex,
  tankProps,
  valveProps,
} from "./net-project";
import type { NetJunction, NetLink, NetNode, NetProject } from "./net-project";

describe("exportInp", () => {
  it("writes nodes", () => {
    const inp = exportInp(
      aProject({
        junctions: [
          aJunction("J1", {
            [commentIndex]: "north side",
            [junctionProps.elevation]: "10",
            [junctionProps.demand]: "5",
            [junctionProps.pattern]: "DAILY",
          }),
        ],
        reservoirs: [
          aNode("R1", {
            [reservoirProps.head]: "100",
            [reservoirProps.pattern]: "LEVELS",
          }),
        ],
        tanks: [
          aNode("T1", {
            ...tankLevels,
            [tankProps.minVolume]: "30",
            [tankProps.volumeCurve]: "VOLUME",
          }),
        ],
      }),
    );

    expect(rowsOf(inp, "JUNCTIONS")).toEqual(["J1\t10\t5\tDAILY\t;north side"]);
    expect(rowsOf(inp, "RESERVOIRS")).toEqual(["R1\t100\tLEVELS"]);
    expect(rowsOf(inp, "TANKS")).toEqual(["T1\t50\t2\t1\t4\t12\t30\tVOLUME"]);
  });

  it("fills the tank columns that precede an overflow", () => {
    const inp = exportInp(
      aProject({
        tanks: [
          aNode("T1", tankLevels),
          aNode("T2", { ...tankLevels, [tankProps.overflow]: "Yes" }),
        ],
      }),
    );

    expect(rowsOf(inp, "TANKS")).toEqual([
      "T1\t50\t2\t1\t4\t12\t0",
      "T2\t50\t2\t1\t4\t12\t0\t*\tYes",
    ]);
  });

  it("writes links", () => {
    const inp = exportInp(
      aProject({
        pipes: [
          aLink("P1", {
            [pipeProps.length]: "100",
            [pipeProps.diameter]: "200",
            [pipeProps.roughness]: "130",
            [pipeProps.minorLoss]: "0",
            [pipeProps.status]: "CV",
          }),
        ],
        pumps: [
          aLink("PU1", {
            [pumpProps.headCurve]: "DUTY",
            [pumpProps.speed]: "1.2",
            [pumpProps.pattern]: "SPEEDS",
          }),
          aLink("PU2", { [pumpProps.power]: "15" }),
        ],
        valves: [
          aLink("V1", {
            [valveProps.diameter]: "150",
            [valveProps.type]: "PRV",
            [valveProps.setting]: "40",
            [valveProps.minorLoss]: "0",
          }),
        ],
      }),
    );

    expect(rowsOf(inp, "PIPES")).toEqual(["P1\tA\tB\t100\t200\t130\t0\tCV"]);
    expect(rowsOf(inp, "PUMPS")).toEqual([
      "PU1\tA\tB\tHEAD DUTY\tSPEED 1.2\tPATTERN SPEEDS",
      "PU2\tA\tB\tPOWER 15",
    ]);
    expect(rowsOf(inp, "VALVES")).toEqual(["V1\tA\tB\t150\tPRV\t40\t0"]);
  });

  it("skips links without both end nodes", () => {
    const inp = exportInp(
      aProject({
        pipes: [
          aLink("P1", { [tagIndex]: "trunk" }, { endNodeId: "" }),
          aLink("P2", {}, { vertices: [{ x: 1, y: 2 }] }),
        ],
      }),
    );

    expect(rowsOf(inp, "PIPES")).toEqual(["P2\tA\tB"]);
    expect(rowsOf(inp, "TAGS")).toEqual([]);
    expect(rowsOf(inp, "VERTICES")).toEqual(["P2\t1\t2"]);
  });

  it("writes demand categories for junctions with several", () => {
    const inp = exportInp(
      aProject({
        junctions: [
          aJunction("J1", {}, ["5\rDAILY\rdomestic", "2\r \r "]),
          aJunction("J2", {}, ["3\r \r "]),
        ],
      }),
    );

    expect(rowsOf(inp, "DEMANDS")).toEqual([
      "J1\t5\tDAILY\t;domestic",
      "J1\t2",
    ]);
  });

  it("writes the initial status of pumps and valves", () => {
    const inp = exportInp(
      aProject({
        pumps: [
          aLink("PU1", {
            [pumpProps.speed]: "0.8",
            [pumpProps.status]: "Closed",
          }),
          aLink("PU2", {
            [pumpProps.speed]: "1.0",
            [pumpProps.status]: "Open",
          }),
        ],
        valves: [
          aLink("V1", { [valveProps.status]: "None" }),
          aLink("V2", { [valveProps.status]: "Open" }),
        ],
      }),
    );

    expect(rowsOf(inp, "STATUS")).toEqual([
      "PU1\t0.8",
      "PU1\tClosed",
      "V2\tOpen",
    ]);
  });

  it("wraps pattern multipliers in rows of six", () => {
    const inp = exportInp(
      aProject({
        patterns: [
          {
            id: "DAILY",
            comment: "Demand pattern",
            multipliers: ["1", "2", "3", "4", "5", "6", "7", "8"],
          },
        ],
      }),
    );

    expect(rowsOf(inp, "PATTERNS")).toEqual([
      ";Demand pattern",
      "DAILY\t1\t2\t3\t4\t5\t6",
      "DAILY\t7\t8",
    ]);
  });

  it("labels curves with their type", () => {
    const inp = exportInp(
      aProject({
        curves: [
          {
            id: "DUTY",
            type: "PUMP",
            comment: "main station",
            xValues: ["0", "100"],
            yValues: ["50", "40"],
          },
        ],
      }),
    );

    expect(rowsOf(inp, "CURVES")).toEqual([
      ";PUMP: main station",
      "DUTY\t0\t50",
      "DUTY\t100\t40",
    ]);
  });

  it("writes controls and rules as they are", () => {
    const inp = exportInp(
      aProject({
        simpleControls: ["LINK P1 CLOSED AT TIME 6", ""],
        ruleBasedControls: ["RULE 1", "IF TANK T1 LEVEL ABOVE 3", ""],
      }),
    );

    expect(rowsOf(inp, "CONTROLS")).toEqual(["LINK P1 CLOSED AT TIME 6"]);
    expect(rowsOf(inp, "RULES")).toEqual([
      "RULE 1",
      "IF TANK T1 LEVEL ABOVE 3",
    ]);
  });

  it("writes tags", () => {
    const inp = exportInp(
      aProject({
        junctions: [aJunction("J1", { [tagIndex]: "north" })],
        pipes: [aLink("P1", { [tagIndex]: "trunk" }), aLink("P2")],
      }),
    );

    expect(rowsOf(inp, "TAGS")).toEqual(["NODE\tJ1\tnorth", "LINK\tP1\ttrunk"]);
  });

  it("writes energy settings", () => {
    const inp = exportInp(
      aProject({
        options: dataOf({
          [optionProps.efficiency]: "75",
          [optionProps.energyPrice]: "0.2",
          [optionProps.pricePattern]: "TARIFF",
        }),
        pumps: [
          aLink("PU1", {
            [pumpProps.efficiencyCurve]: "EFFICIENCY",
            [pumpProps.energyPrice]: "0.3",
            [pumpProps.pricePattern]: "NIGHT",
          }),
        ],
      }),
    );

    expect(rowsOf(inp, "ENERGY")).toEqual([
      "Global Efficiency\t75",
      "Global Price\t0.2",
      "Global Pattern\tTARIFF",
      "Pump\tPU1\tEfficiency\tEFFICIENCY",
      "Pump\tPU1\tPrice\t0.3",
      "Pump\tPU1\tPattern\tNIGHT",
    ]);
  });

  it("writes water quality data", () => {
    const inp = exportInp(
      aProject({
        options: dataOf({
          [optionProps.bulkOrder]: "1",
          [optionProps.wallOrder]: "Zero",
          [optionProps.globalBulk]: "-0.5",
        }),
        junctions: [
          aJunction("J1", {
            [junctionProps.emitter]: "0.4",
            [junctionProps.initialQuality]: "0.5",
            [junctionProps.sourceQuality]: "1.2",
            [junctionProps.sourcePattern]: "DOSING",
            [junctionProps.sourceType]: "MASS",
          }),
        ],
        reservoirs: [
          aNode("R1", {
            [reservoirProps.initialQuality]: "1",
            [reservoirProps.sourceQuality]: "0",
            [reservoirProps.sourceType]: "CONCEN",
          }),
        ],
        tanks: [
          aNode("T1", {
            [tankProps.mixingModel]: "2Comp",
            [tankProps.mixingFraction]: "0.3",
            [tankProps.bulkCoefficient]: "-0.1",
          }),
          aNode("T2", { [tankProps.mixingModel]: "Mixed" }),
        ],
        pipes: [
          aLink("P1", {
            [pipeProps.bulkCoefficient]: "-0.2",
            [pipeProps.wallCoefficient]: "-1",
          }),
        ],
      }),
    );

    expect(rowsOf(inp, "EMITTERS")).toEqual(["J1\t0.4"]);
    expect(rowsOf(inp, "QUALITY")).toEqual(["J1\t0.5", "R1\t1"]);
    expect(rowsOf(inp, "SOURCES")).toEqual(["J1\tMASS\t1.2\tDOSING"]);
    expect(rowsOf(inp, "MIXING")).toEqual(["T1\t2Comp\t0.3"]);
    expect(rowsOf(inp, "REACTIONS")).toEqual([
      "Bulk\tP1\t-0.2",
      "Wall\tP1\t-1",
      "Tank\tT1\t-0.1",
      "Order Bulk\t1",
      "Order Tank\t1",
      "Order Wall\t0",
      "Global Bulk\t-0.5",
    ]);
  });

  it("writes times and options", () => {
    const inp = exportInp(
      aProject({
        options: dataOf({
          [optionProps.flowUnits]: "LPS",
          [optionProps.headlossFormula]: "D-W",
          [optionProps.unbalanced]: "Stop",
          [optionProps.globalPattern]: "DAILY",
          [optionProps.statusReport]: "Full",
          [optionProps.qualityParameter]: "Chlorine",
          [optionProps.qualityUnits]: "mg/L",
          [optionProps.duration]: "24:00 ",
          [optionProps.qualityTimestep]: "0:05 ",
          [optionProps.startClockTime]: "6 am",
          [optionProps.headError]: "0",
          [optionProps.flowChange]: "0.01",
          [optionProps.demandModel]: "DDA",
          [optionProps.requiredPressure]: "0.1",
        }),
      }),
    );

    expect(rowsOf(inp, "TIMES")).toEqual([
      "Duration\t24:00",
      "Quality Timestep\t0:05",
      "Start ClockTime\t6 am",
    ]);
    expect(rowsOf(inp, "REPORT")).toEqual(["Status\tFull"]);
    expect(rowsOf(inp, "OPTIONS")).toEqual([
      "Units\tLPS",
      "Headloss\tD-W",
      "FLOWCHANGE\t0.01",
      "Unbalanced\tStop",
      "Pattern\tDAILY",
      "Quality\tChlorine\tmg/L",
    ]);
  });

  it("writes pressure driven options for that demand model", () => {
    const inp = exportInp(
      aProject({
        options: dataOf({
          [optionProps.demandModel]: "PDA",
          [optionProps.minimumPressure]: "0",
          [optionProps.requiredPressure]: "20",
          [optionProps.pressureExponent]: "0.5",
        }),
      }),
    );

    expect(rowsOf(inp, "OPTIONS")).toEqual([
      "Unbalanced\tContinue 10",
      "Demand Model\tPDA",
      "Minimum Pressure\t0",
      "Required Pressure\t20",
      "Pressure Exponent\t0.5",
    ]);
  });

  it("writes the traced node as the quality option", () => {
    const inp = exportInp(
      aProject({
        options: dataOf({
          [optionProps.qualityParameter]: "Trace",
          [optionProps.qualityUnits]: "mg/L",
          [optionProps.traceNode]: "R1",
        }),
      }),
    );

    expect(rowsOf(inp, "OPTIONS")).toContain("Quality\tTrace R1");
  });

  it("converts a quality timestep stored in minutes", () => {
    const inp = exportInp(
      aProject({ options: dataOf({ [optionProps.qualityTimestep]: "5" }) }),
    );

    expect(rowsOf(inp, "TIMES")).toEqual(["Quality Timestep\t0:05"]);
  });

  it("writes coordinates at full precision", () => {
    const missing = -1e10;
    const inp = exportInp(
      aProject({
        junctions: [
          { ...aJunction("J1"), x: 145.123456789, y: -38.25 },
          { ...aJunction("J2"), x: missing, y: missing },
        ],
        pipes: [
          aLink(
            "P1",
            {},
            {
              vertices: [
                { x: 1.5, y: 2 },
                { x: 3, y: 4.25 },
              ],
            },
          ),
        ],
        labels: [aLabel("Depot", 10.5, 20)],
      }),
    );

    expect(rowsOf(inp, "COORDINATES")).toEqual(["J1\t145.123456789\t-38.25"]);
    expect(rowsOf(inp, "VERTICES")).toEqual(["P1\t1.5\t2", "P1\t3\t4.25"]);
    expect(rowsOf(inp, "LABELS")).toEqual(['10.5\t20\t"Depot"']);
  });

  it("keeps free text from breaking the file", () => {
    const inp = exportInp(
      aProject({
        title: "[DRAFT] network",
        notes: ["Built in 1998"],
        junctions: [aJunction("J1", { [commentIndex]: "first\r\nsecond" })],
      }),
    );

    expect(rowsOf(inp, "TITLE")).toEqual([";[DRAFT] network", "Built in 1998"]);
    expect(rowsOf(inp, "JUNCTIONS")).toEqual(["J1\t\t\t\t;first second"]);
  });

  it("omits empty sections", () => {
    expect(exportInp(aProject())).toEqual(
      [
        "[REACTIONS]",
        "Order Wall\t1",
        "",
        "[OPTIONS]",
        "Unbalanced\tContinue 10",
        "",
        "[END]",
        "",
      ].join("\n"),
    );
  });

  const tankLevels = {
    [tankProps.elevation]: "50",
    [tankProps.initialLevel]: "2",
    [tankProps.minLevel]: "1",
    [tankProps.maxLevel]: "4",
    [tankProps.diameter]: "12",
  };

  const aProject = (overrides: Partial<NetProject> = {}): NetProject => ({
    title: "",
    notes: [],
    options: [],
    isAutoLengthOn: false,
    patterns: [],
    curves: [],
    junctions: [],
    reservoirs: [],
    tanks: [],
    pipes: [],
    pumps: [],
    valves: [],
    simpleControls: [],
    ruleBasedControls: [],
    labels: [],
    ...overrides,
  });

  const dataOf = (values: Record<number, string> = {}): string[] =>
    Array.from({ length: 45 }, (_, index) => values[index] ?? "");

  const aNode = (id: string, values?: Record<number, string>): NetNode => ({
    id,
    x: 0,
    y: 0,
    data: dataOf(values),
  });

  const aJunction = (
    id: string,
    values?: Record<number, string>,
    demands: string[] = [],
  ): NetJunction => ({ ...aNode(id, values), demands });

  const aLink = (
    id: string,
    values?: Record<number, string>,
    overrides: Partial<NetLink> = {},
  ): NetLink => ({
    id,
    startNodeId: "A",
    endNodeId: "B",
    vertices: [],
    data: dataOf(values),
    ...overrides,
  });

  const aLabel = (text: string, x: number, y: number) => ({
    text,
    x,
    y,
    anchorNodeId: "",
    fontName: "Arial",
    fontSize: 10,
    isBold: false,
    isItalic: false,
    meterType: 0,
    meterId: "",
  });

  const rowsOf = (inp: string, sectionName: string): string[] => {
    const lines = inp.split("\n");
    const start = lines.indexOf(`[${sectionName}]`);
    if (start === -1) return [];

    return lines.slice(start + 1, lines.indexOf("", start));
  };
});
