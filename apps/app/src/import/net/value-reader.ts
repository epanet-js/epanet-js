export const netFileErrorName = "NetFileError";

export class NetFileError extends Error {
  name = netFileErrorName;
}

const valueTypes = {
  null: 0,
  list: 1,
  int8: 2,
  int16: 3,
  int32: 4,
  extended: 5,
  string: 6,
  false: 8,
  true: 9,
  longString: 12,
  wideString: 18,
  utf8String: 20,
} as const;

const extendedSize = 10;
const extendedExponentBias = 16383;
const extendedFractionBits = 63;

export class ValueReader {
  private readonly view: DataView;
  private readonly ansiDecoder = new TextDecoder("windows-1252");
  private readonly utf8Decoder = new TextDecoder("utf-8");
  private readonly utf16Decoder = new TextDecoder("utf-16le");
  private offset = 0;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  readInteger(): number {
    return this.readIntegerOf(this.readType());
  }

  readFloat(): number {
    const type = this.readType();
    if (type !== valueTypes.extended) return this.readIntegerOf(type);

    const start = this.advance(extendedSize);
    const mantissa =
      this.view.getUint32(start + 4, true) * 2 ** 32 +
      this.view.getUint32(start, true);
    const signAndExponent = this.view.getUint16(start + 8, true);
    const sign = signAndExponent & 0x8000 ? -1 : 1;
    const exponent =
      (signAndExponent & 0x7fff) - extendedExponentBias - extendedFractionBits;

    return sign * mantissa * 2 ** exponent;
  }

  readBoolean(): boolean {
    const type = this.readType();
    if (type !== valueTypes.true && type !== valueTypes.false)
      throw unexpectedValue(type);

    return type === valueTypes.true;
  }

  readString(): string {
    const type = this.readType();
    switch (type) {
      case valueTypes.string:
        return this.decode(this.ansiDecoder, this.readByte());
      case valueTypes.longString:
        return this.decode(this.ansiDecoder, this.readLength());
      case valueTypes.utf8String:
        return this.decode(this.utf8Decoder, this.readLength());
      case valueTypes.wideString:
        return this.decode(this.utf16Decoder, this.readLength() * 2);
      default:
        throw unexpectedValue(type);
    }
  }

  readList(): string[] {
    const type = this.readType();
    if (type !== valueTypes.list) throw unexpectedValue(type);

    const items: string[] = [];
    while (this.peekByte() !== valueTypes.null) items.push(this.readString());
    this.advance(1);

    return items;
  }

  private readIntegerOf(type: number): number {
    switch (type) {
      case valueTypes.int8:
        return this.view.getInt8(this.advance(1));
      case valueTypes.int16:
        return this.view.getInt16(this.advance(2), true);
      case valueTypes.int32:
        return this.view.getInt32(this.advance(4), true);
      default:
        throw unexpectedValue(type);
    }
  }

  private readType(): number {
    return this.readByte();
  }

  private readByte(): number {
    return this.view.getUint8(this.advance(1));
  }

  private peekByte(): number {
    const byte = this.readByte();
    this.offset -= 1;
    return byte;
  }

  private readLength(): number {
    return this.view.getInt32(this.advance(4), true);
  }

  private decode(decoder: TextDecoder, length: number): string {
    const start = this.advance(length);
    return decoder.decode(this.bytes.subarray(start, start + length));
  }

  private advance(length: number): number {
    const start = this.offset;
    if (length < 0 || start + length > this.view.byteLength)
      throw new NetFileError("Unexpected end of file");

    this.offset = start + length;
    return start;
  }
}

const unexpectedValue = (type: number) =>
  new NetFileError(`Unexpected value type ${type}`);
