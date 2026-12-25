import zlib from "node:zlib";

/**
 * A folder in one file, that every computer opens. Stored as they are: pictures and letters are packed already, and one
 * page of words is small.
 */
export function zip(files: { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8"), crc = zlib.crc32(f.data);
    // What both headers share: version 2.0, names in UTF-8, stored, 1 January 2020, then the measures.
    const same = Buffer.alloc(26);
    same.writeUInt16LE(20, 0);
    same.writeUInt16LE(0x0800, 2);
    same.writeUInt16LE(0, 4);
    same.writeUInt16LE(0, 6);
    same.writeUInt16LE((40 << 9) | (1 << 5) | 1, 8);
    same.writeUInt32LE(crc, 10);
    same.writeUInt32LE(f.data.length, 14);
    same.writeUInt32LE(f.data.length, 18);
    same.writeUInt16LE(name.length, 22);
    const head = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), same, name]);
    const more = Buffer.alloc(14);
    more.writeUInt32LE(at, 10);
    list.push(Buffer.concat([Buffer.from("PK\x01\x02", "latin1"), Buffer.from([20, 0]), same, more, name]));
    parts.push(head, f.data);
    at += head.length + f.data.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
