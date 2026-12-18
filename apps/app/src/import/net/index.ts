import { exportInp } from "./export-inp";
import { readNet } from "./read-net";

export { netFileErrorName } from "./value-reader";

export const convertNetToInp = (bytes: Uint8Array): string =>
  exportInp(readNet(bytes));
