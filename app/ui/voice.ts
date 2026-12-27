// The microphone, as the place picker (app/ui/picker.ts) and reciting along (app/ui/reciter.ts) use it: bars that
// follow the voice, and the recording's form.

/** The recordings' form, the first the browser writes (compressed: they may go to a computer over the network). */
export const recordingType = (): string | undefined =>
  ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm"].find((type) =>
    MediaRecorder.isTypeSupported(type),
  );

/** How loud a moment of sound is, 0 to 1: from a quiet room's noise (-55 dB) to a voice close by (-15 dB). */
export function voiceLevel(samples: Float32Array): number {
  let sum = 0;
  for (const s of samples) sum += s * s;
  const db = 10 * Math.log10(sum / samples.length || 1e-12);
  return Math.min(1, Math.max(0, (db + 55) / 40));
}

/** How many moments of the voice are shown. */
const BARS = 32;

/** The bars in `box` follow what `stream` hears, a bar a moment, the latest last; `level` is told each one.
 *  Returns what stops them. */
export function showVoice(
  stream: MediaStream,
  box: HTMLElement,
  level: (loud: number) => void = () => {},
): () => void {
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const bars = Array.from({ length: BARS }, () => document.createElement("i"));
  box.replaceChildren(...bars);
  const levels = bars.map(() => 0);
  const draw = () => {
    analyser.getFloatTimeDomainData(samples);
    levels.shift();
    levels.push(voiceLevel(samples));
    level(levels.at(-1)!);
    bars.forEach((bar, k) => (bar.style.transform = `scaleY(${Math.max(0.12, levels[k])})`));
  };
  draw();
  const timer = setInterval(draw, 80);
  box.hidden = false;
  return () => {
    clearInterval(timer);
    box.hidden = true;
    void context.close();
  };
}
