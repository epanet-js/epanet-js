import { useTranslate } from "src/hooks/use-translate";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import { BaseDialog, useDialogState } from "../components/dialog";
import { Button } from "src/components/elements";
import { CheckIcon, CopyIcon } from "src/icons";
import { writeToClipboard } from "src/lib/utils";
import { processReportWithSlots, ReportRow } from "@epanet-js/simulation";
import { useMemo, useCallback, useEffect, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import clsx from "clsx";
import { dialogAtom } from "src/state/dialog";
import {
  stagingModelDerivedAtom,
  simulationDerivedAtom,
} from "src/state/derived-branch-state";
import { selectionAtom } from "src/state/selection";

import { useSelection } from "src/selection";
import { AssetId } from "src/hydraulic-model";
import { useZoomTo } from "src/hooks/use-zoom-to";
import { useUserTracking } from "src/infra/user-tracking";
import { captureError, setErrorContext } from "src/infra/error-tracking";

const COPIED_FEEDBACK_MS = 2000;

type ReportDialogSize = "md" | "lg" | "xl" | "xxl";

const MIN_LINE_CHARS_BY_SIZE: [ReportDialogSize, number][] = [
  ["xxl", 116],
  ["xl", 85],
  ["lg", 70],
];
const LONG_LINES_SHARE = 0.3;

const dialogSizeFor = (lines: string[]): ReportDialogSize => {
  if (lines.length === 0) return "md";
  for (const [size, minChars] of MIN_LINE_CHARS_BY_SIZE) {
    const longLines = lines.filter((line) => line.length > minChars).length;
    if (longLines / lines.length >= LONG_LINES_SHARE) return size;
  }
  return "md";
};
const SLOT_PATTERN = /(\{\{\d+\}\})/;

const displayText = (reportRow: ReportRow): string => {
  const trimmedText = reportRow.text.slice(2);
  return trimmedText.startsWith(" Error") ? trimmedText.slice(2) : trimmedText;
};

export const SimulationReportDialog = () => {
  const { closeDialog } = useDialogState();
  const translate = useTranslate();
  const isSimReportOn = useFeatureFlag("FLAG_SIM_REPORT");
  const simulation = useAtomValue(simulationDerivedAtom);
  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);
  const selection = useAtomValue(selectionAtom);
  const { selectAsset } = useSelection(selection);
  const setDialog = useSetAtom(dialogAtom);
  const zoomTo = useZoomTo();
  const userTracking = useUserTracking();

  const handleAssetClick = useCallback(
    (assetId: AssetId) => {
      const asset = hydraulicModel.assets.get(assetId);
      if (asset) {
        selectAsset(assetId);
        zoomTo([asset]);
        setDialog(null);
      }
      userTracking.capture({
        name: "simulationReport.assetClicked",
        assetType: asset ? asset.type : null,
      });
    },
    [selectAsset, setDialog, hydraulicModel.assets, zoomTo, userTracking],
  );

  const renderRowWithSlots = useCallback(
    (reportRow: ReportRow, index: number) => {
      const finalText = displayText(reportRow);

      if (reportRow.assetSlots.length === 0) {
        return <pre key={index}>{finalText}</pre>;
      }

      const parts = [];
      const textParts = finalText.split(SLOT_PATTERN);
      let slotIndex = 0;

      for (const part of textParts) {
        const slotMatch = part.match(/^\{\{(\d+)\}\}$/);
        if (slotMatch) {
          const slotNumber = parseInt(slotMatch[1], 10);
          const assetId = reportRow.assetSlots[slotNumber];
          const asset = hydraulicModel.assets.get(assetId);

          if (asset) {
            parts.push(
              <span
                key={`${index}-slot-${slotIndex}`}
                className="text-accent-hover underline cursor-pointer hover:text-purple-700 hover:bg-purple-50 px-1 rounded-micro"
                onClick={() => handleAssetClick(assetId)}
              >
                {asset.label}
              </span>,
            );
          } else {
            parts.push(part);
          }
          slotIndex++;
        } else {
          parts.push(part);
        }
      }

      return <pre key={index}>{parts}</pre>;
    },
    [hydraulicModel.assets, handleAssetClick],
  );

  const processedReport = useMemo(() => {
    if (!("report" in simulation) || !simulation.report) return [];

    const { processedReport, errorCollector } = processReportWithSlots(
      simulation.report,
      hydraulicModel.assets,
    );

    if (errorCollector.hasErrors()) {
      const errors = errorCollector.getErrors();
      const issues = errors.map((e) => JSON.stringify(e));
      setErrorContext("Report Processing Issues", { issues });

      const errorMessage = `Report processing encountered ${errors.length} lines with issues: ${JSON.stringify(issues)}`;
      captureError(new Error(errorMessage));
    }

    return processedReport;
  }, [simulation, hydraulicModel.assets]);

  const reportLines = useMemo(
    () =>
      processedReport.map((reportRow) =>
        displayText(reportRow).replace(
          /\{\{(\d+)\}\}/g,
          (placeholder, slotNumber: string) => {
            const assetId = reportRow.assetSlots[parseInt(slotNumber, 10)];
            return hydraulicModel.assets.get(assetId)?.label ?? placeholder;
          },
        ),
      ),
    [processedReport, hydraulicModel.assets],
  );

  const wideReportSize = useMemo(
    () => dialogSizeFor(reportLines),
    [reportLines],
  );

  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = () => {
    writeToClipboard(reportLines.join("\n"))
      .then(() => setCopied(true))
      .catch(captureError);
  };

  return (
    <BaseDialog
      title={translate("simulationReport")}
      size={isSimReportOn ? wideReportSize : "md"}
      isOpen={true}
      onClose={closeDialog}
      footer={
        <div className="flex flex-col sm:items-center sm:flex-row-reverse gap-3 px-4 py-3 border-t">
          <Button autoFocus={true} type="button" onClick={closeDialog}>
            {translate("understood")}
          </Button>
          {isSimReportOn && (
            <Button type="button" onClick={handleCopy}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {translate(copied ? "copied" : "copy")}
            </Button>
          )}
        </div>
      }
    >
      <div
        className={clsx(
          "flex-1 p-4 text-size-base bg-panel text-default font-mono leading-loose",
          isSimReportOn && "min-w-fit",
        )}
      >
        {processedReport.map(renderRowWithSlots)}
      </div>
    </BaseDialog>
  );
};
