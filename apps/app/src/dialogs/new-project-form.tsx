import { Form, Formik } from "formik";
import mapboxgl from "mapbox-gl";
import {
  Presets,
  presets,
  supportedPressureUnits,
  getDefaultPressureUnit,
  withPressureUnit,
  withHeadlossDefaults,
  flowUnitTranslationKeys,
  pressureUnitTranslationKeys,
} from "@epanet-js/project-settings";
import type { Unit } from "@epanet-js/quantity";
import {
  defaultProjectName,
  ProjectSettings,
} from "@epanet-js/project-settings";
import { type Projection, WGS84 } from "@epanet-js/projections";
import { HeadlossFormula, headlossFormulas } from "src/hydraulic-model";
import { headlossFormulasFullNames } from "@epanet-js/hydraulic-model";
import { useTranslate } from "src/hooks/use-translate";
import { useStartBlankProject } from "src/hooks/persistence/use-start-new-project";
import { Selector } from "@epanet-js/ui-kit";
import { useAtomValue, useSetAtom } from "jotai";
import { dialogAtom } from "src/state/dialog";
import { captureError } from "src/infra/error-tracking";
import {
  gridHiddenAtom,
  gridPreviewAtom,
  isUnprojectedAtom,
} from "src/state/map-projection";
import { useUserTracking, type NewModelSource } from "src/infra/user-tracking";
import { MapContext } from "src/map/map-context";
import { MapEngine } from "@epanet-js/map";
import {
  RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
} from "react";
import { useDialogState } from "../components/dialog";
import NetworkUnprojectedIllustration from "./network-projection/network-unprojected";
import NetworkProjectedIllustration from "./network-projection/network-projected";
import clsx from "clsx";
import {
  LocationSearch,
  type LocationData,
} from "../components/form/location-search";

type ProjectionOption = { id: string; name: string };
const XY_GRID_OPTION: ProjectionOption = { id: "xy-grid", name: "XY Grid" };

type SubmitProps = {
  unitsSpec: keyof Presets;
  headlossFormula: HeadlossFormula;
  pressureUnit?: Unit;
  location?: LocationData;
  projection: ProjectionOption;
};

export const NewProjectForm = ({
  source,
  formRef,
  onSubmittingChange,
  confirmBeforeCreate,
}: {
  source: NewModelSource;
  formRef: RefObject<HTMLFormElement>;
  onSubmittingChange?: (isSubmitting: boolean) => void;
  confirmBeforeCreate?: (create: () => void) => void;
}) => {
  const startBlankProject = useStartBlankProject();
  const setDialog = useSetAtom(dialogAtom);
  const userTracking = useUserTracking();
  const map = useContext(MapContext);

  const setGridPreview = useSetAtom(gridPreviewAtom);
  const setGridHidden = useSetAtom(gridHiddenAtom);
  const isCurrentProjectUnprojected = useAtomValue(isUnprojectedAtom);
  const { closeDialog } = useDialogState();
  const originalMapStateRef = useRef<mapboxgl.LngLatBounds | null>(null);
  const isCreatingRef = useRef(false);

  useLayoutEffect(
    function previewOnMapAndRestoreUnlessCreated() {
      if (!map) return;
      originalMapStateRef.current = map.getBounds();
      if (isCurrentProjectUnprojected) {
        setGridHidden(true);
        map.map.jumpTo({ center: DEFAULT_MAP_CENTER, zoom: DEFAULT_MAP_ZOOM });
      }

      return () => {
        if (isCreatingRef.current) return;
        setGridPreview(false);
        setGridHidden(false);
        if (originalMapStateRef.current) {
          map.setBounds(originalMapStateRef.current, { animate: false });
        }
      };
    },
    [map, isCurrentProjectUnprojected, setGridPreview, setGridHidden],
  );

  const create = useCallback(
    async ({
      unitsSpec,
      headlossFormula,
      pressureUnit,
      location,
      projection,
    }: SubmitProps) => {
      isCreatingRef.current = true;
      const spec = pressureUnit
        ? withPressureUnit(presets[unitsSpec], pressureUnit)
        : presets[unitsSpec];
      const defaults = withHeadlossDefaults(spec.defaults, headlossFormula);
      const projectSettings: ProjectSettings = {
        name: defaultProjectName,
        units: spec.units,
        defaults,
        headlossFormula,
        formatting: { decimals: spec.decimals, defaultDecimals: 3 },
        projection: buildNewProjection(projection),
      };
      setGridPreview(false);
      setGridHidden(false);
      onSubmittingChange?.(true);
      setDialog({ type: "loading" });
      try {
        const started = await startBlankProject({
          projectSettings,
          autoElevations: projection.id !== "xy-grid",
        });
        if (!started) {
          closeDialog();
          return;
        }
      } catch (error) {
        captureError(error instanceof Error ? error : new Error(String(error)));
        setDialog({ type: "changeNotApplied" });
        return;
      } finally {
        onSubmittingChange?.(false);
      }
      if (map) {
        centerMapForNewProject(map, projection, location);
      }
      userTracking.capture({
        name: "newModel.completed",
        source,
        units: unitsSpec,
        headlossFormula,
        location: location?.name || "",
        projection: projection.id,
      });
      closeDialog();
    },
    [
      closeDialog,
      startBlankProject,
      map,
      setDialog,
      setGridPreview,
      setGridHidden,
      onSubmittingChange,
      userTracking,
      source,
    ],
  );

  const handleSubmit = useCallback(
    (values: SubmitProps) => {
      if (confirmBeforeCreate) {
        confirmBeforeCreate(() => void create(values));
        return;
      }
      return create(values);
    },
    [confirmBeforeCreate, create],
  );

  return (
    <Formik
      onSubmit={handleSubmit}
      initialValues={
        {
          unitsSpec: "LPS",
          headlossFormula: "H-W",
          location: undefined,
          projection: WGS84,
        } as SubmitProps
      }
    >
      {({ values, setFieldValue }) => (
        <Form ref={formRef}>
          <div className="mb-4">
            <ProjectionSelector
              selected={values.projection}
              onChange={(projection) => {
                void setFieldValue("projection", projection);
                if (projection.id === "xy-grid") {
                  setGridHidden(false);
                  setGridPreview(true);
                  if (map) {
                    map.map.jumpTo({
                      center: XY_GRID_CENTER,
                      zoom: XY_GRID_ZOOM,
                    });
                  }
                } else {
                  setGridPreview(false);
                  if (isCurrentProjectUnprojected) {
                    setGridHidden(true);
                  }
                  if (map) {
                    if (values.location?.bbox) {
                      map.map.fitBounds(values.location.bbox, {
                        padding: 50,
                        animate: false,
                      });
                    } else if (originalMapStateRef.current) {
                      map.setBounds(originalMapStateRef.current, {
                        animate: false,
                      });
                    }
                  }
                }
              }}
            />
          </div>
          <div className="grid grid-cols-[fit-content(50%)_minmax(0,1fr)] gap-x-4 gap-y-2 items-center">
            <LocationSearchSelector
              selected={values.location}
              onChange={(location) => setFieldValue("location", location)}
              disabled={values.projection.id === "xy-grid"}
            />
            <hr className="col-span-2 my-2" />
            <FlowUnitsSelector
              selected={values.unitsSpec}
              onChange={(specId) => {
                void setFieldValue("unitsSpec", specId);
                void setFieldValue(
                  "pressureUnit",
                  getDefaultPressureUnit(specId),
                );
              }}
            />
            <PressureUnitSelector
              selected={
                values.pressureUnit ?? getDefaultPressureUnit(values.unitsSpec)
              }
              onChange={(pu) => setFieldValue("pressureUnit", pu)}
            />
            <HeadlossFormulaSelector
              selected={values.headlossFormula}
              onChange={(headlossFormula) =>
                setFieldValue("headlossFormula", headlossFormula)
              }
            />
          </div>
        </Form>
      )}
    </Formik>
  );
};

const LocationSearchSelector = ({
  selected,
  onChange,
  disabled = false,
}: {
  selected?: LocationData;
  onChange: (location: LocationData) => void;
  disabled?: boolean;
}) => {
  const translate = useTranslate();
  const map = useContext(MapContext);

  const handleChange = useCallback(
    (location: LocationData) => {
      onChange(location);
      if (map && location.bbox && location.coordinates) {
        map.map.fitBounds(location.bbox, {
          padding: 50,
          animate: false,
        });
      }
    },
    [map, onChange],
  );

  return (
    <FieldRow label={translate("location")}>
      <LocationSearch
        selected={selected}
        onChange={handleChange}
        placeholder={translate("searchLocation")}
        triggerClassName="h-8"
        disabled={disabled}
      />
    </FieldRow>
  );
};

const FlowUnitsSelector = ({
  selected,
  onChange,
}: {
  selected: keyof Presets;
  onChange: (specId: keyof Presets) => void;
}) => {
  const translate = useTranslate();
  const options = Object.entries(presets).map(([presetId]) => ({
    label: translate(flowUnitTranslationKeys[presetId as keyof Presets]),
    value: presetId as keyof Presets,
  }));

  return (
    <FieldRow label={translate("simulationSettings.flowUnits")}>
      <Selector
        options={options}
        selected={selected}
        onChange={onChange}
        ariaLabel={translate("simulationSettings.flowUnits")}
        styleOptions={compactSelector}
        triggerClassName="h-8"
      />
    </FieldRow>
  );
};

const HeadlossFormulaSelector = ({
  selected,
  onChange,
}: {
  selected: HeadlossFormula;
  onChange: (headlossFormula: HeadlossFormula) => void;
}) => {
  const translate = useTranslate();
  const options = Object.values(headlossFormulas).map((headlossFormula, i) => ({
    label: `${headlossFormulasFullNames[i]} (${headlossFormula})`,
    value: headlossFormula,
  }));

  return (
    <FieldRow label={translate("headlossFormula")}>
      <Selector
        options={options}
        selected={selected}
        onChange={onChange}
        ariaLabel={translate("headlossFormula")}
        styleOptions={compactSelector}
        triggerClassName="h-8"
      />
    </FieldRow>
  );
};

const PressureUnitSelector = ({
  selected,
  onChange,
}: {
  selected: Unit;
  onChange: (pressureUnit: Unit) => void;
}) => {
  const translate = useTranslate();
  const options = supportedPressureUnits.map((pu) => ({
    label: translate(
      pressureUnitTranslationKeys[pu as string] ?? (pu as string),
    ),
    value: pu as string,
  }));

  return (
    <FieldRow label={translate("simulationSettings.pressureUnits")}>
      <Selector
        options={options}
        selected={selected as string}
        onChange={(value) => onChange(value as Unit)}
        ariaLabel={translate("simulationSettings.pressureUnits")}
        styleOptions={compactSelector}
        triggerClassName="h-8"
      />
    </FieldRow>
  );
};

const FieldRow = ({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) => (
  <>
    <label className="text-size-base text-subtle break-words min-w-0">
      {label}
    </label>
    <div className="min-w-0">{children}</div>
  </>
);

const compactSelector = { paddingY: 1 };

const projectionCardBase =
  "flex flex-col text-left cursor-pointer rounded-card border bg-base hover:border-accent hover:bg-base-hover transition-colors overflow-hidden";
const projectionCardUnselected = "";
const projectionCardSelected = "border-accent ring-1 ring-accent";

const ProjectionSelector = ({
  selected,
  onChange,
}: {
  selected: ProjectionOption;
  onChange: (projection: ProjectionOption) => void;
}) => {
  const translate = useTranslate();

  return (
    <div>
      <div
        role="group"
        aria-label={translate("projection")}
        className="grid grid-cols-2 gap-3 p-px"
      >
        <button
          type="button"
          onClick={() => onChange(WGS84)}
          className={clsx(
            projectionCardBase,
            selected.id === "wgs84"
              ? projectionCardSelected
              : projectionCardUnselected,
          )}
        >
          <div className="w-full border-b h-28 overflow-hidden">
            <NetworkProjectedIllustration preserveAspectRatio="xMidYMid slice" />
          </div>
          <div className="grow p-2">
            <p className="text-size-small text-default">
              {translate("inpProjectionChoice.projectedTitle")}{" "}
              <span className="text-subtle">({translate("recommended")})</span>
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onChange(XY_GRID_OPTION)}
          className={clsx(
            projectionCardBase,
            selected.id === "xy-grid"
              ? projectionCardSelected
              : projectionCardUnselected,
          )}
        >
          <div className="w-full border-b h-28 overflow-hidden">
            <NetworkUnprojectedIllustration preserveAspectRatio="xMidYMid slice" />
          </div>
          <div className="grow p-2">
            <p className="text-size-small text-default">
              {translate("inpProjectionChoice.nonProjectedTitle")}
            </p>
          </div>
        </button>
      </div>
    </div>
  );
};

const XY_GRID_CENTER: [number, number] = [0, 0];
const XY_GRID_ZOOM = 15;
const DEFAULT_MAP_CENTER: [number, number] = [-4.3800042, 55.914314];
const DEFAULT_MAP_ZOOM = 15.5;

const buildNewProjection = (option: ProjectionOption): Projection =>
  option.id === "xy-grid"
    ? {
        type: "xy-grid",
        id: "xy-grid",
        name: "XY Grid",
        centroid: XY_GRID_CENTER,
      }
    : WGS84;

const centerMapForNewProject = (
  map: MapEngine,
  projection: ProjectionOption,
  location?: LocationData,
) => {
  if (projection.id === "xy-grid") {
    map.map.jumpTo({ center: XY_GRID_CENTER, zoom: XY_GRID_ZOOM });
  } else if (location?.bbox) {
    map.map.fitBounds(location.bbox, { padding: 50, animate: false });
  } else if (!location) {
    map.map.jumpTo({ center: DEFAULT_MAP_CENTER, zoom: DEFAULT_MAP_ZOOM });
  }
};
