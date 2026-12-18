import { NetFileError, ValueReader } from "./value-reader";

describe("ValueReader", () => {
  it("reads integers of every size", () => {
    expect(readerOf(2, 0xff).readInteger()).toEqual(-1);
    expect(readerOf(3, 0x25, 0x4e).readInteger()).toEqual(20005);
    expect(readerOf(4, 0x40, 0x42, 0x0f, 0x00).readInteger()).toEqual(1000000);
  });

  it("reads extended precision floats", () => {
    const zero = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const one = [0, 0, 0, 0, 0, 0, 0, 0x80, 0xff, 0x3f];
    const negative = [0, 0, 0, 0, 0, 0, 0, 0xa0, 0x00, 0xc0];
    const pi = [0x35, 0xc2, 0x68, 0x21, 0xa2, 0xda, 0x0f, 0xc9, 0x00, 0x40];
    const missingCoordinate = [0, 0, 0, 0, 0, 0xf9, 0x02, 0x95, 0x20, 0xc0];

    expect(readerOf(5, ...zero).readFloat()).toEqual(0);
    expect(readerOf(5, ...one).readFloat()).toEqual(1);
    expect(readerOf(5, ...negative).readFloat()).toEqual(-2.5);
    expect(readerOf(5, ...pi).readFloat()).toEqual(Math.PI);
    expect(readerOf(5, ...missingCoordinate).readFloat()).toEqual(-1e10);
  });

  it("reads floats stored as integers", () => {
    expect(readerOf(2, 70).readFloat()).toEqual(70);
  });

  it("reads booleans", () => {
    expect(readerOf(9).readBoolean()).toEqual(true);
    expect(readerOf(8).readBoolean()).toEqual(false);
  });

  it("reads strings in every encoding", () => {
    const ansi = [6, 3, 0x4a, 0x31, 0xe9];
    const longAnsi = [12, 2, 0, 0, 0, 0x80, 0x35];
    const utf8 = [20, 3, 0, 0, 0, 0xe2, 0x82, 0xac];
    const utf16 = [18, 2, 0, 0, 0, 0x4a, 0x00, 0xac, 0x20];
    const emptyUtf16 = [18, 0, 0, 0, 0];

    expect(readerOf(...ansi).readString()).toEqual("J1é");
    expect(readerOf(...longAnsi).readString()).toEqual("€5");
    expect(readerOf(...utf8).readString()).toEqual("€");
    expect(readerOf(...utf16).readString()).toEqual("J€");
    expect(readerOf(...emptyUtf16).readString()).toEqual("");
  });

  it("reads consecutive values", () => {
    const reader = readerOf(1, 6, 1, 0x41, 6, 1, 0x42, 0, 2, 7);

    expect(reader.readList()).toEqual(["A", "B"]);
    expect(reader.readInteger()).toEqual(7);
  });

  it("rejects a value of another type", () => {
    expect(() => readerOf(9).readString()).toThrow(NetFileError);
    expect(() => readerOf(6, 1, 0x41).readInteger()).toThrow(NetFileError);
    expect(() => readerOf(2, 1).readBoolean()).toThrow(NetFileError);
    expect(() => readerOf(2, 1).readList()).toThrow(NetFileError);
  });

  it("rejects truncated data", () => {
    expect(() => readerOf().readInteger()).toThrow(NetFileError);
    expect(() => readerOf(6, 5, 0x41).readString()).toThrow(NetFileError);
    expect(() => readerOf(1, 6, 1, 0x41).readList()).toThrow(NetFileError);
  });

  const readerOf = (...bytes: number[]) =>
    new ValueReader(new Uint8Array(bytes));
});
