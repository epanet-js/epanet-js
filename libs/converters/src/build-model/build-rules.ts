import type {
  NetworkData,
  RuleActionData,
  RuleData,
  RulePremiseData,
} from "../network-data";
import { IssueCollector } from "../issues";
import {
  HydraulicModel,
  AssetId,
  type AssetReference,
  type RuleBasedControl,
} from "@epanet-js/hydraulic-model";
import { type LinkContext } from "./context";
import {
  openAction,
  settingConverter,
  asClockTime,
} from "./build-raw-controls";

export const addRules = (
  hydraulicModel: HydraulicModel,
  { rules }: NetworkData,
  context: LinkContext,
  issues: IssueCollector,
): void => {
  const takenIds = new Set<string>();

  for (const ruleData of rules) {
    const rule = ruleOf(ruleData, takenIds, hydraulicModel, context);
    if (rule !== undefined) {
      hydraulicModel.rawControls.rules.push(rule);
      continue;
    }

    const [action] = ruleData.actions;
    issues.add({
      code: "controlScriptUnsupported",
      severity: "warning",
      ref: action?.link.ref,
      label: action && context.linkLabelByRef.get(action.link.ref),
    });
  }
};

const ruleIdMaxLength = 31;

const alwaysTrue = "SYSTEM TIME >= 0";

const ruleOperators = {
  "<": "<",
  "<=": "<=",
  "=": "=",
  ">=": ">=",
  ">": ">",
  "!=": "<>",
};

const ruleOf = (
  { name, premises, actions, priority }: RuleData,
  takenIds: Set<string>,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): RuleBasedControl | undefined => {
  const assetReferences: AssetReference[] = [];
  const placeholderFor = (assetId: AssetId, isActionTarget: boolean) => {
    assetReferences.push({ assetId, isActionTarget });
    return `{{${assetReferences.length - 1}}}`;
  };

  const conditions: string[] = [];
  for (const premise of premises) {
    const condition = ruleCondition(premise, placeholderFor, context);
    if (condition === undefined) return undefined;
    conditions.push(condition);
  }
  if (conditions.length === 0) conditions.push(alwaysTrue);

  const settings: string[] = [];
  for (const action of actions) {
    const setting = ruleAction(action, placeholderFor, hydraulicModel, context);
    if (setting === undefined) return undefined;
    settings.push(setting);
  }
  if (settings.length === 0) return undefined;

  return {
    ruleId: freeRuleId(name, takenIds),
    template: [
      "RULE {{id}}",
      ...conditions.map(
        (text, index) => `${index === 0 ? "IF" : "AND"} ${text}`,
      ),
      ...settings.map(
        (text, index) => `${index === 0 ? "THEN" : "AND"} ${text}`,
      ),
      ...(priority === undefined ? [] : [`PRIORITY ${priority}`]),
    ].join("\n"),
    assetReferences,
  };
};

const freeRuleId = (name: string, takenIds: Set<string>): string => {
  const base =
    name.replace(/[\s;"]+/g, "_").slice(0, ruleIdMaxLength) || "RULE";
  let id = base;
  for (let count = 2; takenIds.has(id.toUpperCase()); count++) {
    const suffix = `_${count}`;
    id = `${base.slice(0, ruleIdMaxLength - suffix.length)}${suffix}`;
  }
  takenIds.add(id.toUpperCase());
  return id;
};

const ruleCondition = (
  premise: RulePremiseData,
  placeholderFor: (assetId: AssetId, isActionTarget: boolean) => string,
  context: LinkContext,
): string | undefined => {
  switch (premise.subject) {
    case "node": {
      const node = context.nodeIdByRef.get(premise.node.ref);
      if (node === undefined) return undefined;

      const convert = {
        pressure: context.toPressure,
        head: context.toElevation,
        level: context.toLevel,
        demand: context.toDemand,
      }[premise.quantity];
      return `NODE ${placeholderFor(node.id, false)} ${premise.quantity.toUpperCase()} ${ruleOperators[premise.operator]} ${convert(premise.value)}`;
    }
    case "linkFlow": {
      const linkId = context.linkIdByRef.get(premise.link.ref);
      if (linkId === undefined) return undefined;

      return `LINK ${placeholderFor(linkId, false)} FLOW ${ruleOperators[premise.operator]} ${context.toFlow(premise.value)}`;
    }
    case "linkStatus": {
      const linkId = context.linkIdByRef.get(premise.link.ref);
      if (linkId === undefined) return undefined;

      return `LINK ${placeholderFor(linkId, false)} STATUS IS ${premise.status.toUpperCase()}`;
    }
    case "clockTime":
      return `SYSTEM CLOCKTIME ${ruleOperators[premise.operator]} ${asClockTime(premise.value)}`;
    case "elapsedTime":
      return `SYSTEM TIME ${ruleOperators[premise.operator]} ${asClockTime(premise.value)}`;
  }
};

const ruleAction = (
  action: RuleActionData,
  placeholderFor: (assetId: AssetId, isActionTarget: boolean) => string,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): string | undefined => {
  const linkId = context.linkIdByRef.get(action.link.ref);
  if (linkId === undefined) return undefined;

  const link = `LINK ${placeholderFor(linkId, true)}`;
  if ("status" in action) {
    if (action.status === "closed") return `${link} STATUS IS CLOSED`;

    const reopened = openAction(linkId, hydraulicModel);
    return reopened === "OPEN"
      ? `${link} STATUS IS OPEN`
      : `${link} SETTING IS ${reopened}`;
  }

  const convert = settingConverter(linkId, hydraulicModel, context);
  return convert === undefined
    ? undefined
    : `${link} SETTING IS ${convert(action.setting)}`;
};
