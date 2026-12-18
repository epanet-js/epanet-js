import { useCallback, useMemo } from "react";
import {
  AssetId,
  buildValveTimedSetting,
  isTimeInSequenceAt,
  numericChecks,
  ValveStatus,
  valveStatuses,
  ValveTimedSettingControl,
  ValveTimedSettingStep,
} from "@epanet-js/hydraulic-model";
import { Unit } from "@epanet-js/quantity";
import {
  DataGrid,
  type GridColumn,
  timeColumn,
  filterableSelectColumn,
  floatColumn,
} from "src/components/data-grid";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { DeleteIcon, AddIcon } from "src/icons";
import { NestedSection } from "src/components/form/fields";

export type ValveTimeBasedConfig = {
  initialStatus: ValveStatus;
  initialSetting: number;
  settingUnit: Unit;
};

type ControlStep = {
  time: number;
  status: ValveStatus | null;
  setting: number;
};

const ONE_HOUR_IN_SECONDS = 3600;

const forcesSetting = (status: ValveStatus | null) =>
  status === "open" || status === "closed";

export const ValveTimeBasedControls = ({
  valveId,
  control,
  timeBased: { initialStatus, initialSetting, settingUnit },
  onControlChange,
  readOnly = false,
}: {
  valveId: AssetId;
  control: ValveTimedSettingControl;
  timeBased: ValveTimeBasedConfig;
  onControlChange: (control: ValveTimedSettingControl) => void;
  readOnly?: boolean;
}) => {
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const { steps } = control;

  const data = useMemo<ControlStep[]>(
    () => [
      { time: 0, status: initialStatus, setting: initialSetting },
      ...steps.map((step) => ({ ...step, status: step.status ?? null })),
    ],
    [initialStatus, initialSetting, steps],
  );

  const persist = useCallback(
    (rows: ControlStep[]) => {
      const nextSteps = rows.slice(1).map(
        ({ time, status, setting }): ValveTimedSettingStep => ({
          time,
          ...(status !== null && { status }),
          setting,
        }),
      );
      onControlChange(buildValveTimedSetting(valveId, nextSteps, control.id));
    },
    [onControlChange, valveId, control.id],
  );

  const statusOptions = useMemo(
    () =>
      valveStatuses.map((status) => ({
        value: status,
        label: translate(`valve.${status}`),
      })),
    [translate],
  );

  const isTimeInSequence = useCallback(
    (value: number, rowIndex: number) =>
      rowIndex === 0 ||
      isTimeInSequenceAt(
        steps.map((step) => step.time),
        rowIndex - 1,
        value,
      ),
    [steps],
  );

  const settingHeader = useMemo(() => {
    const unit = translateUnit(settingUnit);
    return unit ? `${translate("setting")} (${unit})` : translate("setting");
  }, [translate, translateUnit, settingUnit]);

  const columns: GridColumn<ControlStep>[] = useMemo(
    () => [
      timeColumn("time", {
        header: translate("controls.time"),
        size: 72,
        emptyValue: 0,
        isReadOnly: (rowIndex) => rowIndex === 0,
        validate: isTimeInSequence,
        commitInvalidValues: true,
      }),
      filterableSelectColumn<ValveStatus, ControlStep>("status", {
        header: translate("status"),
        size: 80,
        options: statusOptions,
        placeholder: translate("status"),
        emptyOptionLabel: translate("none"),
        emptyValue: null,
        isReadOnly: (rowIndex) => rowIndex === 0,
      }),
      floatColumn("setting", {
        header: settingHeader,
        size: 80,
        validate: numericChecks.nonNegative,
        commitInvalidValues: true,
        required: false,
        emptyValue: initialSetting,
        isReadOnly: (rowIndex) =>
          rowIndex === 0 || forcesSetting(data[rowIndex]?.status ?? null),
      }),
    ],
    [
      translate,
      statusOptions,
      isTimeInSequence,
      settingHeader,
      initialSetting,
      data,
    ],
  );

  const stepAfter = useCallback(
    (source: ControlStep): ControlStep => ({
      time: source.time + ONE_HOUR_IN_SECONDS,
      status: null,
      setting: source.setting,
    }),
    [],
  );

  const createRow = useCallback(
    (): ControlStep => stepAfter(data[data.length - 1]),
    [data, stepAfter],
  );

  const handleDeleteRow = useCallback(
    (rowIndex: number) => {
      persist(data.filter((_, i) => i !== rowIndex));
    },
    [data, persist],
  );

  const handleInsertRowAbove = useCallback(
    (rowIndex: number) => {
      persist([
        ...data.slice(0, rowIndex),
        { ...data[rowIndex] },
        ...data.slice(rowIndex),
      ]);
    },
    [data, persist],
  );

  const handleInsertRowBelow = useCallback(
    (rowIndex: number) => {
      persist([
        ...data.slice(0, rowIndex + 1),
        stepAfter(data[rowIndex]),
        ...data.slice(rowIndex + 1),
      ]);
    },
    [data, persist, stepAfter],
  );

  const rowActions = useMemo(
    () => [
      {
        label: translate("delete"),
        icon: <DeleteIcon size="sm" />,
        onSelect: handleDeleteRow,
        hidden: (rowIndex: number) => rowIndex === 0,
        variant: "destructive" as const,
      },
      {
        label: translate("insertRowAbove"),
        icon: <AddIcon size="sm" />,
        onSelect: handleInsertRowAbove,
        hidden: (rowIndex: number) => rowIndex === 0,
      },
      {
        label: translate("insertRowBelow"),
        icon: <AddIcon size="sm" />,
        onSelect: handleInsertRowBelow,
      },
    ],
    [translate, handleDeleteRow, handleInsertRowAbove, handleInsertRowBelow],
  );

  return (
    <NestedSection className="pb-2" indentation={0}>
      <DataGrid<ControlStep>
        data={data}
        columns={columns}
        onChange={persist}
        createRow={createRow}
        rowActions={rowActions}
        addRowLabel={translate("controls.addTimeStep")}
        variant="inline"
        gutterColumn="numbered"
        readOnly={readOnly}
      />
    </NestedSection>
  );
};
