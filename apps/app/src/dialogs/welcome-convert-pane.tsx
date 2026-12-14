import clsx from "clsx";
import { useAtom } from "jotai";
import {
  useUserTracking,
  type ConvertModelNotificationRequested,
} from "src/infra/user-tracking";
import { convertModelNotificationsAtom } from "src/state/user-settings";
import { useConvertModel } from "src/commands/convert-model";
import { useAvailableConverters } from "src/hooks/use-available-converters";
import { useTranslate } from "src/hooks/use-translate";
import type { ConverterVendor } from "src/lib/converters";
import { CheckIcon, ChevronRightIcon, SubscribeIcon } from "src/icons";
import { Button } from "src/components/elements";

type SourceFormat = {
  id: ConvertModelNotificationRequested["vendor"];
  name: string;
  extension: string;
  vendor?: ConverterVendor;
};

const sourceFormats: SourceFormat[] = [
  {
    id: "synergi",
    name: "Synergi",
    extension: ".mdb",
    vendor: "synergi",
  },
  {
    id: "infowater",
    name: "InfoWater Pro",
    extension: ".aprx",
  },
  {
    id: "infoworks",
    name: "InfoWorks WS Pro",
    extension: ".wspt",
    vendor: "infoworks",
  },
  { id: "watergems", name: "WaterGEMS", extension: ".wtg" },
];

const source = "welcome";

export const ConvertPane = () => {
  const translate = useTranslate();
  const userTracking = useUserTracking();
  const [notified, setNotified] = useAtom(convertModelNotificationsAtom);
  const available = useAvailableConverters();
  const convertModel = useConvertModel();

  const requestNotification = (vendor: SourceFormat["id"]) => {
    userTracking.capture({
      name: "convertModel.notificationRequested",
      vendor,
    });
    setNotified((prev) => [...prev, vendor]);
  };

  return (
    <ul className="flex-1 min-h-0 overflow-y-auto scroll-shadows flex flex-col gap-2">
      {sourceFormats.map((format) => {
        const { vendor } = format;
        const isAvailable =
          vendor !== undefined &&
          available.some((entry) => entry.vendor === vendor);

        return (
          <li key={format.id}>
            {isAvailable ? (
              <button
                type="button"
                className={clsx(formatRowClasses, "hover:bg-base-hover")}
                onClick={() => convertModel({ vendor, source })}
              >
                <SourceFormatLabel format={format} />
                <ChevronRightIcon className="text-subtle shrink-0" />
              </button>
            ) : (
              <div className={formatRowClasses}>
                <SourceFormatLabel format={format} />
                {notified.includes(format.id) ? (
                  <span className="h-8 px-3 flex items-center gap-2 shrink-0 text-size-base text-subtle">
                    <CheckIcon />
                    {translate("convertModel.welcome.willNotify")}
                  </span>
                ) : (
                  <Button
                    variant="default"
                    className="shrink-0"
                    onClick={() => requestNotification(format.id)}
                  >
                    <SubscribeIcon />
                    {translate("convertModel.welcome.notifyMe")}
                  </Button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

const formatRowClasses =
  "w-full min-h-14 px-4 py-2 flex items-center justify-between gap-4 border rounded-base text-left";

const SourceFormatLabel = ({ format }: { format: SourceFormat }) => (
  <span className="flex items-baseline gap-3 min-w-0 text-size-base">
    <span className="font-semibold text-default">{format.name}</span>
    <span className="font-mono text-subtle">{format.extension}</span>
  </span>
);
