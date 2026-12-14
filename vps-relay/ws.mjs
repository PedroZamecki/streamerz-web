// The part of RFC 6455 a receive-only feed needs: text frames out, control frames in.
import { createHash } from "node:crypto";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const KEY = /^[A-Za-z0-9+/]{22}==$/;
// A desktop this far behind is gone; it resumes from its last event when it comes back.
const BACKLOG = 16 * 1024 * 1024;

export const wantsWebSocket = (request) =>
  request.headers.upgrade?.toLowerCase() === "websocket" &&
  request.headers["sec-websocket-version"] === "13" && KEY.test(request.headers["sec-websocket-key"] ?? "");

function frame(opcode, payload) {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n])
    : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255])
      : Buffer.alloc(10);
  if (n >= 65536) {
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, payload]);
}

export function accept(request, socket, onClose) {
  const key = createHash("sha1").update(request.headers["sec-websocket-key"] + GUID).digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
    "Sec-WebSocket-Accept: " + key + "\r\n\r\n");
  socket.setNoDelay(true);
  socket.setTimeout(0);
  let input = Buffer.alloc(0);
  let closing = false;
  const send = (opcode, payload) => {
    if (closing || socket.destroyed) return;
    socket.write(frame(opcode, payload));
    if (socket.writableLength > BACKLOG) socket.destroy();
  };
  const client = {
    alive: true,
    send: (text) => send(1, Buffer.from(text)),
    ping: () => send(9, Buffer.alloc(0)),
    close(code, reason = "") {
      if (closing || socket.destroyed) return;
      const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
      payload.writeUInt16BE(code);
      payload.write(reason, 2);
      send(8, payload);
      closing = true;
      socket.end();
      setTimeout(() => socket.destroy(), 1000).unref();
    },
    terminate: () => socket.destroy(),
  };
  socket.on("data", (chunk) => {
    if (closing) return;
    input = input.length ? Buffer.concat([input, chunk]) : chunk;
    while (input.length >= 2 && !closing) {
      const opcode = input[0] & 15;
      // Clients mask every frame. They send no data, and control frames are short and whole.
      if (opcode < 8) return client.close(1008, "Receive only");
      const length = input[1] & 127;
      if (!(input[1] & 128) || !(input[0] & 128) || length > 125) return client.close(1002, "Protocol error");
      if (input.length < 6 + length) return;
      const mask = input.subarray(2, 6);
      const payload = Buffer.from(input.subarray(6, 6 + length));
      for (let i = 0; i < length; i++) payload[i] ^= mask[i & 3];
      input = input.subarray(6 + length);
      if (opcode === 8) return client.close(1000);
      if (opcode === 9) send(10, payload);
      else if (opcode === 10) client.alive = true;
    }
  });
  socket.on("error", () => socket.destroy());
  socket.on("end", () => socket.end());
  socket.on("close", () => onClose(client));
  return client;
}
