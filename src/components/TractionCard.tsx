import { useEffect, useState } from "react";
import { Button, Spinner } from "@blueprintjs/core";
import type { Startup } from "../types";
import { withDetails } from "../dataset";
import { TRACTION_LAYERS } from "../ontology";
import TractionPanel from "./TractionPanel";

/** Floating card over the map with the raw feed data behind a traction point. */
export default function TractionCard({ startup, layer, onOpenStartup, onClose }: {
  startup: Startup; layer: string; onOpenStartup: (id: string) => void; onClose: () => void;
}) {
  const [full, setFull] = useState<Startup | null>(null);
  useEffect(() => { setFull(null); let live = true; withDetails(startup).then((s) => live && setFull(s)); return () => { live = false; }; }, [startup]);
  const l = TRACTION_LAYERS.find((x) => x.key === layer);
  return (
    <div className="traction-card">
      <div className="traction-card-head">
        <i style={{ background: l?.color }} />
        <div>
          <b>{startup.name}</b>
          <div className="dim small">{l?.label} · {startup.hqCity ?? startup.country}</div>
        </div>
        <Button minimal small icon="cross" onClick={onClose} />
      </div>
      {full ? <TractionPanel s={full} only={layer} /> : <div className="traction-card-wait"><Spinner size={18} /></div>}
      <Button minimal small fill icon="office" text="Open company" onClick={() => { onOpenStartup(startup.id); onClose(); }} />
    </div>
  );
}
