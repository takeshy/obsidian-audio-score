import { expect, it, vi } from "vitest";
import { getTemporary, saveTemporary } from "../storage/idb";
import { loadWasm } from "./wasmAsset";

vi.mock("../storage/idb", () => ({ getTemporary: vi.fn(), saveTemporary: vi.fn() }));

it("rejects a modified runtime in the cache and on download before execution", async () => {
  const name = "demucs_onnx_simd.wasm";
  const invalid = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
  vi.mocked(getTemporary).mockResolvedValue(new Blob([invalid]));
  const fetchAsset = vi.fn(async () => invalid.buffer);
  await expect(loadWasm(name, fetchAsset)).rejects.toThrow("Unexpected WASM content");
  expect(fetchAsset).toHaveBeenCalledWith(name);
  expect(saveTemporary).not.toHaveBeenCalled();
});
