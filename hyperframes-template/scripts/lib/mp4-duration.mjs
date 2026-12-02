import fs from "node:fs";

/**
 * Read MP4 duration (seconds) and track dimensions from mvhd/tkhd boxes
 * without requiring ffprobe on the host.
 */
export function readMp4Metadata(filePath) {
  const buf = fs.readFileSync(filePath);
  let durationSec = null;
  let width = null;
  let height = null;

  const mvhdIdx = buf.indexOf(Buffer.from("mvhd"));
  if (mvhdIdx !== -1 && mvhdIdx + 28 < buf.length) {
    const version = buf[mvhdIdx + 4];
    const timescale = version === 1 ? buf.readUInt32BE(mvhdIdx + 24) : buf.readUInt32BE(mvhdIdx + 16);
    const rawDur =
      version === 1 ? Number(buf.readBigUInt64BE(mvhdIdx + 28)) : buf.readUInt32BE(mvhdIdx + 20);
    if (timescale > 0) {
      durationSec = rawDur / timescale;
    }
  }

  let searchFrom = 0;
  while (searchFrom < buf.length) {
    const tkhdIdx = buf.indexOf(Buffer.from("tkhd"), searchFrom);
    if (tkhdIdx === -1 || tkhdIdx + 96 >= buf.length) break;
    const version = buf[tkhdIdx + 4];
    const off = version === 1 ? 92 : 80;
    const w = buf.readUInt32BE(tkhdIdx + off) >> 16;
    const h = buf.readUInt32BE(tkhdIdx + off + 4) >> 16;
    if (w > 0 && h > 0) {
      width = w;
      height = h;
      break;
    }
    searchFrom = tkhdIdx + 4;
  }

  return { durationSec, width, height };
}
