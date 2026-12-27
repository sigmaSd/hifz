// The microphone's samples handed to the page as they come (app/ui/tilawa.ts): an audio worklet, which the browser
// runs apart from the page. A file of its own, as it is: the page's CSP refuses one made on the fly.
registerProcessor(
  "tap",
  class extends AudioWorkletProcessor {
    process([input]) {
      if (input[0]) this.port.postMessage(input[0].slice());
      return true;
    }
  },
);
