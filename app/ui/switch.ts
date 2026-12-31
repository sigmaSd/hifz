// Something turned on or off in the settings menu (app/ui/settings.ts) and kept in this browser: on until it's
// turned off.

export class Switch {
  #key: string;
  #on: boolean;
  /** Told when it's turned on or off. */
  changed: () => void = () => {};

  constructor(key: string) {
    this.#key = key;
    try {
      this.#on = localStorage.getItem(key) !== "off";
    } catch {
      this.#on = true;
    }
  }

  get on(): boolean {
    return this.#on;
  }
  set on(on: boolean) {
    this.#on = on;
    try {
      localStorage.setItem(this.#key, on ? "on" : "off");
    } catch {
      // storage blocked: this visit only
    }
    this.changed();
  }
}
