import { BasicPitch } from "@spotify/basic-pitch";
import * as tf from "@tensorflow/tfjs";
import model from "@spotify/basic-pitch/model/model.json";
import weights from "@spotify/basic-pitch/model/group1-shard1of1.bin";

export async function loadBundledBasicPitch() {
  await tf.ready();
  return new BasicPitch(tf.loadGraphModel(tf.io.fromMemory({
    modelTopology: model.modelTopology,
    weightSpecs: model.weightsManifest[0].weights as tf.io.WeightsManifestEntry[],
    weightData: weights.buffer as ArrayBuffer,
  })));
}
