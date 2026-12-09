import type { CustomerPointData, NetworkData } from "../network-data";
import { getAttributes } from "@epanet-js/hydraulic-model";
import { buildModel } from "./build-model";
import {
  aCatalogue,
  aPipe,
  aValve,
  aTank,
  aJunction,
  anAttribute,
  aNetwork,
  getByLabel,
} from "./__helpers__/network-data";

describe("build customer points from network data", () => {
  it("builds an unallocated customer point with its label, location and demand", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customerPoints: [
          {
            ref: "0",
            label: "CUSTOMER",
            coordinates: [10, 20],
            demands: [{ baseDemand: 86400 }],
          },
        ],
        units: { flow: "l/s", customerDemand: "l/d" },
      }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.label).toEqual("CUSTOMER");
    expect(customerPoint.coordinates).toEqual([10, 20]);
    expect(customerPoint.connection).toBeNull();
    expect(hydraulicModel.demands.customerPoints.get(customerPoint.id)).toEqual(
      [{ baseDemand: 1 }],
    );
  });

  it("reads a customer's demand in the flow unit when the source states no unit of its own", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customerPoints: [
          {
            ref: "0",
            label: "CUSTOMER",
            coordinates: [0, 0],
            demands: [{ baseDemand: 2 }],
          },
        ],
        units: { flow: "l/s" },
      }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(hydraulicModel.demands.customerPoints.get(customerPoint.id)).toEqual(
      [{ baseDemand: 2 }],
    );
  });

  it("generates a label and states no demand when the source gave neither", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customerPoints: [{ ref: "0", coordinates: [0, 0] }],
      }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.label).toEqual("CP1");
    expect(hydraulicModel.demands.customerPoints.get(customerPoint.id)).toEqual(
      [],
    );
  });

  it("connects a customer point to the pipe, the junction and the point on the pipe the source states", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetworkWithCustomerPoint({
        pipeRef: "10",
        nodeRef: "2",
        snapPoint: [0.5, 0],
      }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    const pipe = getByLabel(hydraulicModel.assets, "P1");
    const junction = getByLabel(hydraulicModel.assets, "J2");
    expect(customerPoint.connection).toEqual({
      pipeId: pipe?.id,
      junctionId: junction?.id,
      snapPoint: [0.5, 0],
    });
    expect(
      hydraulicModel.customerPointsLookup.getCustomerPoints(junction!.id),
    ).toContain(customerPoint);
    expect(issues).toEqual([]);
  });

  it("connects a customer point at the junction when the source states no point on the pipe", () => {
    const { hydraulicModel } = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "10", nodeRef: "1" }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.connection?.snapPoint).toEqual([0, 0]);
  });

  it("leaves a customer point unconnected and reports it when its node is not a junction", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "11", nodeRef: "3" }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.connection).toBeNull();
    expect(issues).toEqual([
      {
        code: "customerPointConnectionUnresolved",
        severity: "warning",
        ref: "0",
        label: "CUSTOMER",
      },
    ]);
  });

  it("leaves a customer point unconnected and reports it when its link is not a pipe", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "12", nodeRef: "1" }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.connection).toBeNull();
    expect(issues.map(({ code }) => code)).toEqual([
      "customerPointConnectionUnresolved",
    ]);
  });

  it("leaves a customer point unconnected and reports it when its pipe or its node is not in the network", () => {
    const missingPipe = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "99", nodeRef: "1" }),
      { projections: aCatalogue() },
    );
    const missingNode = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "10", nodeRef: "99" }),
      { projections: aCatalogue() },
    );

    for (const { hydraulicModel, issues } of [missingPipe, missingNode]) {
      const [customerPoint] = [...hydraulicModel.customerPoints.values()];
      expect(customerPoint.connection).toBeNull();
      expect(issues.map(({ code }) => code)).toEqual([
        "customerPointConnectionUnresolved",
      ]);
    }
  });

  it("defines a customer point's custom attributes on the customer point kind", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "METER" })],
        customerPoints: [
          {
            ref: "0",
            label: "CUSTOMER",
            coordinates: [0, 0],
            customAttributes: { "7": "M-001" },
          },
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(
      getAttributes(hydraulicModel.customAttributes, "customerPoint"),
    ).toEqual([{ id: "custom-1", label: "METER", type: "text" }]);
    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.getProperty("custom-1")).toEqual("M-001");
  });
});

const aNetworkWithCustomerPoint = (
  connection: CustomerPointData["connection"],
): NetworkData =>
  aNetwork({
    junctions: [
      aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
      aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
    ],
    tanks: [aTank({ ref: "3", label: "T1", coordinates: [2, 0] })],
    pipes: [
      aPipe({ ref: "10", label: "P1", startNodeRef: "1", endNodeRef: "2" }),
      aPipe({ ref: "11", label: "P2", startNodeRef: "2", endNodeRef: "3" }),
    ],
    valves: [aValve({ ref: "12", label: "V1", kind: "tcv" })],
    customerPoints: [
      { ref: "0", label: "CUSTOMER", coordinates: [0.5, 1], connection },
    ],
  });
