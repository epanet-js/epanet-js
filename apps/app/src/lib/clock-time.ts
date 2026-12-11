const pad = (value: number) => String(value).padStart(2, "0");

export const formatClockTime = (totalSeconds: number): string => {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const clock = `${pad(hours)}:${pad(minutes)}`;
  return seconds !== 0 ? `${clock}:${pad(seconds)}` : clock;
};
