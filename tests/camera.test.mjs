import assert from "node:assert/strict";
import test from "node:test";
import { cameraErrorMessage, classifyCameraError } from "../src/lib/camera.js";

test("camera error classification and messages cover refused, missing, busy and unsupported devices", () => {
  assert.equal(classifyCameraError({ name: "NotAllowedError" }), "denied");
  assert.equal(classifyCameraError({ name: "NotFoundError" }), "missing");
  assert.equal(classifyCameraError({ name: "NotReadableError" }), "busy");
  assert.equal(classifyCameraError({ name: "UnsupportedError" }), "unsupported");
  assert.equal(classifyCameraError({ name: "OtherError" }), "unknown");

  assert.match(cameraErrorMessage({ name: "NotAllowedError" }, "en"), /blocked/i);
  assert.match(cameraErrorMessage({ name: "NotAllowedError" }, "pt-BR"), /bloqueado/i);
  assert.match(cameraErrorMessage({ name: "NotFoundError" }, "en"), /No camera/i);
  assert.match(cameraErrorMessage({ name: "NotFoundError" }, "pt-BR"), /Nenhuma câmera/i);
});
