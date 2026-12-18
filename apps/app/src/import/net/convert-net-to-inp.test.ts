import { Junction, Pipe, Pump, Reservoir, Tank } from "src/hydraulic-model";
import { parseInp } from "src/import/inp";
import { getAssetsByType, getByLabel } from "src/__helpers__/asset-queries";
import { convertNetToInp } from "./index";
import {
  epanet20Example,
  epanet22Example,
  readFixture,
} from "./__helpers__/fixtures";

describe("convertNetToInp", () => {
  it("opens a project saved by EPANET 2.0", () => {
    const inp = convertNetToInp(readFixture(epanet20Example));

    const { hydraulicModel, projectSettings, simulationSettings, isMadeByApp } =
      parseInp(inp);

    const { assets } = hydraulicModel;
    expect(isMadeByApp).toEqual(false);
    expect(getAssetsByType(assets, "junction")).toHaveLength(9);
    expect(getAssetsByType(assets, "reservoir")).toHaveLength(1);
    expect(getAssetsByType(assets, "tank")).toHaveLength(1);
    expect(getAssetsByType(assets, "pipe")).toHaveLength(12);
    expect(getAssetsByType(assets, "pump")).toHaveLength(1);

    const junction = getByLabel(assets, "11") as Junction;
    expect(junction.elevation).toEqual(710);
    expect(junction.coordinates).toEqual([30, 70]);

    const [reservoir] = getAssetsByType<Reservoir>(assets, "reservoir");
    expect(reservoir.head).toEqual(800);

    const tank = getByLabel(assets, "2") as Tank;
    expect(tank.elevation).toEqual(850);
    expect(tank.initialLevel).toEqual(120);
    expect(tank.diameter).toEqual(50.5);

    const pipe = getByLabel(assets, "110") as Pipe;
    expect(pipe.length).toEqual(200);
    expect(pipe.diameter).toEqual(18);
    expect(pipe.roughness).toEqual(100);
    expect(pipe.connections).toEqual([tank.id, getByLabel(assets, "12")!.id]);

    const [pump] = getAssetsByType<Pump>(assets, "pump");
    expect(pump.definitionType).toEqual("designPointCurve");
    expect(pump.connections).toEqual([
      reservoir.id,
      getByLabel(assets, "10")!.id,
    ]);

    expect(projectSettings.headlossFormula).toEqual("H-W");
    expect(simulationSettings.timing).toMatchObject({
      duration: 24 * 3600,
      hydraulicTimestep: 3600,
      patternTimestep: 2 * 3600,
      qualityTimestep: 5 * 60,
    });
  });

  it("opens a project saved by EPANET 2.2", () => {
    const inp = convertNetToInp(readFixture(epanet22Example));

    const { hydraulicModel, simulationSettings } = parseInp(inp);

    const { assets } = hydraulicModel;
    expect(getAssetsByType(assets, "junction")).toHaveLength(9);
    expect(getAssetsByType(assets, "reservoir")).toHaveLength(2);
    expect(getAssetsByType(assets, "pipe")).toHaveLength(14);

    const pipe = getByLabel(assets, "P1") as Pipe;
    expect(pipe.diameter).toEqual(300);
    expect(pipe.connections).toEqual([
      getByLabel(assets, "R1")!.id,
      getByLabel(assets, "1")!.id,
    ]);
    expect(simulationSettings.demandModel).toEqual("PDA");
  });
});
