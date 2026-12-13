import { contextBridge } from "electron";

const envelope = Object.freeze({
  errorVersion: 1,
  contractVersion: 1,
  requestId: "context-bridge-contract",
  code: "not-found",
  message: "No dynasty save exists yet.",
  retryable: false
});

const boundaryDto = Object.freeze({
  name: "SimulationBoundaryError",
  message: envelope.message,
  code: envelope.code,
  envelope
});

contextBridge.exposeInMainWorld(
  "boundaryProbe",
  Object.freeze({
    rejectDto: async () => {
      throw boundaryDto;
    },
    rejectError: async () => {
      const error = new Error(envelope.message);
      error.name = "SimulationBoundaryError";
      Object.assign(error, {
        code: envelope.code,
        envelope
      });
      throw error;
    }
  })
);
