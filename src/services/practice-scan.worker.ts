import {readCode} from "./practice-scan";

self.onmessage = ({data}:MessageEvent<ImageData>) => {
  self.postMessage(readCode(data.data,data.width,data.height) ?? null);
};
