import type {
  CustomerPointConnectionData,
  CustomerPointData,
} from "../network-data";
import { IssueCollector } from "../issues";
import {
  HydraulicModel,
  AssetId,
  PatternId,
  LabelManager,
  CustomerPointFactory,
  type CustomerPointConnection,
} from "@epanet-js/hydraulic-model";
import type { Position } from "geojson";
import {
  type CustomAttributeIds,
  resolveCustomAttributes,
} from "./custom-attributes";
import { type BuiltNode, resolveLabel } from "./context";
import { demandsOf } from "./build-nodes";

const customerPointConnectionOf = (
  { pipeRef, nodeRef, snapPoint }: CustomerPointConnectionData,
  hydraulicModel: HydraulicModel,
  { linkIdByRef, nodeIdByRef, toWgs84 }: CustomerPointContext,
): CustomerPointConnection | undefined => {
  const pipeId = linkIdByRef.get(pipeRef);
  const node = nodeIdByRef.get(nodeRef);
  if (pipeId === undefined || node === undefined) return undefined;

  const isPipe = hydraulicModel.assets.get(pipeId)?.type === "pipe";
  const isJunction = hydraulicModel.assets.get(node.id)?.type === "junction";
  if (!isPipe || !isJunction) return undefined;

  return {
    pipeId,
    junctionId: node.id,
    snapPoint: snapPoint === undefined ? node.coordinates : toWgs84(snapPoint),
  };
};

type CustomerPointContext = {
  nodeIdByRef: Map<string, BuiltNode>;
  linkIdByRef: Map<string, AssetId>;
  customerPointFactory: CustomerPointFactory;
  labelManager: LabelManager;
  labelMaxLength?: number;
  customAttributeIds: CustomAttributeIds;
  toWgs84: (coordinates: Position) => Position;
  toCustomerDemand: (value: number) => number;
  patternIdByRef: Map<string, PatternId>;
};

export const addCustomerPoints = (
  hydraulicModel: HydraulicModel,
  customerPoints: CustomerPointData[],
  issues: IssueCollector,
  context: CustomerPointContext,
) => {
  const customAttributeIds = context.customAttributeIds.get("customerPoint");

  for (const customerPointData of customerPoints) {
    const customerPoint = context.customerPointFactory.create(
      context.toWgs84(customerPointData.coordinates),
      resolveLabel(
        context.labelManager,
        customerPointData,
        "customerPoint",
        context.labelMaxLength,
      ),
    );

    const values = resolveCustomAttributes(
      customerPointData.customAttributes,
      customAttributeIds,
    );
    for (const [id, value] of Object.entries(values ?? {})) {
      customerPoint.setProperty(id, value);
    }

    if (customerPointData.connection !== undefined) {
      const connection = customerPointConnectionOf(
        customerPointData.connection,
        hydraulicModel,
        context,
      );
      if (connection === undefined) {
        issues.add({
          code: "customerPointConnectionUnresolved",
          severity: "warning",
          ref: customerPointData.ref,
          label: customerPoint.label,
        });
      } else {
        customerPoint.connect(connection);
        hydraulicModel.customerPointsLookup.addConnection(customerPoint);
      }
    }

    hydraulicModel.customerPoints.set(customerPoint.id, customerPoint);
    hydraulicModel.demands.customerPoints.set(
      customerPoint.id,
      demandsOf(
        customerPointData.demands,
        context.toCustomerDemand,
        context.patternIdByRef,
      ),
    );
  }
};
