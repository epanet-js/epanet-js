import { getWorker, timed } from "@epanet-js/ejsdb";

export const setActiveDemandAdjustmentId = async (
  id: string | null,
): Promise<void> => {
  await timed("setActiveDemandAdjustmentId", async () => {
    await getWorker().setActiveDemandAdjustmentId(id);
  });
};
