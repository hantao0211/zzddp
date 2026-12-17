// Only first-party, unmodified URLs may request derivatives. Keep signed, blob and download URLs intact.
const originals = /^\/assistant-api\/(?:learning\/(?:pages\/[a-z0-9-]+|practice\/(?:(?:photos|season-photo)\/[a-z0-9-]+|exam-pages\/[a-z0-9-]+\/photo))|reading\/images\/[a-z0-9-]+)$/i;

export function previewSources(src: string) {
  return originals.test(src) ? { src: src + "?size=screen", fullSrc: src } : { src };
}

export function studyPreviewUrl(src: string) {
  const match = /^([^?#]+)\?size=(screen|thumb)$/.exec(src);
  return match && originals.test(match[1]) ? match[1] + "?delivery=study&size=" + match[2] : src;
}
