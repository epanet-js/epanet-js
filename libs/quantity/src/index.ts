import Qty from "js-quantities";

export type LengthUnit = "m" | "mm" | "in" | "ft" | "km";

export type FlowUnit =
  | "l/s"
  | "l/min"
  | "l/h"
  | "l/d"
  | "gal/min"
  | "gal/d"
  | "m^3/h"
  | "m^3/d"
  | "Mgal/d"
  | "IMgal/d"
  | "Ml/d"
  | "acft/d"
  | "ft^3/s"
  | "ft^3/d";

export type PressureUnit = "mwc" | "psi" | "kPa" | "bar" | "fwc";

export type VolumeUnit = "m^3" | "ft^3";

export type Unit =
  | LengthUnit
  | FlowUnit
  | PressureUnit
  | VolumeUnit
  | "m/km"
  | "ft/kft"
  | "m/s"
  | "ft/s"
  | "kW"
  | "hp"
  | "%"
  | "m^2"
  | "ft^2"
  | "mm^2/100m"
  | "mm^2/100ft"
  | "mm^2/m"
  | "mm^2/ft"
  | "kW/m^3"
  | "kW/Mgal"
  | "h"
  | "mg/L"
  | "ug/L"
  | "px"
  | null;

export type Quantity = {
  value: number;
  unit: Unit;
};

export type QuantitySpec = {
  defaultValue: number;
  unit: Unit;
  decimals?: number;
};

export type QuantityMap<T> = {
  [key in keyof T]: Quantity;
};

export type QuantityOrNumberMap<T> = {
  [key in keyof T]: Quantity | number;
};

export type QuantitiesSpec<T> = {
  [key in keyof T]: QuantitySpec;
};

export const convertTo = (quantity: Quantity, targetUnit: Unit): number => {
  if (quantity.unit === null || targetUnit === null) return quantity.value;
  if (quantity.unit === targetUnit) return quantity.value;

  let conversionQuantity: Qty;
  if (quantity.unit === "mwc") {
    conversionQuantity = new Qty(quantity.value * 100, "cmh2o");
  } else if (quantity.unit === "fwc") {
    conversionQuantity = new Qty(quantity.value * 30.48, "cmh2o");
  } else {
    conversionQuantity = new Qty(quantity.value, quantity.unit);
  }

  if (targetUnit === "mwc") {
    return conversionQuantity.to("cmh2o").scalar / 100;
  } else if (targetUnit === "fwc") {
    return conversionQuantity.to("cmh2o").scalar / 30.48;
  } else {
    return conversionQuantity.to(targetUnit).scalar;
  }
};
