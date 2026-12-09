import { getWorker, timed } from "@epanet-js/ejsdb";

export const setDemandAdjustments = async (data: string): Promise<void> => {
  await timed("setDemandAdjustments", async () => {
    await getWorker().setDemandAdjustments(data);
  });
};
