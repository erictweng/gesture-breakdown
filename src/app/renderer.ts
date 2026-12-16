// The bridge to the renderer's breakdown page, running in an iframe (same origin, served from public/objects/).
// Everything goes by message, so the renderer stays a separate program:
//   → {type:"pick", x, y, req}      ← {type:"picked", req, part}     what is under this spot (stage fractions 0..1)
//   → {type:"highlight", part}      ← {type:"hover", part, detail}   light it up, and its name + text
//   → {type:"together", value}      ← {type:"together", value}       whole (1) or apart (0); reply when settled
export type Detail = { title: string; text: string } | null;

export class RendererBridge {
  readonly frame: HTMLIFrameElement;
  ready = false;
  together: 0 | 1 = 1;
  hover: { part: string | null; detail: Detail } = { part: null, detail: null };
  /** last answer per pick channel (one channel per hand) */
  picked = new Map<string, string | null>();
  onHover: (part: string | null, detail: Detail) => void = () => {};
  onReady: () => void = () => {};
  private seq = 0;

  constructor(host: HTMLElement) {
    this.frame = document.createElement("iframe");
    this.frame.title = "3D object";
    host.append(this.frame);
    addEventListener("message", (ev) => {
      if (ev.source !== this.frame.contentWindow) return;
      const m = ev.data; if (!m || m.source !== "ar-format") return;
      if (m.type === "ready") { this.ready = true; this.onReady(); }
      else if (m.type === "picked" && typeof m.req === "string") this.picked.set(m.req.split("#")[0], m.part ?? null);
      else if (m.type === "hover") { this.hover = { part: m.part ?? null, detail: m.detail ?? null }; this.onHover(this.hover.part, this.hover.detail); }
      else if (m.type === "together") this.together = m.value ? 1 : 0;
    });
  }

  /** whole = start assembled (the app's normal start); false starts apart (tests of reassemble). */
  load(objectId: string, whole = true) {
    this.ready = false; this.picked.clear(); this.together = whole ? 1 : 0; this.hover = { part: null, detail: null };
    this.frame.src = `/objects/${encodeURIComponent(objectId)}/index.html?live=1${whole ? "&whole=1" : ""}`;
  }
  private post(m: object) { if (this.ready) this.frame.contentWindow?.postMessage({ source: "ar-player", ...m }, "*"); }
  /** Ask what is under (x, y); the answer lands in picked.get(channel) a frame later. */
  pick(channel: string, p: { x: number; y: number } | null) {
    if (!p) { this.picked.set(channel, null); return; }
    this.post({ type: "pick", x: p.x, y: p.y, req: `${channel}#${++this.seq}` });
  }
  highlight(part: string | null) { this.post({ type: "highlight", part }); }
  setTogether(v: 0 | 1) { this.post({ type: "together", value: v }); }
}
