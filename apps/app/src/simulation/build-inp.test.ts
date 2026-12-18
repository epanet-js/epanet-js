import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { HydraulicModel } from "src/hydraulic-model";
import { SimulationSettingsBuilder } from "src/__helpers__/simulation-settings-builder";
import {
  buildInp,
  buildInpToFile,
  buildSimulationInp,
  buildSimulationInpBytes,
  getLsxRequirements,
} from "./build-inp";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type DemandAdjustments,
  FlowModulatingValveControl,
  type ValveTimedSettingStep,
} from "@epanet-js/hydraulic-model";
import { presets } from "@epanet-js/project-settings";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";

describe("build inp", () => {
  it("adds reservoirs", () => {
    const IDS = { R1: 1, R2: 2 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aReservoir(IDS.R1, {
        head: 10,
      })
      .aReservoir(IDS.R2, {
        head: 20,
        elevation: 55,
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("[RESERVOIRS]");
    expect(inp).toContain("1\t10");
    expect(inp).toContain("2\t20");
  });

  it("adds junctions", () => {
    const IDS = { J1: 1, J2: 2 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, {
        elevation: 10,
      })
      .aJunctionDemand(IDS.J1, [{ baseDemand: 1 }])
      .aJunction(IDS.J2, {
        elevation: 20,
      })
      .aJunctionDemand(IDS.J2, [{ baseDemand: 2 }])
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("[JUNCTIONS]");
    expect(inp).toContain("1\t10");
    expect(inp).toContain("2\t20");
    expect(inp).toContain("[DEMANDS]");
    expect(inp).toContain("1\t1");
    expect(inp).toContain("2\t2");
  });

  describe("junction demands", () => {
    it("exports multiple demand categories per junction", () => {
      const IDS = { J1: 1, PAT1: 100, PAT2: 101 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [
          { baseDemand: 5 },
          { baseDemand: 10, patternId: IDS.PAT1 },
          { baseDemand: 15, patternId: IDS.PAT2 },
        ])
        .aDemandPattern(IDS.PAT1, "residential", [0.8, 1.2, 1.0])
        .aDemandPattern(IDS.PAT2, "commercial", [1.0, 1.5, 0.5])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[DEMANDS]");
      expect(inp).toContain("1\t5"); // constant demand
      expect(inp).toContain(`1\t10\tresidential`);
      expect(inp).toContain(`1\t15\tcommercial`);
      expect(inp).toContain("[PATTERNS]");
      expect(inp).toContain(`residential\t0.8\t1.2\t1`);
      expect(inp).toContain(`commercial\t1\t1.5\t0.5`);
    });

    it("omits pattern ID for constant demands (uses default pattern)", () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 25 }])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("1\t25"); //constant demand
      expect(inp).not.toContain("1\t25\t");
    });

    it("includes pattern ID for pattern demands", () => {
      const IDS = { J1: 1, PAT1: 100 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 30, patternId: IDS.PAT1 }])
        .aDemandPattern(IDS.PAT1, "daily", [0.5, 1.0, 1.5])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain(`1\t30\tdaily`);
    });
  });

  it("adds pipes", () => {
    const IDS = { NODE1: 1, NODE2: 2, NODE3: 3, PIPE1: 4, PIPE2: 5 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aNode(IDS.NODE3)
      .aPipe(IDS.PIPE1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        length: 10,
        diameter: 100,
        roughness: 1,
        initialStatus: "open",
      })
      .aPipe(IDS.PIPE2, {
        startNodeId: IDS.NODE2,
        endNodeId: IDS.NODE3,
        length: 20,
        diameter: 200,
        roughness: 2,
        initialStatus: "closed",
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("[PIPES]");
    // Minor loss (0) and status (Open) are EPANET defaults, so they're omitted.
    expect(inp).toContain("4\t1\t2\t10\t100\t1\n");
    expect(inp).not.toContain("4\t1\t2\t10\t100\t1\t0\tOpen");
    // A non-default status keeps both trailing columns.
    expect(inp).toContain("5\t2\t3\t20\t200\t2\t0\tClosed");
  });

  it("writes MISSING for a null roughness", () => {
    const IDS = { NODE1: 1, NODE2: 2, PIPE: 3 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aPipe(IDS.PIPE, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        length: 10,
        diameter: 100,
        roughness: null,
        initialStatus: "open",
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      headlossFormula: "H-W",
    });

    expect(inp).toContain("3\t1\t2\t10\t100\tMISSING\n");
    expect(inp).not.toContain("3\t1\t2\t10\t100\t130");
  });

  describe("roughness inferred from the pipe library", () => {
    const IDS = { NODE1: 1, NODE2: 2, PIPE: 3 };

    const modelWith = ({
      material,
      roughness = null,
    }: {
      material?: string;
      roughness?: number | null;
    }) =>
      HydraulicModelBuilder.with()
        .aNode(IDS.NODE1)
        .aNode(IDS.NODE2)
        .aPipe(IDS.PIPE, {
          startNodeId: IDS.NODE1,
          endNodeId: IDS.NODE2,
          length: 10,
          diameter: 100,
          roughness,
          material,
          initialStatus: "open",
        })
        .aPipeMaterial({
          label: "Cast Iron",
          entries: [{ age: 0, roughness: 120 }],
        })
        .build();

    const build = (
      hydraulicModel: ReturnType<HydraulicModelBuilder["build"]>,
    ) =>
      buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        headlossFormula: "H-W",
      });

    it("writes the inferred roughness instead of MISSING", () => {
      const inp = build(modelWith({ material: "Cast Iron" }));

      expect(inp).toContain("3\t1\t2\t10\t100\t120\n");
    });

    it("keeps the roughness stored on the pipe", () => {
      const inp = build(modelWith({ material: "Cast Iron", roughness: 90 }));

      expect(inp).toContain("3\t1\t2\t10\t100\t90\n");
    });

    it("still writes MISSING when nothing can be inferred", () => {
      const inp = build(modelWith({ material: "PVC" }));

      expect(inp).toContain("3\t1\t2\t10\t100\tMISSING\n");
    });
  });

  it("writes MISSING for a null pipe length", () => {
    const IDS = { NODE1: 1, NODE2: 2, PIPE: 3 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aPipe(IDS.PIPE, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        length: null,
        diameter: 100,
        roughness: 130,
        initialStatus: "open",
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      headlossFormula: "H-W",
    });

    expect(inp).toContain("3\t1\t2\tMISSING\t100\t130");
  });

  it("writes MISSING for a null pipe diameter", () => {
    const IDS = { NODE1: 1, NODE2: 2, PIPE: 3 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aPipe(IDS.PIPE, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        length: 10,
        diameter: null,
        roughness: 130,
        initialStatus: "open",
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      headlossFormula: "H-W",
    });

    expect(inp).toContain("3\t1\t2\t10\tMISSING\t130");
  });

  it("writes MISSING for a pipe that lost one of its nodes", () => {
    const IDS = { NODE1: 1, NODE2: 2, PIPE: 3 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aPipe(IDS.PIPE, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        length: 10,
        diameter: 100,
        initialStatus: "open",
      })
      .build();

    // The pipe loses its end node: remove NODE2 but keep the dangling pipe.
    hydraulicModel.assets.delete(IDS.NODE2);

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      headlossFormula: "H-W",
    });

    // EPANET will report the undefined node "MISSING" instead of the app crashing.
    expect(inp).toContain("3\t1\tMISSING\t");
  });

  it("keeps minor loss and status when the minor loss is not zero", () => {
    const IDS = { NODE1: 1, NODE2: 2, PIPE: 3 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aPipe(IDS.PIPE, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        length: 10,
        diameter: 100,
        roughness: 130,
        minorLoss: 5,
        initialStatus: "open",
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      headlossFormula: "H-W",
    });

    expect(inp).toContain("3\t1\t2\t10\t100\t130\t5\tOpen");
  });

  it("adds pipes with check valve status", () => {
    const IDS = { NODE1: 1, NODE2: 2, CVPIPE: 3 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aPipe(IDS.CVPIPE, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        length: 15,
        diameter: 150,
        roughness: 1.5,
        initialStatus: "cv",
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("[PIPES]");
    expect(inp).toContain("3\t1\t2\t15\t150\t1.5\t0\tCV");
  });

  it("adds valves", () => {
    const IDS = { NODE1: 1, NODE2: 2, NODE3: 3, VALVE1: 4, VALVE2: 5 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aNode(IDS.NODE3)
      .aValve(IDS.VALVE1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        initialStatus: "active",
        setting: 10,
        diameter: 20,
        kind: "tcv",
        minorLoss: 0.1,
      })
      .aValve(IDS.VALVE2, {
        startNodeId: IDS.NODE2,
        endNodeId: IDS.NODE3,
        initialStatus: "closed",
        setting: 12,
        diameter: 22,
        kind: "tcv",
        minorLoss: 0.2,
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("[VALVES]");
    expect(inp).toContain("4\t1\t2\t20\tTCV\t10\t0.1");
    expect(inp).toContain("5\t2\t3\t22\tTCV\t12\t0.2");
    expect(inp).toContain("[STATUS]");
    expect(inp).toContain("5\tClosed");
  });

  it("omits the [SCRIPT] section when no control requires a script", () => {
    const IDS = { NODE1: 1, NODE2: 2, VALVE1: 3 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aValve(IDS.VALVE1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        kind: "prv",
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).not.toContain("[SCRIPT]");
  });

  it("adds the [SCRIPT] section when a PRV has a target node", () => {
    const IDS = { NODE1: 1, NODE2: 2, VALVE1: 3 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aValve(IDS.VALVE1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        kind: "prv",
        setting: 30,
        targetNodeId: IDS.NODE2,
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("[SCRIPT]");
    expect(inp).toContain("function on_hydraulic_step()");
    expect(inp).toContain(
      `simulate_remote_setpoint_prv("${IDS.VALVE1}", "${IDS.NODE2}", 30, "${IDS.NODE1}")`,
    );
  });

  describe("flow-modulating valve controls", () => {
    const IDS = { R1: 1, J1: 2, J2: 3, V1: 4, P1: 5, P2: 6, J3: 7 } as const;
    const points = [
      { flow: 3, pressure: 20 },
      { flow: 5, pressure: 24 },
      { flow: 7, pressure: 30 },
    ];

    const buildModelWithFmv = (
      control: Partial<Omit<FlowModulatingValveControl, "id" | "type">> = {},
    ) =>
      HydraulicModelBuilder.with()
        .aReservoir(IDS.R1)
        .aNode(IDS.J1)
        .aNode(IDS.J2)
        .aPipe(IDS.P1, { startNodeId: IDS.R1, endNodeId: IDS.J1 })
        .aValve(IDS.V1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          kind: "prv",
          setting: 25,
          targetNodeId: IDS.J2,
        })
        .aPipe(IDS.P2, { startNodeId: IDS.J2, endNodeId: IDS.R1 })
        .aJunction(IDS.J3, { isActive: false })
        .aFlowModulatingValveControl({
          linkId: IDS.V1,
          points,
          interpolate: true,
          sensorLinkId: IDS.V1,
          controlNodeId: IDS.J2,
          ...control,
        })
        .build();

    const exportInp = (hydraulicModel: HydraulicModel) =>
      buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

    it("emits the valve's row in the [SCRIPT] section", () => {
      const inp = exportInp(buildModelWithFmv());

      expect(inp).toContain("[SCRIPT]");
      expect(inp).toContain(
        `{valve_id="${IDS.V1}",flows={3,5,7},pressures={20,24,30},interpolate=true,sensor_link_id="${IDS.V1}",control_node_id="${IDS.J2}",is_local=true,inlet_node_id="${IDS.J1}",outlet_node_id="${IDS.J2}"},`,
      );
      expect(inp).toContain("fmvalve_step(FMVALVE_VALVES)");
    });

    it("writes a step grid, a remote sensor and a remote control node", () => {
      const inp = exportInp(
        buildModelWithFmv({
          interpolate: false,
          sensorLinkId: IDS.P2,
          controlNodeId: IDS.R1,
        }),
      );

      expect(inp).toContain(
        `{valve_id="${IDS.V1}",flows={3,5,7},pressures={20,24,30},interpolate=false,sensor_link_id="${IDS.P2}",control_node_id="${IDS.R1}",is_local=false,inlet_node_id="${IDS.J1}",outlet_node_id="${IDS.J2}"},`,
      );
    });

    it("starts the valve at the control's first pressure, not the model setting", () => {
      const withZeroSetting = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1)
        .aNode(IDS.J1)
        .aNode(IDS.J2)
        .aPipe(IDS.P1, { startNodeId: IDS.R1, endNodeId: IDS.J1 })
        .aValve(IDS.V1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          kind: "prv",
          diameter: 100,
          setting: 0,
          minorLoss: 0,
        })
        .aFlowModulatingValveControl({
          linkId: IDS.V1,
          points,
          interpolate: true,
          sensorLinkId: IDS.V1,
          controlNodeId: IDS.J2,
        })
        .build();

      const inp = exportInp(withZeroSetting);

      expect(inp).toContain(`${IDS.V1}\t${IDS.J1}\t${IDS.J2}\t100\tPRV\t20\t0`);
    });

    it("drops the remote-setpoint row of the same valve", () => {
      const hydraulicModel = buildModelWithFmv();

      const inp = exportInp(hydraulicModel);

      expect(inp).not.toContain("simulate_remote_setpoint_prv");
      expect(getLsxRequirements(hydraulicModel)).toEqual({
        isRequired: true,
        remoteSetpointPrvs: [],
        variableSpeedPumps: [],
        flowModulatingValves: [hydraulicModel.assets.get(IDS.V1)!.label],
        levelOpeningValves: [],
      });
    });
  });

  describe("variable speed pump controls", () => {
    const buildModelWithVsp = () => {
      const IDS = { N1: 1, N2: 2, T1: 3, PU1: 4, PU2: 5 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aNode(IDS.N1)
        .aNode(IDS.N2)
        .aTank(IDS.T1)
        .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
        .aPump(IDS.PU2, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
        .aVariableSpeedPumpControl({
          linkId: IDS.PU1,
          quantity: "level",
          targetId: IDS.T1,
          target: 4.5,
          minSpeed: 0.3,
          maxSpeed: 1,
          laggedPumpIds: [IDS.PU2],
          schedule: [
            { time: 0, target: 3 },
            { time: 21600, target: 4.5 },
          ],
        })
        .build();

      return { IDS, hydraulicModel };
    };

    it("emits a variable speed pump script call in the [SCRIPT] section for each control", () => {
      const { IDS, hydraulicModel } = buildModelWithVsp();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[SCRIPT]");
      expect(inp).toContain("function on_hydraulic_step()");
      expect(inp).toContain("function on_hydraulics_solved()");

      const invocation =
        `{{"${IDS.PU1}","level","${IDS.T1}",4.5,0.3,1,{"${IDS.PU2}"}}}, ` +
        `{["${IDS.PU1}"]={{0,3},{21600,4.5}}}`;
      expect(inp).toContain(`vsp_step(${invocation})`);
      expect(inp).toContain(`vsp_solved(${invocation})`);
      expect(inp).not.toContain("[CONTROLS]");
    });

    describe("tank levels", () => {
      const IDS = { N1: 1, N2: 2, T1: 3, PU1: 4 } as const;

      const buildModelWithTankLevels = (tankIsActive = true) =>
        HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aTank(IDS.T1, { isActive: tankIsActive })
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aVariableSpeedPumpControl({
            linkId: IDS.PU1,
            quantity: "flow",
            targetId: IDS.PU1,
            target: 10,
            minSpeed: 0.5,
            maxSpeed: 1.2,
            laggedPumpIds: [],
            schedule: [],
            tankLevels: { tankId: IDS.T1, offLevel: 9, onLevel: 3 },
          })
          .build();

      it("emits an on and an off control line and keeps them out of the script row", () => {
        const inp = buildInp(buildModelWithTankLevels(), {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).toContain("[CONTROLS]");
        expect(inp).toContain(`LINK ${IDS.PU1} OPEN IF NODE ${IDS.T1} BELOW 3`);
        expect(inp).toContain(
          `LINK ${IDS.PU1} CLOSED IF NODE ${IDS.T1} ABOVE 9`,
        );
        expect(inp).toContain(
          `vsp_step({{"${IDS.PU1}","flow","${IDS.PU1}",10,0.5,1.2,{}}}, {})`,
        );
      });
    });
  });

  it("adds pumps with a curve", () => {
    const IDS = { NODE1: 1, NODE2: 2, NODE3: 3, PUMP1: 4 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aNode(IDS.NODE3)
      .aPump(IDS.PUMP1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        label: "P1",
        initialStatus: "on",
        definitionType: "standardCurve",
        curve: [
          { x: 0, y: 60 },
          { x: 20, y: 40 },
          { x: 40, y: 0 },
        ],
        speed: 0.8,
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("[PUMPS]");
    expect(inp).toContain("4\t1\t2\tHEAD P1\tSPEED 0.8");
    // Pump curve definition
    expect(inp).toContain("P1\t0\t60");
    expect(inp).toContain("P1\t20\t40");
    expect(inp).toContain("P1\t40\t0");
  });

  it("adds pumps with power definition", () => {
    const IDS = { NODE1: 1, NODE2: 2, NODE3: 3, PUMP1: 4 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aNode(IDS.NODE3)
      .aPump(IDS.PUMP1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        initialStatus: "on",
        definitionType: "power",
        speed: 0.7,
        power: 100,
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("[PUMPS]");
    expect(inp).toContain("4\t1\t2\tPOWER 100\tSPEED 0.7");
  });

  it("writes MISSING for a missing power on a power pump", () => {
    const IDS = { NODE1: 1, NODE2: 2, PUMP1: 4 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aPump(IDS.PUMP1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        initialStatus: "on",
        definitionType: "power",
        speed: 0.7,
      })
      .build();
    hydraulicModel.assets.get(IDS.PUMP1)!.setProperty("power", undefined);

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("4\t1\t2\tPOWER MISSING\tSPEED 0.7");
  });

  it("writes HEAD MISSING for a curve pump that has no curve", () => {
    const IDS = { NODE1: 1, NODE2: 2, PUMP1: 4 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aPump(IDS.PUMP1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        initialStatus: "on",
        definitionType: "designPointCurve",
        curve: [],
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("4\t1\t2\tHEAD MISSING");
    // No curve rows are emitted for a missing curve.
    expect(inp).not.toContain(";PUMP:");
  });

  it("writes HEAD MISSING for a named-curve pump that has no curveId", () => {
    const IDS = { NODE1: 1, NODE2: 2, PUMP1: 4 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aPump(IDS.PUMP1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        initialStatus: "on",
        definitionType: "curveId",
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("4\t1\t2\tHEAD MISSING");
  });

  it("does not include status for pumps when speed not 1", () => {
    const IDS = {
      NODE1: 1,
      NODE2: 2,
      NODE3: 3,
      NODE4: 4,
      PUMP1: 5,
      PUMP2: 6,
      PUMP3: 7,
    };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aNode(IDS.NODE1)
      .aNode(IDS.NODE2)
      .aNode(IDS.NODE3)
      .aNode(IDS.NODE4)
      .aPump(IDS.PUMP1, {
        startNodeId: IDS.NODE1,
        endNodeId: IDS.NODE2,
        initialStatus: "on",
        definitionType: "power",
        speed: 0.7,
        power: 10,
      })
      .aPump(IDS.PUMP2, {
        startNodeId: IDS.NODE2,
        endNodeId: IDS.NODE3,
        initialStatus: "off",
        definitionType: "power",
        speed: 0.8,
        power: 20,
      })
      .aPump(IDS.PUMP3, {
        startNodeId: IDS.NODE3,
        endNodeId: IDS.NODE4,
        initialStatus: "on",
        definitionType: "power",
        speed: 1,
        power: 30,
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("[PUMPS]");
    expect(inp).toContain("5\t1\t2\tPOWER 10\tSPEED 0.7");
    expect(inp).toContain("6\t2\t3\tPOWER 20\tSPEED 0.8");
    expect(inp).toContain("7\t3\t4\tPOWER 30\tSPEED 1");
    expect(inp).toContain("[STATUS]");
    expect(inp).toContain("5\t0.7");
    expect(inp).toContain("6\tClosed");
    expect(inp).toContain("7\tOpen");
  });

  it("includes simulation settings", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();

    const simulationSettings = SimulationSettingsBuilder.with().build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings,
    });

    expect(inp).toContain("[TIMES]");
    expect(inp).toContain("Duration\t0");

    expect(inp).toContain("[REPORT]");
    expect(inp).toContain("Status\tYES");
    expect(inp).toContain("Summary\tNo");
    expect(inp).toContain("Page\t0");

    expect(inp).toContain("[OPTIONS]");
    expect(inp).toContain("Accuracy\t0.001");
    expect(inp).toContain("Units\tLPS");
    expect(inp).toContain("Quality\tNONE");
    expect(inp).toContain("Headloss\tH-W");
    expect(inp).toContain("Demand Multiplier\t1");

    expect(inp.split("\n").at(-1)).toEqual("[END]");
  });

  describe("missing tank levels", () => {
    const tankWithMissingLevels = () =>
      HydraulicModelBuilder.with()
        .aTank(1, {
          elevation: 50,
          initialLevel: null,
          minLevel: null,
          maxLevel: null,
          diameter: null,
        })
        .build();

    it("coalesces missing tank levels to 0 in a steady-state run", () => {
      const inp = buildInp(tankWithMissingLevels(), {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 0 })
          .build(),
      });

      expect(inp).toContain("[TANKS]");
      expect(inp).toContain("1\t50\t0\t0\t0\t0");
      expect(inp).not.toContain("MISSING");
    });

    it("writes MISSING for missing tank levels in an EPS run", () => {
      const inp = buildInp(tankWithMissingLevels(), {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 3600 })
          .build(),
      });

      expect(inp).toContain("1\t50\tMISSING\tMISSING\tMISSING\tMISSING");
    });
  });

  describe("a tank whose geometry is a volume curve", () => {
    const tankWithVolumeCurve = (diameter: number | null) =>
      HydraulicModelBuilder.with()
        .aCurve({
          id: 2,
          label: "VOL1",
          type: "volume",
          points: [
            { x: 5, y: 0 },
            { x: 25, y: 272 },
          ],
        })
        .aTank(1, {
          elevation: 50,
          initialLevel: 15,
          minLevel: 5,
          maxLevel: 25,
          minVolume: 0,
          diameter,
          volumeCurveId: 2,
        })
        .build();

    it("writes a non-zero diameter when the source stated none", () => {
      const inp = buildInp(tankWithVolumeCurve(null), {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 3600 })
          .build(),
      });

      expect(inp).toContain("1\t50\t15\t5\t25\t1\t0\tVOL1");
    });

    it("keeps a stated diameter alongside the curve", () => {
      const inp = buildInp(tankWithVolumeCurve(31), {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 3600 })
          .build(),
      });

      expect(inp).toContain("1\t50\t15\t5\t25\t31\t0\tVOL1");
    });
  });

  it("includes demand model DDA without pressure fields", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();

    const simulationSettings = SimulationSettingsBuilder.with()
      .demandModel("DDA")
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings,
    });

    expect(inp).toContain("Demand Model\tDDA");
    expect(inp).not.toContain("Minimum Pressure");
    expect(inp).not.toContain("Required Pressure");
    expect(inp).not.toContain("Pressure Exponent");
  });

  it("includes demand model PDA with pressure fields", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();

    const simulationSettings = SimulationSettingsBuilder.with()
      .demandModel("PDA")
      .minimumPressure(5)
      .requiredPressure(20)
      .pressureExponent(0.8)
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings,
    });

    expect(inp).toContain("Demand Model\tPDA");
    expect(inp).toContain("Minimum Pressure\t5");
    expect(inp).toContain("Required Pressure\t20");
    expect(inp).toContain("Pressure Exponent\t0.8");
  });

  it("writes Pressure option when non-default for unit system", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();
    const units = { ...presets.LPS.units, pressure: "kPa" as const };

    const inp = buildInp(hydraulicModel, {
      units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("Pressure\tKPA");
  });

  it("does not write Pressure option when default for metric system", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).not.toContain("Pressure\t");
  });

  it("does not write Pressure option when default for US system", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();

    const inp = buildInp(hydraulicModel, {
      units: presets.GPM.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).not.toContain("Pressure\t");
  });

  it("writes Pressure option for US system with non-default pressure", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();
    const units = { ...presets.GPM.units, pressure: "bar" as const };

    const inp = buildInp(hydraulicModel, {
      units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("Pressure\tBAR");
  });

  it("includes emitter exponent in output", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();

    const simulationSettings = SimulationSettingsBuilder.with()
      .emitterExponent(0.7)
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings,
    });

    expect(inp).toContain("Emitter Exponent\t0.7");
  });

  it("exports TRACE with valid AssetId as node label", () => {
    const TANK_ID = 1;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aTank(TANK_ID, { label: "Tank23" })
      .build();

    const simulationSettings = SimulationSettingsBuilder.with()
      .qualitySimulationType("trace")
      .qualityTraceNodeId(TANK_ID)
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings,
    });

    expect(inp).toContain("Quality\tTRACE 1");
  });

  it("exports TRACE with valid AssetId using label when labelIds enabled", () => {
    const TANK_ID = 1;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aTank(TANK_ID, { label: "Tank23" })
      .build();

    const simulationSettings = SimulationSettingsBuilder.with()
      .qualitySimulationType("trace")
      .qualityTraceNodeId(TANK_ID)
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings,
      labelIds: true,
    });

    expect(inp).toContain("Quality\tTRACE Tank23");
  });

  it("exports TRACE without node when AssetId is null", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();

    const simulationSettings = SimulationSettingsBuilder.with()
      .qualitySimulationType("trace")
      .qualityTraceNodeId(null)
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings,
    });

    expect(inp).toContain("Quality\tTRACE");
  });

  it("includes visualization settings for epanet", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      geolocation: true,
    });

    expect(inp).toContain("[BACKDROP]");
    expect(inp).toContain("Units\tDEGREES");
  });

  it("includes haadloss formula", () => {
    const hydraulicModel = HydraulicModelBuilder.with().build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      headlossFormula: "D-W",
    });

    expect(inp).toContain("Headloss\tD-W");
  });

  it("detects units based on the flow units of the model", () => {
    const hydraulicModel = HydraulicModelBuilder.with({}).build();

    const inp = buildInp(hydraulicModel, {
      units: presets.GPM.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(inp).toContain("Units\tGPM");
  });

  it("includes geographical info when requested", () => {
    const IDS = { J1: 1, J2: 2, J3: 3, P1: 4, V1: 5 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { coordinates: [10, 1] })
      .aJunction(IDS.J2, { coordinates: [20, 2] })
      .aJunction(IDS.J3, { coordinates: [30, 3] })
      .aPipe(IDS.P1, {
        startNodeId: IDS.J1,
        endNodeId: IDS.J2,
        coordinates: [
          [10, 1],
          [14, 1],
          [15, 1],
          [20, 2],
        ],
      })
      .aValve(IDS.V1, {
        startNodeId: IDS.J2,
        endNodeId: IDS.J3,
        coordinates: [
          [20, 2],
          [20, 2.1],
          [20, 2.4],
          [30, 3],
        ],
      })
      .build();

    const without = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });
    expect(without).not.toContain("[COORDINATES]");
    expect(without).not.toContain("[VERTICES]");

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      geolocation: true,
    });

    expect(inp).toContain("[COORDINATES]");
    expect(inp).toContain("1\t10\t1");
    expect(inp).toContain("2\t20\t2");
    expect(inp).toContain("3\t30\t3");

    expect(inp).toContain("[VERTICES]");
    expect(inp).toContain("4\t14\t1");
    expect(inp).toContain("4\t15\t1");
    expect(inp).toContain("5\t20\t2.1");
    expect(inp).toContain("5\t20\t2.4");
  });

  it("signals that inp has been built by this app", () => {
    const IDS = { JUNCTION1: 1 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.JUNCTION1, { coordinates: [10, 1] })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      madeBy: true,
    });

    expect(inp).toContain(";MADE BY EPANET-JS");
    expect(inp).toContain("1");
  });

  it("adds tanks", () => {
    const IDS = { T1: 1, T2: 2 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aTank(IDS.T1, {
        elevation: 100,
        initialLevel: 15,
        minLevel: 5,
        maxLevel: 25,
        diameter: 120,
        minVolume: 14,
        coordinates: [10, 20],
      })
      .aTank(IDS.T2, {
        elevation: 200,
        initialLevel: 10,
        minLevel: 0,
        maxLevel: 30,
        diameter: 50,
        minVolume: 10,
        overflow: true,
        coordinates: [30, 40],
      })
      .build();

    const inp = buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      geolocation: true,
    });

    expect(inp).toContain("[TANKS]");
    expect(inp).toContain("1\t100\t15\t5\t25\t120\t14");
    expect(inp).toContain("2\t200\t10\t0\t30\t50\t10\t*\tYES");
    expect(inp).toContain("[COORDINATES]");
    expect(inp).toContain("1\t10\t20");
    expect(inp).toContain("2\t30\t40");
  });

  describe("customer demands grouped by pattern", () => {
    it("includes customer demands without pattern when no pattern assigned", () => {
      const IDS = { J1: 1, P1: 2, CP1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J1,
          coordinates: [
            [0, 0],
            [10, 0],
          ],
        })
        .aCustomerPoint(IDS.CP1, {
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 25 }])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        customerDemands: true,
      });

      expect(inp).toContain("[DEMANDS]");
      expect(inp).toContain("1\t50");
      expect(inp).toContain("1\t25");
    });

    it("groups customer demands by pattern", () => {
      const IDS = {
        J1: 1,
        P1: 2,
        CP1: 3,
        CP2: 4,
        CP3: 5,
        PAT1: 100,
        PAT2: 101,
      };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J1,
          coordinates: [
            [0, 0],
            [10, 0],
          ],
        })
        .aCustomerPoint(IDS.CP1, {
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP1, [
          { baseDemand: 10, patternId: IDS.PAT1 },
        ])
        .aCustomerPoint(IDS.CP2, {
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP2, [
          { baseDemand: 15, patternId: IDS.PAT1 },
        ])
        .aCustomerPoint(IDS.CP3, {
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP3, [
          { baseDemand: 20, patternId: IDS.PAT2 },
        ])
        .aDemandPattern(IDS.PAT1, "residential", [1, 1.2, 0.8])
        .aDemandPattern(IDS.PAT2, "commercial", [0.5, 1.5, 1.0])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        customerDemands: true,
      });

      expect(inp).toContain("[DEMANDS]");
      expect(inp).toContain("1\t50");
      // Residential pattern should have total of 25 (10 + 15)
      expect(inp).toContain(`1\t25\tresidential`);
      // Commercial pattern should have total of 20
      expect(inp).toContain(`1\t20\tcommercial`);
      // Patterns should be in the PATTERNS section
      expect(inp).toContain("[PATTERNS]");
      expect(inp).toContain(`residential\t1\t1.2\t0.8`);
      expect(inp).toContain(`commercial\t0.5\t1.5\t1`);
    });

    it("handles multiple customer points on same junction without patterns", () => {
      const IDS = { J1: 1, P1: 2, CP1: 3, CP2: 4 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J1,
          coordinates: [
            [0, 0],
            [10, 0],
          ],
        })
        .aCustomerPoint(IDS.CP1, {
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 25 }])
        .aCustomerPoint(IDS.CP2, {
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP2, [{ baseDemand: 30 }])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        customerDemands: true,
      });

      expect(inp).toContain("[DEMANDS]");
      expect(inp).toContain("1\t50");
      // Should aggregate to 55 without a pattern
      expect(inp).toContain("1\t55");
    });

    it("does not include customer demands when disabled", () => {
      const IDS = { J1: 1, P1: 2, CP1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J1,
          coordinates: [
            [0, 0],
            [10, 0],
          ],
        })
        .aCustomerPoint(IDS.CP1, {
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 25 }])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        customerDemands: false,
      });

      expect(inp).toContain("[DEMANDS]");
      expect(inp).toContain("1\t50");
      expect(inp).not.toContain("1\t25");
    });

    it("skips customer demands when they are zero", () => {
      const IDS = { J1: 1, P1: 2, CP1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J1,
          coordinates: [
            [0, 0],
            [10, 0],
          ],
        })
        .aCustomerPoint(IDS.CP1, {
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 0 }])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        customerDemands: true,
      });

      expect(inp).toContain("[DEMANDS]");
      expect(inp).toContain("1\t50");

      const demandsSection = inp.match(/\[DEMANDS\]([\s\S]*?)\n\n/)?.[1] || "";
      expect(demandsSection).not.toContain("1\t0");
    });

    it("includes all patterns by default", () => {
      const IDS = { J1: 1, P1: 2, CP1: 3, PAT1: 100, PAT2: 101 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J1,
          coordinates: [
            [0, 0],
            [10, 0],
          ],
        })
        .aCustomerPoint(IDS.CP1, {
          coordinates: [1, 1],
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP1, [
          { baseDemand: 25, patternId: IDS.PAT1 },
        ])
        .aDemandPattern(IDS.PAT1, "daily_pattern", [0.8, 1.0, 1.2, 1.0])
        .aDemandPattern(IDS.PAT2, "unused_pattern", [0.5, 1.5, 1.0])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        customerDemands: true,
      });

      // All patterns should be in the output by default
      expect(inp).toContain(`daily_pattern\t0.8\t1\t1.2\t1`);
      expect(inp).toContain(`unused_pattern\t0.5\t1.5\t1`);
    });

    it("includes only used patterns when usedPatterns is true", () => {
      const IDS = { J1: 1, P1: 2, CP1: 3, PAT1: 100, PAT2: 101 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J1,
          coordinates: [
            [0, 0],
            [10, 0],
          ],
        })
        .aCustomerPoint(IDS.CP1, {
          coordinates: [1, 1],
          connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
        })
        .aCustomerPointDemand(IDS.CP1, [
          { baseDemand: 25, patternId: IDS.PAT1 },
        ])
        .aDemandPattern(IDS.PAT1, "daily_pattern", [0.8, 1.0, 1.2, 1.0])
        .aDemandPattern(IDS.PAT2, "unused_pattern", [0.5, 1.5, 1.0])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        customerDemands: true,
        usedPatterns: true,
      });

      // Used pattern should be in the output
      expect(inp).toContain(`daily_pattern\t0.8\t1\t1.2\t1`);
      // Unused pattern should NOT be in the output
      expect(inp).not.toContain(`unused_pattern`);
    });
  });

  describe("times section", () => {
    it("outputs duration from epsTiming", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 86400 })
          .build(), // 24 hours
      });

      expect(inp).toContain("[TIMES]");
      expect(inp).toContain("Duration\t24");
    });

    it("outputs hydraulic timestep when defined", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 86400, hydraulicTimestep: 3600 }) // 1 hour timestep
          .build(),
      });

      expect(inp).toContain("[TIMES]");
      expect(inp).toContain("Duration\t24");
      expect(inp).toContain("Hydraulic Timestep\t1");
    });

    it("outputs report timestep when defined", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 86400, reportTimestep: 7200 }) // 2 hour timestep
          .build(),
      });

      expect(inp).toContain("[TIMES]");
      expect(inp).toContain("Report Timestep\t2");
    });

    it("outputs pattern timestep when defined", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 86400, patternTimestep: 10800 }) // 3 hour timestep
          .build(),
      });

      expect(inp).toContain("[TIMES]");
      expect(inp).toContain("Pattern Timestep\t3");
    });

    it("formats time with minutes when not on the hour", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 5400 })
          .build(), // 1 hour 30 minutes
      });

      expect(inp).toContain("Duration\t1:30");
    });

    it("formats time with seconds when not on the minute", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 3723 })
          .build(), // 1 hour 2 minutes 3 seconds
      });

      expect(inp).toContain("Duration\t1:02:03");
    });

    it("formats time as hours only when on exact hours", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({ duration: 172800 }) // 48 hours
          .build(),
      });

      expect(inp).toContain("Duration\t48");
      expect(inp).not.toContain("Duration\t48:");
    });

    it("outputs all timing parameters when all are defined", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({
            duration: 86400, // 24 hours
            hydraulicTimestep: 3600, // 1 hour
            reportTimestep: 7200, // 2 hours
            patternTimestep: 10800, // 3 hours
          })
          .build(),
      });

      expect(inp).toContain("[TIMES]");
      expect(inp).toContain("Duration\t24");
      expect(inp).toContain("Hydraulic Timestep\t1");
      expect(inp).toContain("Report Timestep\t2");
      expect(inp).toContain("Pattern Timestep\t3");
    });

    it("outputs Duration 0 when no simulationSettings is configured", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[TIMES]");
      expect(inp).toContain("Duration\t0");
      expect(inp).not.toContain("Hydraulic Timestep");
      expect(inp).not.toContain("Report Timestep");
      expect(inp).not.toContain("Pattern Timestep");
    });
  });

  describe("inactive assets", () => {
    it("excludes inactive assets when inactiveAssets is 'exclude' (default)", () => {
      const IDS = { J1: 1, J2: 2, J3: 3, P1: 4 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10, isActive: true })
        .aJunction(IDS.J2, { elevation: 20, isActive: false })
        .aJunction(IDS.J3, { elevation: 30, isActive: true })
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J3,
          isActive: false,
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[JUNCTIONS]");
      expect(inp).toContain("1\t10");
      expect(inp).not.toContain("2\t20");
      expect(inp).toContain("3\t30");
      expect(inp).toContain("[PIPES]");
      expect(inp).not.toContain("4\t1\t3");
    });
  });

  describe("constant pattern", () => {
    it("uses 'constant' as default pattern label", () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50 }])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("Pattern\tconstant");
      expect(inp).toContain("constant\t1");
    });

    it("constant pattern does not collide with user patterns with same label", () => {
      const IDS = { J1: 1, PAT1: 100 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50, patternId: IDS.PAT1 }])
        .aDemandPattern(IDS.PAT1, "constant", [1.2, 0.8, 1.0])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      // System default pattern is registered first, so it gets "constant"
      // User pattern with same label gets deduplicated to "constant.1"
      expect(inp).toContain("constant\t1"); // system default pattern
      expect(inp).toContain("constant.1\t1.2\t0.8\t1"); // user pattern
      expect(inp).toContain("Pattern\tconstant"); // default pattern reference
    });
  });

  describe("demand patterns", () => {
    it("includes all demand patterns by default", () => {
      const IDS = { J1: 1, J2: 2, PAT1: 100, PAT2: 101, PAT3: 102 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50, patternId: IDS.PAT1 }])
        .aJunction(IDS.J2, {
          elevation: 20,
        })
        .aJunctionDemand(IDS.J2, [{ baseDemand: 30 }]) // constant demand, no pattern
        .aDemandPattern(IDS.PAT1, "residential", [0.8, 1.2, 1.0])
        .aDemandPattern(IDS.PAT2, "commercial", [1.0, 1.5, 0.5])
        .aDemandPattern(IDS.PAT3, "industrial", [0.5, 1.0, 1.5])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[PATTERNS]");
      expect(inp).toContain("Pattern\tconstant");
      expect(inp).toContain("constant\t1");
      expect(inp).toContain(`residential\t0.8\t1.2\t1`);
      // All patterns should be included by default
      expect(inp).toContain(`commercial\t1\t1.5\t0.5`);
      expect(inp).toContain(`industrial\t0.5\t1\t1.5`);
    });

    it("includes only used demand patterns when usedPatterns is true", () => {
      const IDS = { J1: 1, J2: 2, PAT1: 100, PAT2: 101, PAT3: 102 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50, patternId: IDS.PAT1 }])
        .aJunction(IDS.J2, {
          elevation: 20,
        })
        .aJunctionDemand(IDS.J2, [{ baseDemand: 30 }]) // constant demand, no pattern
        .aDemandPattern(IDS.PAT1, "residential", [0.8, 1.2, 1.0])
        .aDemandPattern(IDS.PAT2, "commercial", [1.0, 1.5, 0.5])
        .aDemandPattern(IDS.PAT3, "industrial", [0.5, 1.0, 1.5])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        usedPatterns: true,
      });

      expect(inp).toContain("[PATTERNS]");
      expect(inp).toContain("Pattern\tconstant");
      expect(inp).toContain("constant\t1");
      expect(inp).toContain(`residential\t0.8\t1.2\t1`);
      // Unused patterns should not be included
      expect(inp).not.toContain(`commercial\t`);
      expect(inp).not.toContain(`industrial\t`);
    });

    it("excludes patterns only used by demands with zero baseDemand when usedPatterns is true", () => {
      const IDS = { J1: 1, PAT1: 100 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 0, patternId: IDS.PAT1 }])
        .aDemandPattern(IDS.PAT1, "residential", [0.8, 1.2, 1.0])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        usedPatterns: true,
      });

      expect(inp).not.toContain(`residential\t`); // Pattern not included
      expect(inp).not.toContain(`1\t0\tresidential`); // Demand not included
    });

    it("includes pattern when multiple junctions reference it", () => {
      const IDS = { J1: 1, J2: 2, PAT1: 100 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 25, patternId: IDS.PAT1 }])
        .aJunction(IDS.J2, {
          elevation: 20,
        })
        .aJunctionDemand(IDS.J2, [{ baseDemand: 50, patternId: IDS.PAT1 }])
        .aDemandPattern(IDS.PAT1, "residential", [0.8, 1.2, 1.0])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain(`residential\t0.8\t1.2\t1`);
      expect(inp).toContain(`1\t25\tresidential`);
      expect(inp).toContain(`2\t50\tresidential`);
    });

    it("splits long patterns across multiple lines (8 factors per line)", () => {
      const IDS = { J1: 1, PAT1: 100 };
      const hourlyPattern = [
        0.5, 0.4, 0.3, 0.3, 0.4, 0.6, 0.9, 1.2, 1.3, 1.2, 1.1, 1.0, 1.0, 1.1,
        1.2, 1.3, 1.4, 1.3, 1.2, 1.1, 1.0, 0.9, 0.7, 0.6,
      ];
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 100, patternId: IDS.PAT1 }])
        .aDemandPattern(IDS.PAT1, "hourly", hourlyPattern)
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const line1 = `hourly\t0.5\t0.4\t0.3\t0.3\t0.4\t0.6\t0.9\t1.2`;
      const line2 = `hourly\t1.3\t1.2\t1.1\t1\t1\t1.1\t1.2\t1.3`;
      const line3 = `hourly\t1.4\t1.3\t1.2\t1.1\t1\t0.9\t0.7\t0.6`;
      expect(inp).toContain(`${line1}\n${line2}\n${line3}`);
    });
  });

  describe("reservoir head patterns", () => {
    it("includes head pattern ID in reservoir line", () => {
      const IDS = { R1: 1, PAT1: 100 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, {
          head: 150,
          headPatternId: IDS.PAT1,
        })
        .aPattern(IDS.PAT1, "head_pat", [1.0, 1.2, 0.8], "reservoirHead")
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[RESERVOIRS]");
      expect(inp).toContain("1\t150\thead_pat");
      expect(inp).toContain("[PATTERNS]");
      expect(inp).toContain("head_pat\t1\t1.2\t0.8");
    });

    it("omits pattern column when no head pattern is assigned", () => {
      const IDS = { R1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("1\t100");
      expect(inp).not.toContain("1\t100\t");
    });

    it("marks head pattern as used when usedPatterns is true", () => {
      const IDS = { R1: 1, PAT1: 100, PAT2: 101 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, {
          head: 150,
          headPatternId: IDS.PAT1,
        })
        .aPattern(IDS.PAT1, "head_pat", [1.0, 1.2, 0.8], "reservoirHead")
        .aPattern(IDS.PAT2, "unused_pat", [0.5, 1.5], "reservoirHead")
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        usedPatterns: true,
      });

      expect(inp).toContain("head_pat\t1\t1.2\t0.8");
      expect(inp).not.toContain("unused_pat");
    });
  });

  describe("pump speed patterns", () => {
    it("includes PATTERN keyword in pump line", () => {
      const IDS = { N1: 1, N2: 2, PUMP1: 3, PAT1: 100 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aNode(IDS.N1)
        .aNode(IDS.N2)
        .aPump(IDS.PUMP1, {
          startNodeId: IDS.N1,
          endNodeId: IDS.N2,
          definitionType: "power",
          power: 50,
          speed: 1.0,
          speedPatternId: IDS.PAT1,
        })
        .aPattern(IDS.PAT1, "speed_pat", [1.0, 0.8, 1.2], "pumpSpeed")
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[PUMPS]");
      expect(inp).toContain("PATTERN speed_pat");
      expect(inp).toContain("[PATTERNS]");
      expect(inp).toContain("speed_pat\t1\t0.8\t1.2");
    });

    it("omits PATTERN keyword when no speed pattern is assigned", () => {
      const IDS = { N1: 1, N2: 2, PUMP1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aNode(IDS.N1)
        .aNode(IDS.N2)
        .aPump(IDS.PUMP1, {
          startNodeId: IDS.N1,
          endNodeId: IDS.N2,
          definitionType: "power",
          power: 50,
          speed: 1.0,
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[PUMPS]");
      expect(inp).toContain("3\t1\t2\tPOWER 50\tSPEED 1");
      expect(inp).not.toContain("3\t1\t2\tPOWER 50\tSPEED 1\tPATTERN");
    });

    it("marks speed pattern as used when usedPatterns is true", () => {
      const IDS = { N1: 1, N2: 2, PUMP1: 3, PAT1: 100, PAT2: 101 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aNode(IDS.N1)
        .aNode(IDS.N2)
        .aPump(IDS.PUMP1, {
          startNodeId: IDS.N1,
          endNodeId: IDS.N2,
          definitionType: "power",
          power: 50,
          speed: 1.0,
          speedPatternId: IDS.PAT1,
        })
        .aPattern(IDS.PAT1, "speed_pat", [1.0, 0.8, 1.2], "pumpSpeed")
        .aPattern(IDS.PAT2, "unused_pat", [0.5, 1.5], "pumpSpeed")
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        usedPatterns: true,
      });

      expect(inp).toContain("speed_pat\t1\t0.8\t1.2");
      expect(inp).not.toContain("unused_pat");
    });
  });

  describe("controls section", () => {
    it("does not include CONTROLS section when controls.simple is empty", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).not.toContain("[CONTROLS]");
    });

    it("includes simple CONTROLS even when assets are not found", () => {
      const hydraulicModel = HydraulicModelBuilder.with()
        .aSimpleControl({
          template: "LINK P1 OPEN IF NODE T1 ABOVE 100",
          assetReferences: [],
        })
        .aSimpleControl({
          template: "LINK P1 CLOSED IF NODE T1 BELOW 50",
          assetReferences: [],
        })
        .aSimpleControl({
          template: "LINK P2 OPEN AT TIME 6",
          assetReferences: [],
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[CONTROLS]");
      expect(inp).toContain("LINK P1 OPEN IF NODE T1 ABOVE 100");
      expect(inp).toContain("LINK P1 CLOSED IF NODE T1 BELOW 50");
      expect(inp).toContain("LINK P2 OPEN AT TIME 6");
    });

    it("preserves inline comments in CONTROLS", () => {
      const hydraulicModel = HydraulicModelBuilder.with()
        .aSimpleControl({
          template: "LINK P1 OPEN IF NODE T1 ABOVE 100 ;open when tank is full",
          assetReferences: [],
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[CONTROLS]");
      expect(inp).toContain(
        "LINK P1 OPEN IF NODE T1 ABOVE 100 ;open when tank is full",
      );
    });

    describe("timed-setting controls", () => {
      it("emits a control line per step", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aPumpTimedSettingControl({
            linkId: IDS.PU1,
            steps: [
              { time: 3600, status: "off", setting: 1 },
              { time: 7200, status: "on", setting: 1 },
            ],
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).toContain("[CONTROLS]");
        expect(inp).toContain(`LINK ${IDS.PU1} CLOSED AT TIME 1`);
        expect(inp).toContain(`LINK ${IDS.PU1} OPEN AT TIME 2`);
      });

      it("maps status and setting to the pump control value", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aPumpTimedSettingControl({
            linkId: IDS.PU1,
            steps: [
              { time: 3600, status: "off", setting: 2 },
              { time: 7200, status: "on", setting: 1 },
              { time: 10800, status: "on", setting: 1.5 },
            ],
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).toContain(`LINK ${IDS.PU1} CLOSED AT TIME 1`);
        expect(inp).toContain(`LINK ${IDS.PU1} OPEN AT TIME 2`);
        expect(inp).toContain(`LINK ${IDS.PU1} 1.5 AT TIME 3`);
      });

      it("formats the step time as hours and minutes", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aPumpTimedSettingControl({
            linkId: IDS.PU1,
            steps: [{ time: 5400, status: "on", setting: 1 }],
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).toContain(`LINK ${IDS.PU1} OPEN AT TIME 1:30`);
      });

      it("appends timed controls after simple controls", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aSimpleControl({
            template: "LINK P9 OPEN IF NODE T1 ABOVE 100",
            assetReferences: [],
          })
          .aPumpTimedSettingControl({
            linkId: IDS.PU1,
            steps: [{ time: 3600, status: "off", setting: 1 }],
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        const simpleIndex = inp.indexOf("LINK P9 OPEN IF NODE T1 ABOVE 100");
        const timedIndex = inp.indexOf(`LINK ${IDS.PU1} CLOSED AT TIME 1`);
        expect(simpleIndex).toBeGreaterThanOrEqual(0);
        expect(timedIndex).toBeGreaterThan(simpleIndex);
      });
    });

    describe("valve timed-setting controls", () => {
      const IDS = { N1: 1, N2: 2, V1: 3 } as const;
      const steps: ValveTimedSettingStep[] = [
        { time: 3600, setting: 25 },
        { time: 5400, status: "closed", setting: 25 },
        { time: 7200, status: "open", setting: 25 },
        { time: 10800, status: "active", setting: 40 },
      ];

      it("emits a control line per step when the valve has no target node", () => {
        const inp = buildScheduledValveInp(IDS, steps, {});

        expect(inp).toContain(`LINK ${IDS.V1} 25 AT TIME 1`);
        expect(inp).toContain(`LINK ${IDS.V1} CLOSED AT TIME 1:30`);
        expect(inp).toContain(`LINK ${IDS.V1} OPEN AT TIME 2`);
        expect(inp).toContain(`LINK ${IDS.V1} 40 AT TIME 3`);
      });

      it("emits no control lines when the PRV regulates a target node", () => {
        const inp = buildScheduledValveInp(IDS, steps, {
          targetNodeId: IDS.N2,
        });

        expect(inp).not.toContain("AT TIME");
      });

      it("passes the settings sorted by time to the script when the PRV regulates a target node", () => {
        const inp = buildScheduledValveInp(
          IDS,
          [
            { time: 7200, status: "closed", setting: 40 },
            { time: 3600, setting: 25 },
          ],
          { targetNodeId: IDS.N2 },
        );

        expect(inp).toContain(
          `simulate_remote_setpoint_prv("${IDS.V1}", "${IDS.N2}", 30, "${IDS.N1}", {{3600,25},{7200,40}})`,
        );
      });

      it("emits the control lines when the target node is inactive", () => {
        const inp = buildScheduledValveInp(
          IDS,
          steps,
          { targetNodeId: IDS.N2 },
          { isTargetActive: false },
        );

        expect(inp).toContain(`LINK ${IDS.V1} 25 AT TIME 1`);
      });

      it("emits no control lines when the valve is inactive", () => {
        const inp = buildScheduledValveInp(IDS, steps, { isActive: false });

        expect(inp).not.toContain("AT TIME");
      });
    });

    describe("level-setting controls", () => {
      it("emits an on and an off control line", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3, T1: 4 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aTank(IDS.T1)
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aLevelSettingControl({
            linkId: IDS.PU1,
            tankId: IDS.T1,
            on: { level: 2, setting: 1.5 },
            off: { level: 9 },
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).toContain("[CONTROLS]");
        expect(inp).toContain(`LINK ${IDS.PU1} 1.5 IF NODE ${IDS.T1} BELOW 2`);
        expect(inp).toContain(
          `LINK ${IDS.PU1} CLOSED IF NODE ${IDS.T1} ABOVE 9`,
        );
      });

      it("maps a unit on-setting to OPEN", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3, T1: 4 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aTank(IDS.T1)
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aLevelSettingControl({
            linkId: IDS.PU1,
            tankId: IDS.T1,
            on: { level: 2, setting: 1 },
            off: { level: 9 },
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).toContain(`LINK ${IDS.PU1} OPEN IF NODE ${IDS.T1} BELOW 2`);
        expect(inp).toContain(
          `LINK ${IDS.PU1} CLOSED IF NODE ${IDS.T1} ABOVE 9`,
        );
      });

      it("appends level controls after simple controls", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3, T1: 4 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aTank(IDS.T1)
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aSimpleControl({
            template: "LINK P9 OPEN IF NODE T9 ABOVE 100",
            assetReferences: [],
          })
          .aLevelSettingControl({
            linkId: IDS.PU1,
            tankId: IDS.T1,
            on: { level: 2, setting: 1 },
            off: { level: 9 },
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        const controlsSection = inp.slice(inp.indexOf("[CONTROLS]"));
        expect(
          controlsSection.indexOf("LINK P9 OPEN IF NODE T9 ABOVE 100"),
        ).toBeLessThan(
          controlsSection.indexOf(
            `LINK ${IDS.PU1} OPEN IF NODE ${IDS.T1} BELOW 2`,
          ),
        );
      });
    });

    describe("controls referencing inactive assets", () => {
      it("excludes a simple control referencing an inactive asset", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aPump(IDS.PU1, {
            startNodeId: IDS.N1,
            endNodeId: IDS.N2,
            isActive: false,
          })
          .aSimpleControl({
            template: "LINK {{0}} OPEN AT TIME 6",
            assetReferences: [{ assetId: IDS.PU1, isActionTarget: true }],
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).not.toContain("[CONTROLS]");
        expect(inp).not.toContain(`LINK ${IDS.PU1} OPEN AT TIME 6`);
      });

      it("excludes the control for callers that pass no options (export)", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aPump(IDS.PU1, {
            startNodeId: IDS.N1,
            endNodeId: IDS.N2,
            isActive: false,
          })
          .aSimpleControl({
            template: "LINK {{0}} OPEN AT TIME 6",
            assetReferences: [{ assetId: IDS.PU1, isActionTarget: true }],
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).not.toContain("[CONTROLS]");
        expect(inp).not.toContain(`LINK ${IDS.PU1} OPEN AT TIME 6`);
      });

      it("keeps a control referencing only active assets", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aSimpleControl({
            template: "LINK {{0}} OPEN AT TIME 6",
            assetReferences: [{ assetId: IDS.PU1, isActionTarget: true }],
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).toContain(`LINK ${IDS.PU1} OPEN AT TIME 6`);
      });

      it("excludes a rule referencing an inactive asset", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aPump(IDS.PU1, {
            startNodeId: IDS.N1,
            endNodeId: IDS.N2,
            isActive: false,
          })
          .aRule({
            ruleId: "1",
            template: `RULE {{id}}
IF SYSTEM TIME > 6
THEN LINK {{0}} STATUS IS OPEN`,
            assetReferences: [{ assetId: IDS.PU1, isActionTarget: true }],
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).not.toContain("[RULES]");
      });

      it("excludes a timed-setting control referencing an inactive link", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aPump(IDS.PU1, {
            startNodeId: IDS.N1,
            endNodeId: IDS.N2,
            isActive: false,
          })
          .aPumpTimedSettingControl({
            linkId: IDS.PU1,
            steps: [{ time: 3600, status: "on", setting: 1 }],
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).not.toContain(`LINK ${IDS.PU1} OPEN AT TIME 1`);
      });

      it("excludes a level-setting control when its tank is inactive", () => {
        const IDS = { N1: 1, N2: 2, PU1: 3, T1: 4 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aNode(IDS.N1)
          .aNode(IDS.N2)
          .aTank(IDS.T1, { isActive: false })
          .aPump(IDS.PU1, { startNodeId: IDS.N1, endNodeId: IDS.N2 })
          .aLevelSettingControl({
            linkId: IDS.PU1,
            tankId: IDS.T1,
            on: { level: 2, setting: 1 },
            off: { level: 9 },
          })
          .build();

        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        expect(inp).not.toContain(
          `LINK ${IDS.PU1} OPEN IF NODE ${IDS.T1} BELOW 2`,
        );
      });
    });
  });

  describe("rules section", () => {
    it("does not include RULES section when controls.ruleBased is empty", () => {
      const hydraulicModel = HydraulicModelBuilder.with().build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).not.toContain("[RULES]");
    });

    it("includes rules in order", () => {
      const hydraulicModel = HydraulicModelBuilder.with()
        .aRule({
          ruleId: "1",
          template: `RULE {{id}}
IF NODE T1 LEVEL > 100
THEN LINK P1 STATUS IS OPEN`,
          assetReferences: [],
        })
        .aRule({
          ruleId: "2",
          template: `RULE {{id}}
IF NODE T1 LEVEL < 50
THEN LINK P1 STATUS IS CLOSED`,
          assetReferences: [],
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain(`[RULES]
RULE 1
IF NODE T1 LEVEL > 100
THEN LINK P1 STATUS IS OPEN
RULE 2
IF NODE T1 LEVEL < 50
THEN LINK P1 STATUS IS CLOSED`);
    });

    it("preserves inline comments in RULES", () => {
      const hydraulicModel = HydraulicModelBuilder.with()
        .aRule({
          ruleId: "1",
          template: `RULE {{id}} ;main tank control
IF NODE T1 LEVEL > 100
THEN LINK P1 STATUS IS OPEN ;activate pump`,
          assetReferences: [],
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[RULES]");
      expect(inp).toContain(";main tank control");
      expect(inp).toContain(";activate pump");
    });

    it("resolves asset placeholders to numeric IDs by default", () => {
      const IDS = { T1: 1, J1: 2, P1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { label: "Tank-A", coordinates: [0, 0] })
        .aJunction(IDS.J1, { coordinates: [1, 0] })
        .aPipe(IDS.P1, {
          startNodeId: IDS.T1,
          endNodeId: IDS.J1,
          label: "Pipe-1",
        })
        .aSimpleControl({
          template: "LINK {{0}} OPEN IF NODE {{1}} ABOVE 100",
          assetReferences: [
            { assetId: IDS.P1, isActionTarget: true },
            { assetId: IDS.T1 },
          ],
        })
        .aRule({
          ruleId: "1",
          template: `RULE {{id}}
IF NODE {{0}} LEVEL > 100
THEN LINK {{1}} STATUS IS OPEN`,
          assetReferences: [
            { assetId: IDS.T1 },
            { assetId: IDS.P1, isActionTarget: true },
          ],
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("LINK 3 OPEN IF NODE 1 ABOVE 100");
      expect(inp).toContain("IF NODE 1 LEVEL > 100");
      expect(inp).toContain("THEN LINK 3 STATUS IS OPEN");
    });

    it("resolves asset placeholders to labels when labelIds is true", () => {
      const IDS = { T1: 1, J1: 2, P1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { label: "Tank-A", coordinates: [0, 0] })
        .aJunction(IDS.J1, { coordinates: [1, 0], label: "J1" })
        .aPipe(IDS.P1, {
          startNodeId: IDS.T1,
          endNodeId: IDS.J1,
          label: "Pipe-1",
        })
        .aSimpleControl({
          template: "LINK {{0}} OPEN IF NODE {{1}} ABOVE 100",
          assetReferences: [
            { assetId: IDS.P1, isActionTarget: true },
            { assetId: IDS.T1 },
          ],
        })
        .aRule({
          ruleId: "1",
          template: `RULE {{id}}
IF NODE {{0}} LEVEL > 100
THEN LINK {{1}} STATUS IS OPEN`,
          assetReferences: [
            { assetId: IDS.T1 },
            { assetId: IDS.P1, isActionTarget: true },
          ],
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        labelIds: true,
      });

      expect(inp).toContain("LINK Pipe-1 OPEN IF NODE Tank-A ABOVE 100");
      expect(inp).toContain("IF NODE Tank-A LEVEL > 100");
      expect(inp).toContain("THEN LINK Pipe-1 STATUS IS OPEN");
    });
  });

  describe("leakage", () => {
    it("writes [LEAKAGE] rows for pipes with leak area or expansion", () => {
      const IDS = { J1: 1, J2: 2, J3: 3, P1: 4, P2: 5, P3: 6 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aJunction(IDS.J2)
        .aJunction(IDS.J3)
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          leakArea: 1.5,
          leakExpansion: 0.01,
        })
        .aPipe(IDS.P2, {
          startNodeId: IDS.J2,
          endNodeId: IDS.J3,
          leakExpansion: 0.02,
        })
        .aPipe(IDS.P3, { startNodeId: IDS.J1, endNodeId: IDS.J3 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const leakageSection = inp.split("[LEAKAGE]")[1].split("[")[0];
      expect(leakageSection).toContain("4\t1.5\t0.01");
      expect(leakageSection).toContain("5\t0\t0.02");
      expect(leakageSection).not.toContain("6\t");
    });

    it("omits [LEAKAGE] when no pipe leaks", () => {
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(1)
        .aJunction(2)
        .aPipe(3, { startNodeId: 1, endNodeId: 2 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).not.toContain("[LEAKAGE]");
    });
  });

  describe("emitters", () => {
    it("writes [EMITTERS] section when junctions have emitter coefficients", () => {
      const IDS = { J1: 1, J2: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { emitterCoefficient: 0.5 })
        .aJunction(IDS.J2, { emitterCoefficient: 1.2 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).toContain("[EMITTERS]");
      expect(inp).toContain("1\t0.5");
      expect(inp).toContain("2\t1.2");
    });

    it("omits [EMITTERS] section when no junctions have emitter coefficients", () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).not.toContain("[EMITTERS]");
    });

    it("omits junctions with zero emitter coefficient from [EMITTERS] section", () => {
      const IDS = { J1: 1, J2: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { emitterCoefficient: 0.5 })
        .aJunction(IDS.J2, { emitterCoefficient: 0 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });
      const emittersSection = inp.split("[EMITTERS]")[1]?.split("[")[0] ?? "";

      expect(inp).toContain("[EMITTERS]");
      expect(emittersSection).toContain("1\t0.5");
      expect(emittersSection).not.toContain("2\t");
    });
  });

  describe("energy section", () => {
    it("includes global pattern in energy and patterns sections with usedPatterns", () => {
      const IDS = { J1: 1, PAT1: 100, PAT2: 101 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aPattern(IDS.PAT1, "Pricing", [0.5, 1.0, 1.5])
        .aPattern(IDS.PAT2, "unused_pat", [1.0, 2.0])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .energyGlobalPatternId(IDS.PAT1)
          .build(),
        usedPatterns: true,
      });

      expect(inp).toContain("Global Pattern\tPricing");
      expect(inp).toContain("Pricing\t0.5\t1\t1.5");
      expect(inp).not.toContain("unused_pat");
    });
  });

  describe("quality section", () => {
    it("includes QUALITY section with initial water age when includeQuality is true", () => {
      const IDS = { J1: 1, J2: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10, initialQuality: 5 })
        .aJunction(IDS.J2, { elevation: 20, initialQuality: 12 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[QUALITY]");
      expect(inp).toContain(`${IDS.J1}\t5`);
      expect(inp).toContain(`${IDS.J2}\t12`);
    });

    it("omits QUALITY section when includeQuality is false", () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10, initialQuality: 5 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).not.toContain("[QUALITY]");
    });

    it("omits QUALITY section when no nodes have non-zero water age", () => {
      const IDS = { J1: 1, J2: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunction(IDS.J2, { elevation: 20 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).not.toContain("[QUALITY]");
    });

    it("includes initial water age for tanks and reservoirs", () => {
      const IDS = { T1: 1, R1: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { initialQuality: 8 })
        .aReservoir(IDS.R1, { head: 100, initialQuality: 3 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[QUALITY]");
      expect(inp).toContain(`${IDS.T1}\t8`);
      expect(inp).toContain(`${IDS.R1}\t3`);
    });

    it("skips nodes with zero initial water age", () => {
      const IDS = { J1: 1, J2: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10, initialQuality: 0 })
        .aJunction(IDS.J2, { elevation: 20, initialQuality: 7 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[QUALITY]");
      expect(inp).not.toContain(`${IDS.J1}\t0`);
      expect(inp).toContain(`${IDS.J2}\t7`);
    });

    it("writes initialQuality to QUALITY section for CHEMICAL type", () => {
      const IDS = { J1: 1, J2: 2 };
      const chemicalSettings = {
        ...defaultSimulationSettings,
        qualitySimulationType: "chemical" as const,
        qualityChemicalName: "Chlorine",
        qualityMassUnit: "mg/L" as const,
      };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
          initialQuality: 1.2,
        })
        .aJunction(IDS.J2, {
          elevation: 20,
          initialQuality: 0.8,
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: chemicalSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[QUALITY]");
      expect(inp).toContain(`${IDS.J1}\t1.2`);
      expect(inp).toContain(`${IDS.J2}\t0.8`);
    });

    it("writes initialQuality when quality type is AGE", () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
          initialQuality: 5,
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain(`${IDS.J1}\t5`);
    });

    it("writes chemical concentration for tanks and reservoirs", () => {
      const IDS = { T1: 1, R1: 2 };
      const chemicalSettings = {
        ...defaultSimulationSettings,
        qualitySimulationType: "chemical" as const,
        qualityChemicalName: "Chlorine",
        qualityMassUnit: "mg/L" as const,
      };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { initialQuality: 0.5 })
        .aReservoir(IDS.R1, {
          head: 100,
          initialQuality: 1.0,
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: chemicalSettings,
        includeQuality: true,
      });

      expect(inp).toContain(`${IDS.T1}\t0.5`);
      expect(inp).toContain(`${IDS.R1}\t1`);
    });
  });

  describe("mixing section", () => {
    it("includes MIXING section for tanks with non-default mixing model", () => {
      const IDS = { T1: 1, T2: 2, R1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { mixingModel: "fifo" })
        .aTank(IDS.T2, { mixingModel: "lifo" })
        .aReservoir(IDS.R1)
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[MIXING]");
      expect(inp).toContain(`${IDS.T1}\tFIFO`);
      expect(inp).toContain(`${IDS.T2}\tLIFO`);
    });

    it("includes fraction for 2COMP mixing model", () => {
      const IDS = { T1: 1, R1: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { mixingModel: "2comp", mixingFraction: 0.3 })
        .aReservoir(IDS.R1)
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[MIXING]");
      expect(inp).toContain(`${IDS.T1}\t2COMP\t0.3`);
    });

    it("omits tanks with default MIXED model", () => {
      const IDS = { T1: 1, T2: 2, R1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { mixingModel: "mixed" })
        .aTank(IDS.T2, { mixingModel: "fifo" })
        .aReservoir(IDS.R1)
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[MIXING]");
      expect(inp).not.toContain(`${IDS.T1}\tMIXED`);
      expect(inp).toContain(`${IDS.T2}\tFIFO`);
    });

    it("omits MIXING section when all tanks use default model", () => {
      const IDS = { T1: 1, R1: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { mixingModel: "mixed" })
        .aReservoir(IDS.R1)
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).not.toContain("[MIXING]");
    });

    it("omits MIXING section when includeQuality is false", () => {
      const IDS = { T1: 1, R1: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { mixingModel: "fifo" })
        .aReservoir(IDS.R1)
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).not.toContain("[MIXING]");
    });
  });

  describe("sources section", () => {
    it("includes SOURCES section for nodes with chemical source", () => {
      const IDS = { J1: 1, J2: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
          chemicalSourceType: "concen",
          chemicalSourceStrength: 1.2,
        })
        .aJunction(IDS.J2, {
          elevation: 20,
          chemicalSourceType: "mass",
          chemicalSourceStrength: 12,
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[SOURCES]");
      expect(inp).toContain(`${IDS.J1}\tCONCEN\t1.2`);
      expect(inp).toContain(`${IDS.J2}\tMASS\t12`);
    });

    it("omits SOURCES section when no nodes have sources", () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).not.toContain("[SOURCES]");
    });

    it("omits SOURCES section when includeQuality is false", () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
          chemicalSourceType: "concen",
          chemicalSourceStrength: 1.2,
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).not.toContain("[SOURCES]");
    });

    it("includes source pattern in PATTERNS section when usedPatterns is true", () => {
      const IDS = { J1: 1, PAT1: 100, PAT2: 200 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
          chemicalSourceType: "concen",
          chemicalSourceStrength: 1.2,
          chemicalSourcePatternId: IDS.PAT1,
        })
        .aPattern(IDS.PAT1, "sourcePattern", [0.5, 1.0, 1.5])
        .aPattern(IDS.PAT2, "unused", [1, 1, 1])
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
        usedPatterns: true,
      });

      expect(inp).toContain(`${IDS.J1}\tCONCEN\t1.2\tsourcePattern`);
      expect(inp).toContain(`sourcePattern\t0.5\t1\t1.5`);
      expect(inp).not.toContain(`unused\t`);
    });
  });

  describe("per-pipe and per-tank reactions export", () => {
    it("includes per-pipe BULK and WALL in REACTIONS section", () => {
      const IDS = { J1: 1, J2: 2, P1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunction(IDS.J2, { elevation: 20 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          bulkReactionCoeff: -0.5,
          wallReactionCoeff: -1.0,
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[REACTIONS]");
      expect(inp).toContain(`Bulk\t${IDS.P1}\t-0.5`);
      expect(inp).toContain(`Wall\t${IDS.P1}\t-1`);
    });

    it("includes per-tank TANK reaction in REACTIONS section", () => {
      const IDS = { T1: 1, R1: 2 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, { bulkReactionCoeff: -0.3 })
        .aReservoir(IDS.R1)
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).toContain("[REACTIONS]");
      expect(inp).toContain(`Tank\t${IDS.T1}\t-0.3`);
    });

    it("omits per-pipe reactions when coefficients are undefined", () => {
      const IDS = { J1: 1, J2: 2, P1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunction(IDS.J2, { elevation: 20 })
        .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
        includeQuality: true,
      });

      expect(inp).not.toContain(`Bulk\t${IDS.P1}`);
      expect(inp).not.toContain(`Wall\t${IDS.P1}`);
    });

    it("omits per-pipe reactions when includeQuality is false", () => {
      const IDS = { J1: 1, J2: 2, P1: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunction(IDS.J2, { elevation: 20 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          bulkReactionCoeff: -0.5,
        })
        .build();

      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      expect(inp).not.toContain(`Bulk\t${IDS.P1}`);
    });
  });
});

describe("build inp with null attributes", () => {
  const inpFor = (hydraulicModel: ReturnType<HydraulicModelBuilder["build"]>) =>
    buildInp(hydraulicModel, {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

  it("emits a missing-value marker for required attributes, never a preset", () => {
    const hydraulicModel = HydraulicModelBuilder.with()
      .aReservoir(1, { head: null })
      .build();

    const inp = inpFor(hydraulicModel);

    // A missing-value marker is emitted, never a made-up default head.
    expect(inp).toContain("[RESERVOIRS]");
    expect(inp).toContain("MISSING");
    expect(inp).not.toContain("null");
  });

  it("emits a missing-value marker for a null valve diameter and setting", () => {
    const hydraulicModel = HydraulicModelBuilder.with()
      .aValve(1, { diameter: null, setting: null })
      .build();

    const inp = inpFor(hydraulicModel);

    expect(inp).toContain("MISSING");
  });
});

describe("build inp to file", () => {
  it("streams the same content as the in-memory build", async () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { elevation: 10 })
      .aJunction(IDS.J2, { elevation: 20 })
      .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
      .build();
    const buildOptions = {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      geolocation: true,
      madeBy: true,
    };
    const chunks: string[] = [];
    const file = {
      write: (chunk: string) => {
        chunks.push(chunk);
        return Promise.resolve();
      },
    } as unknown as FileSystemWritableFileStream;

    await buildInpToFile(file, hydraulicModel, buildOptions);

    expect(chunks.join("")).toEqual(buildInp(hydraulicModel, buildOptions));
    expect(chunks.length).toBe(1);
  });

  it("flushes large models to the file in bounded chunks", async () => {
    const IDS = { PAT1: 100 } as const;
    const bufferSize = 64 * 1024;
    const multipliers = Array.from({ length: 100_000 }, () => 1);
    const hydraulicModel = HydraulicModelBuilder.with()
      .aDemandPattern(IDS.PAT1, "big", multipliers)
      .build();
    const buildOptions = {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    };
    const chunks: string[] = [];
    const file = {
      write: (chunk: string) => {
        chunks.push(chunk);
        return Promise.resolve();
      },
    } as unknown as FileSystemWritableFileStream;

    await buildInpToFile(file, hydraulicModel, buildOptions);

    expect(chunks.join("")).toEqual(buildInp(hydraulicModel, buildOptions));
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThan(bufferSize + 1024);
    }
  });
});

describe("build simulation inp as bytes", () => {
  it("encodes exactly the text of the string build", () => {
    const IDS = { R1: 1, T1: 2, PU1: 3, J0: 10 };
    const JUNCTIONS = 20000;
    const builder = HydraulicModelBuilder.with()
      .aDemandPattern(4, "DAILY", [0.8, 1.2, 1.0])
      .aReservoir(IDS.R1, { head: 100 })
      .aTank(IDS.T1, { elevation: 50 })
      .aJunction(IDS.J0, { elevation: 10 })
      .aPump(IDS.PU1, { startNodeId: IDS.R1, endNodeId: IDS.J0 })
      .aRule({
        ruleId: "Réservoir-été",
        template: `RULE {{id}}
IF SYSTEM TIME > 6
THEN LINK {{0}} STATUS IS OPEN`,
        assetReferences: [{ assetId: IDS.PU1, isActionTarget: true }],
      });
    for (let i = 1; i <= JUNCTIONS; i++) {
      const junctionId = IDS.J0 + i * 2;
      const previousId = i === 1 ? IDS.J0 : junctionId - 2;
      builder
        .aJunction(junctionId, { elevation: 10 + i / 7 })
        .aJunctionDemand(junctionId, [{ baseDemand: i / 3, patternId: 4 }])
        .aPipe(junctionId + 1, {
          startNodeId: previousId,
          endNodeId: junctionId,
          length: 12.345 + i,
          diameter: 150,
          roughness: 130,
        });
    }
    builder.aPipe(IDS.J0 - 1, {
      startNodeId: IDS.J0 + JUNCTIONS * 2,
      endNodeId: IDS.T1,
    });
    const hydraulicModel = builder.build();
    const options = {
      simulationSettings: SimulationSettingsBuilder.with()
        .timing({ duration: 86400 })
        .qualitySimulationType("chemical")
        .build(),
      units: presets.LPS.units,
      headlossFormula: "H-W" as const,
    };

    const bytes = buildSimulationInpBytes(hydraulicModel, options);

    expect(bytes.length).toBeGreaterThan(1024 * 1024);
    expect(new TextDecoder().decode(bytes)).toEqual(
      buildSimulationInp(hydraulicModel, options),
    );
  });
});

describe("build inp with demand adjustments", () => {
  const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4, CP2: 5, RESIDENTIAL: 100 };

  const DOUBLE_RESIDENTIAL: DemandAdjustment = {
    id: "double-residential",
    version: "double-residential-v1",
    label: "Double residential",
    defaultFactor: 0.5,
    byPattern: { [IDS.RESIDENTIAL]: { factor: 2 } },
  };

  const active = (adjustment: DemandAdjustment): DemandAdjustments => ({
    adjustments: [adjustment],
    activeId: adjustment.id,
  });

  const aModel = () =>
    HydraulicModelBuilder.with()
      .aDemandPattern(IDS.RESIDENTIAL, "residential", [0.8, 1.2])
      .aJunction(IDS.J1, { elevation: 10 })
      .aJunctionDemand(IDS.J1, [
        { baseDemand: 10, patternId: IDS.RESIDENTIAL },
        { baseDemand: 4 },
      ])
      .aJunction(IDS.J2, { elevation: 20 })
      .aPipe(IDS.P1, {
        startNodeId: IDS.J1,
        endNodeId: IDS.J2,
        coordinates: [
          [0, 0],
          [10, 0],
        ],
      })
      .aCustomerPoint(IDS.CP1, {
        connection: { pipeId: IDS.P1, junctionId: IDS.J2 },
      })
      .aCustomerPointDemand(IDS.CP1, [
        { baseDemand: 10, patternId: IDS.RESIDENTIAL },
      ])
      .aCustomerPoint(IDS.CP2, {
        connection: { pipeId: IDS.P1, junctionId: IDS.J2 },
      })
      .aCustomerPointDemand(IDS.CP2, [
        { baseDemand: 15, patternId: IDS.RESIDENTIAL },
      ])
      .build();

  const linesOf = (inp: string) => inp.split("\n");

  it("writes the stored demands and a multiplier of 1 without adjustments", () => {
    const inp = buildInp(aModel(), {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
    });

    expect(linesOf(inp)).toContain("1\t10\tresidential");
    expect(linesOf(inp)).toContain("1\t4");
    expect(inp).toContain("Demand Multiplier\t1");
  });

  it("writes the resolved demands and a multiplier of 1", () => {
    const inp = buildInp(aModel(), {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      demandAdjustments: active(DOUBLE_RESIDENTIAL),
    });

    expect(linesOf(inp)).toContain("1\t20\tresidential");
    expect(linesOf(inp)).toContain("1\t2");
    expect(inp).toContain("Demand Multiplier\t1");
  });

  it("writes the stored demands and a multiplier of 1 under Base", () => {
    const inp = buildInp(aModel(), {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      demandAdjustments: {
        adjustments: [DOUBLE_RESIDENTIAL],
        activeId: BASE_DEMAND_ADJUSTMENT_ID,
      },
    });

    expect(linesOf(inp)).toContain("1\t10\tresidential");
    expect(linesOf(inp)).toContain("1\t4");
    expect(inp).toContain("Demand Multiplier\t1");
  });

  it("resolves customer demands before grouping them by pattern", () => {
    const inp = buildInp(aModel(), {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      customerDemands: true,
      demandAdjustments: active(DOUBLE_RESIDENTIAL),
    });

    expect(linesOf(inp)).toContain("2\t50\tresidential");
  });

  it("leaves out demands and patterns an adjustment sets to zero", () => {
    const inp = buildInp(aModel(), {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      customerDemands: true,
      usedPatterns: true,
      demandAdjustments: active({
        ...DOUBLE_RESIDENTIAL,
        byPattern: { [IDS.RESIDENTIAL]: { factor: 0 } },
      }),
    });

    expect(inp).not.toContain("\tresidential");
    expect(inp).not.toContain("residential\t0.8\t1.2");
    expect(linesOf(inp)).toContain("1\t2");
  });

  it("passes the adjustments through to the simulation input", () => {
    const inp = buildSimulationInp(aModel(), {
      units: presets.LPS.units,
      simulationSettings: defaultSimulationSettings,
      headlossFormula: "H-W",
      demandAdjustments: active(DOUBLE_RESIDENTIAL),
    });

    expect(linesOf(inp)).toContain("1\t20\tresidential");
    expect(linesOf(inp)).toContain("2\t50\tresidential");
    expect(inp).toContain("Demand Multiplier\t1");
  });
});

const buildScheduledValveInp = (
  ids: { N1: number; N2: number; V1: number },
  steps: ValveTimedSettingStep[],
  valve: { targetNodeId?: number; isActive?: boolean },
  { isTargetActive = true }: { isTargetActive?: boolean } = {},
) => {
  const hydraulicModel = HydraulicModelBuilder.with()
    .aJunction(ids.N1)
    .aJunction(ids.N2, { isActive: isTargetActive })
    .aValve(ids.V1, {
      startNodeId: ids.N1,
      endNodeId: ids.N2,
      kind: "prv",
      setting: 30,
      ...valve,
    })
    .aValveTimedSettingControl({ linkId: ids.V1, steps })
    .build();

  return buildInp(hydraulicModel, {
    units: presets.LPS.units,
    simulationSettings: defaultSimulationSettings,
  });
};
