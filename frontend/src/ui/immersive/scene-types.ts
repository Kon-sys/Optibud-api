export type PlotDatum = {
  id: string;
  label: string;
  color: string;
  value: number;
  column?: number;
  row?: number;
};

export type PlotKind = "orbit" | "skyline" | "landscape" | "signature";

export type SceneProps = {
  kind: PlotKind;
  data: PlotDatum[];
  selected: string | null;
  reset: number;
  zoom: number;
  controls: boolean;
  pinch?: boolean;
  onSelect: (id: string) => void;
  onUnavailable: () => void;
};
