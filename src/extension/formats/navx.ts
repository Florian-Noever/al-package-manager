export interface NavxHeader {
    readonly headerLength: number;
    readonly formatVersion: number;
    readonly packageGuid: string;
    readonly contentLength: number;
}

const MAGIC = [0x4e, 0x41, 0x56, 0x58];
const MINIMUM_HEADER_LENGTH = 40;

export function readNavxHeader(bytes: Uint8Array): NavxHeader | undefined {
    if (bytes.length < MINIMUM_HEADER_LENGTH || !MAGIC.every((value, index) => bytes[index] === value)) {
        return undefined;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const headerLength = view.getUint32(4, true);
    if (headerLength < MINIMUM_HEADER_LENGTH || headerLength > bytes.length) {
        return undefined;
    }
    return {
        headerLength,
        formatVersion: view.getUint32(8, true),
        packageGuid: guidFromBytes(bytes.subarray(12, 28)),
        contentLength: Number(view.getBigUint64(28, true)),
    };
}

export function navxContent(bytes: Uint8Array, header: NavxHeader): Uint8Array {
    const end = header.contentLength > 0
        ? Math.min(bytes.length, header.headerLength + header.contentLength)
        : bytes.length;
    return bytes.subarray(header.headerLength, end);
}

function guidFromBytes(bytes: Uint8Array): string {
    const hex = (values: number[]): string => values.map(value => value.toString(16).padStart(2, '0')).join('');
    const at = (index: number): number => bytes[index] ?? 0;
    return [
        hex([at(3), at(2), at(1), at(0)]),
        hex([at(5), at(4)]),
        hex([at(7), at(6)]),
        hex([at(8), at(9)]),
        hex([at(10), at(11), at(12), at(13), at(14), at(15)]),
    ].join('-');
}
