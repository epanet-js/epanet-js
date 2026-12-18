import { readFileSync } from "fs";
import path from "path";

export const epanet20Example = "epanet-2.0-example.net";
export const epanet22Example = "epanet-2.2-example.net";

export const readFixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(path.join(__dirname, "../__fixtures__", name)));
