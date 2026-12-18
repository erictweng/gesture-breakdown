// The bridge to the renderer's breakdown page, running in an iframe (same origin, served from public/objects/).
// Everything goes by message, so the renderer stays a separate program:
//   → {type:"pick", x, y, req}      ← {type:"picked", req, part, inside}  what is under this spot (stage fractions
//                                                                         0..1); inside = within the object's footprint
//   → {type:"highlight", part}      ← {type:"hover", part, detail}   light it up, and its name + text
//   → {type:"together", value}      ← {type:"together", value}       whole (1) or apart (0); reply when settled
//   → {type:"zoom", factor, anchor} ← {type:"zoom", value}           1..3 toward a part / "object"; 1 = normal
//   → {type:"rotate", delta}        ← {type:"rotate", value}         turn by delta radians
//   → {type:"spin", speed}          ← {type:"spin", value}           flick-spin, rad/s, friction
//   → {type:"tilt", yaw, pitch, roll} ← {type:"tilt", value}         fine turn on any axis
//   → {type:"resetPose"}                                             back to the starting angle
export type Detail = { title: string; text: string } | null;
export type Picked = { part: string | null; inside: boolean };
const NOTHING: Picked = { part: null, inside: false };

export class RendererBridge {
  readonly frame: HTMLIFrameElement;
  ready = false;
  together: 0 | 1 = 1;
  /** a together animation is running (sent, no reply yet): the scene refuses shape commands meanwhile */
  moving = false;
  zoom = 1;
  hover: { part: string | null; detail: Detail } = { part: null, detail: null };
  /** last answer per pick channel (one channel per hand) */
  picked = new Map<string, Picked>();
  onHover: (part: string | null, detail: Detail) => void = () => {};
  onReady: () => void = () => {};
  onChange: () => void = () => {};
  private seq = 0;
  private readyWaiters: (() => void)[] = [];
  /** Resolves when the 3D page is up (at once if it already is). */
  whenReady(): Promise<void> { return this.ready ? Promise.resolve() : new Promise((res) => this.readyWaiters.push(res)); }
  private waiting = new Map<string, (part: string | null) => void>();

  constructor(host: HTMLElement) {
    this.frame = document.createElement("iframe");
    this.frame.title = "3D object";
    this.frame.setAttribute("allowtransparency", "true");
    host.append(this.frame);
    addEventListener("message", (ev) => {
      if (ev.source !== this.frame.contentWindow) return;
      const m = ev.data; if (!m || m.source !== "ar-format") return;
      if (m.type === "ready") { this.ready = true; this.onReady(); for (const w of this.readyWaiters.splice(0)) w(); }
      else if (m.type === "picked" && typeof m.req === "string") {
        const part = m.part ?? null, once = this.waiting.get(m.req);
        if (once) { this.waiting.delete(m.req); once(part); } else this.picked.set(m.req.split("#")[0], { part, inside: !!(m.inside ?? part) });
      }
      else if (m.type === "hover") { this.hover = { part: m.part ?? null, detail: m.detail ?? null }; this.onHover(this.hover.part, this.hover.detail); }
      else if (m.type === "together") { this.together = m.value ? 1 : 0; this.moving = false; this.onChange(); }
      else if (m.type === "zoom") { this.zoom = Number(m.value) || 1; this.onChange(); }
    });
  }

  /** whole = start assembled (the app's normal start); false starts apart (tests of reassemble). */
  load(objectId: string, whole = true) {
    this.ready = false; this.picked.clear(); this.together = whole ? 1 : 0; this.moving = false; this.zoom = 1;
    this.hover = { part: null, detail: null };
    // overlay=1: the renderer's see-through mode, drawn over the camera (M3.5)
    this.frame.src = `/objects/${encodeURIComponent(objectId)}/index.html?live=1&overlay=1${whole ? "&whole=1" : ""}`;
    this.onChange();
  }
  private post(m: object) { if (this.ready) this.frame.contentWindow?.postMessage({ source: "ar-player", ...m }, "*"); }
  /** Ask what is under (x, y); the answer lands in picked.get(channel) a frame later. */
  pick(channel: string, p: { x: number; y: number } | null) {
    if (!p) { this.picked.set(channel, NOTHING); return; }
    this.post({ type: "pick", x: p.x, y: p.y, req: `${channel}#${++this.seq}` });
  }
  /** One question, one answer (mouse clicks). Resolves null if the renderer isn't ready. */
  pickOnce(p: { x: number; y: number }): Promise<string | null> {
    if (!this.ready) return Promise.resolve(null);
    const req = `once#${++this.seq}`;
    return new Promise((res) => { this.waiting.set(req, res); this.post({ type: "pick", x: p.x, y: p.y, req }); });
  }
  highlight(part: string | null) { this.post({ type: "highlight", part }); }
  setTogether(v: 0 | 1) { if (!this.ready) return; this.moving = true; this.post({ type: "together", value: v }); }
  /** Turn the object around its vertical axis (radians, adds up). */
  rotate(delta: number) { this.post({ type: "rotate", delta }); }
  /** a flicked wave: rad/s, slows to a stop (> 0 = clockwise from above) */
  spin(speed: number) { this.post({ type: "spin", speed }); }
  /** brush to spin: turn the object about its middle (radians; yaw > 0 front moves right, pitch > 0 down) */
  brush(yaw: number, pitch: number) { this.post({ type: "brush", yaw, pitch }); }
  /** keep turning at rad/s, slowing to a stop */
  fling(yaw: number, pitch: number) { this.post({ type: "fling", yaw, pitch }); }
  /** pinky fine turn, radians added */
  tilt(yaw: number, pitch: number, roll: number) { this.post({ type: "tilt", yaw, pitch, roll }); }
  /** is it spinning now (the scene publishes its spin speed) */
  get spinning() { try { const v = this.frame.contentDocument?.documentElement.dataset.spin; return v != null && Number(v) !== 0; } catch { return false; } }
  stopSpin() { this.post({ type: "stopSpin" }); }
  /** back to the starting angle; stops a spin */
  resetPose() { this.post({ type: "resetPose" }); }
  setZoom(factor: number, anchor: string | null) {
    this.zoom = Math.min(3, Math.max(1, factor)); this.post({ type: "zoom", factor: this.zoom, anchor }); this.onChange();
  }
}
