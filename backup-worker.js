"use strict";
importScripts("./engine.js?v=10");

const prefix = '{"layout":"readings-v1",';
function parseWhole(text) {
  const state = MW.validateBackup(JSON.parse(text));
  for (const r of state.readings) if (r.photo) r.photo = new Blob([r.photo]);
  return state;
}
async function parseArchive(file) {
  if (
    !file.stream ||
    !self.TextDecoderStream ||
    (await file.slice(0, prefix.length).text()) !== prefix
  ) {
    // Legacy and externally reformatted JSON may have arbitrary whitespace.
    return parseWhole(await file.text());
  }

  const photos = new Map();
  let header,
    previous,
    buffer = "";
  function accept(line) {
    if (!header) {
      header = JSON.parse(line + "]}");
      return;
    }
    if (previous !== undefined) {
      const last = line === "]}";
      if (!last && !previous.endsWith(",")) throw SyntaxError();
      const r = JSON.parse(last ? previous : previous.slice(0, -1));
      MW.validatePhoto(r.photo);
      if (r.photo) {
        photos.set(r.id, new Blob([r.photo]));
        delete r.photo;
      }
      header.readings.push(r);
    }
    previous = line;
  }
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    let split;
    while ((split = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, split).trimEnd();
      if (!header && !line.endsWith(',"readings":[')) {
        await reader.cancel();
        return parseWhole(await file.text());
      }
      if (line) accept(line);
      buffer = buffer.slice(split + 1);
    }
  }
  if (!header) return parseWhole(buffer);
  if (buffer.trim()) accept(buffer.trim());
  if (previous !== "]}") throw SyntaxError();
  if (photos.size !== header.photoCount)
    throw Error("Backup is missing readings or photos.");
  delete header.photoCount;
  const state = MW.validateBackup(header);
  for (const r of state.readings) r.photo = photos.get(r.id) || null;
  return state;
}
self.onmessage = async ({ data: file }) => {
  try {
    self.postMessage({ state: await parseArchive(file) });
  } catch (err) {
    self.postMessage({
      error:
        err instanceof SyntaxError
          ? "Invalid JSON file. Choose a MeterWise backup."
          : err instanceof RangeError || err instanceof DOMException
            ? "Unable to read this archive. Free memory or use a lightweight backup without photos. Local data is unchanged."
            : err.message,
    });
  }
};
