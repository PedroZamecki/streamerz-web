// Missed events on disk, one pair of files per broadcaster in DATA_DIR:
//   <id>.jsonl  the signed envelopes, one per line, appended as they arrive
//   <id>.json   the Kick subscriptions this relay holds for the channel
// Memory keeps only each message's id, time and type; the envelopes are read back for a replay.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CHAT = "chat.message.sent";

function parse(line) {
  try {
    const item = JSON.parse(line);
    return typeof item?.id === "string" && Number.isFinite(Date.parse(item.time)) ? item : null;
  } catch {
    return null;
  }
}

export function createStore(dir, { cap, ttl, now }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const rooms = new Map();
  const log = (room) => join(dir, room.id + ".jsonl");
  const meta = (room) => join(dir, room.id + ".json");
  const slack = Math.max(16, cap >> 3);

  function replace(path, data) {
    writeFileSync(path + ".tmp", data, { mode: 0o600 });
    renameSync(path + ".tmp", path);
  }

  const lines = (room) => {
    try {
      return readFileSync(log(room), "utf8").split("\n").filter(Boolean);
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  };

  function compact(room) {
    const kept = lines(room).filter((line) => room.index.has(parse(line)?.id));
    replace(log(room), kept.map((line) => line + "\n").join(""));
    room.lines = kept.length;
  }

  // Chat is far more frequent than the rest, so it makes room first.
  function trim(room) {
    while (room.index.size > cap) {
      const id = room.chat.values().next().value ?? room.index.keys().next().value;
      room.index.delete(id);
      room.chat.delete(id);
    }
  }

  function remember(room, item) {
    const time = Date.parse(item.time);
    room.index.set(item.id, { time, type: item.eventType });
    if (item.eventType === CHAT) room.chat.add(item.id);
    room.lastEventAt = Math.max(room.lastEventAt, time);
  }

  function room(id) {
    let found = rooms.get(id);
    if (!found) {
      found = { id, index: new Map(), chat: new Set(), lines: 0, subs: {}, lastEventAt: 0 };
      rooms.set(id, found);
    }
    return found;
  }

  const ids = new Set();
  for (const name of readdirSync(dir)) {
    const match = name.match(/^([1-9][0-9]*)\.jsonl?$/);
    if (match) ids.add(Number(match[1]));
  }
  for (const id of ids) {
    const found = room(id);
    if (existsSync(meta(found))) {
      try {
        found.subs = JSON.parse(readFileSync(meta(found), "utf8")).subscriptions ?? {};
      } catch {
        // A damaged record: the next desktop subscribes again.
      }
    }
    for (const line of lines(found)) {
      const item = parse(line);
      if (item) remember(found, item);
    }
    trim(found);
    // Rewrite on start: this also drops a line cut short by a crash, so appends stay whole.
    if (existsSync(log(found))) compact(found);
  }

  return {
    rooms,
    room,
    has: (found, id) => found.index.has(id),
    append(found, item, data) {
      appendFileSync(log(found), data + "\n", { mode: 0o600 });
      found.lines++;
      remember(found, item);
      trim(found);
      if (found.lines > found.index.size + slack) compact(found);
    },
    /** Kept envelopes after `cursor` (all of them when it is unknown), oldest first. */
    replay(found, cursor, events) {
      let skipping = cursor !== null && found.index.has(cursor);
      const out = [];
      for (const line of lines(found)) {
        const id = parse(line)?.id;
        const entry = found.index.get(id);
        if (!entry) continue;
        if (skipping) skipping = id !== cursor;
        else if (entry.time > now() - ttl && events.has(entry.type)) out.push(line);
      }
      return out;
    },
    saveSubscriptions(found) {
      if (Object.keys(found.subs).length) replace(meta(found), JSON.stringify({ subscriptions: found.subs }));
      else rmSync(meta(found), { force: true });
    },
    /** Drops expired events, and the broadcaster once nothing is left to keep. */
    sweep(found, busy) {
      let expired = false;
      for (const [id, entry] of found.index) {
        if (entry.time > now() - ttl) continue;
        found.index.delete(id);
        found.chat.delete(id);
        expired = true;
      }
      if (expired) compact(found);
      if (!busy && !found.index.size && !Object.keys(found.subs).length) {
        rmSync(log(found), { force: true });
        rmSync(meta(found), { force: true });
        rooms.delete(found.id);
      }
    },
  };
}
