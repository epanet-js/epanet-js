export type SourceFileSlice = {
  arrayBuffer(): Promise<ArrayBuffer>;
};

export type SourceFile = {
  name: string;
  size?: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  text?(): Promise<string>;
  slice?(start: number, end: number): SourceFileSlice;
};

export type ParserInput = {
  files: SourceFile[];
  modelRef?: string;
};
