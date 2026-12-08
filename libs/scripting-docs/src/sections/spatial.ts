import { memberOf, propertyOf } from "../members";
import type { SectionDef } from "../types";

const network = memberOf("Network");
const geo = memberOf("NetworkGeo");

export const SECTION: SectionDef = {
  id: "spatial",
  title: "Spatial queries and geometry",
  types: [
    {
      name: "Area",
      definition: `type Area =
  | GeoJSON.Polygon
  | GeoJSON.MultiPolygon
  | GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
  | BBox
  | Position[];`,
      summary:
        "Where to look: a polygon, a multipolygon, a feature of one, a box or a ring of positions. A node is inside when its point is; a link only when the whole line is, so one crossing a hole is left out.",
    },
    {
      name: "NearestPoint",
      definition:
        "interface NearestPoint { point: Position; distance: number; chainage: number; fraction: number }",
      summary:
        "The closest point on a line, how far it is, how far along the line, and the fraction of the line.",
    },
  ],
  members: [
    network({
      name: "findWithin",
      signature:
        'findWithin(area: Area, options?: { types?: (AssetType | "customerPoint")[] }): (Asset | CustomerPoint)[]',
      summary: "The assets inside an area.",
      params: [
        {
          name: "options.types",
          description:
            'The asset types to return, and `"customerPoint"`. The default is every asset type, without customer points.',
        },
      ],
    }),
    network({
      name: "findNear",
      signature:
        'findNear(position: Position, options: { radius: number; types?: (AssetType | "customerPoint")[] }): (Asset | CustomerPoint)[]',
      summary: "The assets within `radius` of a position, nearest first.",
      params: [
        {
          name: "options.radius",
          description: "The distance, in the project length unit.",
        },
        {
          name: "options.types",
          description: "As for `findWithin`.",
        },
      ],
      throws: [
        "`network.findNear expects { radius } as a number of at least 0, in the project length unit`",
      ],
    }),
    network({
      name: "elevationAt",
      signature: "elevationAt(position: Position): Promise<number | null>",
      summary:
        "The ground elevation at a position, in `units.elevation`, from the project's elevation sources, as the app looks it up for a node it draws.",
      description:
        "It follows the app's elevation settings: `null` when automatic elevations are off, when no source covers the position, or when the lookup fails, as offline without a source of your own. The app warns when a lookup fails. Each call can fetch terrain over the network: await it before using the value. For more than a few positions, use `elevationsAt`.",
      throws: ["`TypeError` when `position` is not a `[lng, lat]` position."],
      examples: [
        {
          code: `const node = network.getNode("J1");
const ground = await network.elevationAt(node.coordinates);
console.log(node.elevation, ground);`,
        },
      ],
      candidate: "topology",
    }),
    network({
      name: "elevationsAt",
      signature:
        "elevationsAt(positions: Position[]): Promise<(number | null)[]>",
      summary:
        "The ground elevations at many positions in one lookup, in the order of `positions`, as `elevationAt` reads each one.",
      description:
        "One call reads each terrain tile once for all the positions on it, so it is much faster than awaiting `elevationAt` in a loop. Each value is `null` where `elevationAt` would be. An empty list returns an empty list.",
      throws: [
        "`TypeError` when `positions` is not an array of `[lng, lat]` positions; the message names the first entry that is not one.",
      ],
      examples: [
        {
          code: `const junctions = network.junctions;
const ground = await network.elevationsAt(junctions.map((j) => j.coordinates));
console.table(junctions.map((j, i) => ({ junction: j.label, stored: j.elevation, ground: ground[i] })));`,
        },
      ],
      candidate: "topology",
    }),
    network({
      name: "fillElevations",
      signature: "fillElevations(): Promise<NodeAsset[]>",
      summary:
        "Sets the ground elevation on every node whose elevation is blank, in one lookup, and returns the nodes it filled.",
      description:
        "It covers junctions, reservoirs and tanks, including those that were blank before the script ran, and leaves every other elevation as it is. A node stays blank, and out of the list it returns, where `elevationAt` would be `null`. Call it once, after adding everything and before `network.simulate()` or `network.validate()`, and await it: the elevations are blank until then. The changes reach the network with the other changes.",
      examples: [
        {
          title:
            "Pipes from positions, with their junctions at the ground elevation",
          code: `network.addPipe([-4.2, 40.1], [-4.21, 40.1], { diameter: 150 });
network.addPipe([-4.21, 40.1], [-4.22, 40.1], { diameter: 150 });
const filled = await network.fillElevations();
const blank = network.nodes.filter((n) => n.elevation === null);
console.log(filled.length, "filled,", blank.length, "still blank");`,
        },
      ],
      candidate: "topology",
    }),
    propertyOf("Network")(
      "geo",
      "NetworkGeo",
      "Geodesic helpers in the project length unit.",
    ),
    geo({
      name: "distance",
      signature: "distance(a: Position, b: Position): number",
      summary: "The geodesic distance between two positions.",
    }),
    geo({
      name: "length",
      signature: "length(line: Position[]): number",
      summary: "The length of a line of positions.",
    }),
    geo({
      name: "pointAlong",
      signature: "pointAlong(line: Position[], distance: number): Position",
      summary: "The position that far along a line.",
    }),
    geo({
      name: "nearestPoint",
      signature:
        "nearestPoint(line: Position[], position: Position): NearestPoint",
      summary: "The closest point on a line to a position.",
    }),
    geo({
      name: "destination",
      signature:
        "destination(from: Position, bearing: number, distance: number): Position",
      summary: "The position `distance` away on a bearing in degrees.",
    }),
  ],
  notes:
    "`map.bounds` is the user's viewport at run start, so `network.findWithin(map.bounds)` scopes a script to what the user is looking at.",
};
