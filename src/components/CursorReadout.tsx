import { cursorStore, useStore } from "../live";
import { fmtCoord } from "../format";

/** Map cursor coordinates in the status bar; the only thing that re-renders on mouse move. */
export default function CursorReadout() {
  const c = useStore(cursorStore, (v) => v);
  return c ? <span>{fmtCoord(c[1], c[0])}</span> : null;
}
