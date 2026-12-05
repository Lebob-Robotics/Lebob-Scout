import { useEffect, useRef, useState } from "react";
import type { Api } from "../api";

// A saved photo's picture, loaded once and shown as a thumbnail; the object URL is let go when it leaves the screen.
// `open` makes it a link to the full size, for reading rather than editing.
export function SavedPhoto({ api, id, open = false, onRemove }: {
  api: Pick<Api, "pitPhoto">; id: string; open?: boolean; onRemove?(): void;
}) {
  const [shown, setShown] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false });
  useEffect(() => {
    let live = true;
    let url: string | null = null;
    api.pitPhoto(id).then(
      (blob) => { url = URL.createObjectURL(blob); if (live) setShown({ url, failed: false }); else URL.revokeObjectURL(url); },
      () => live && setShown({ url: null, failed: true }),
    );
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [api, id]);
  const img = shown.url
    ? <img src={shown.url} alt="Robot" />
    : <span className="photo-wait">{shown.failed ? "Photo unavailable" : "Loading…"}</span>;
  return (
    <li className="photo">
      {open && shown.url ? <a href={shown.url} target="_blank" rel="noreferrer" aria-label="Open the photo full size">{img}</a> : img}
      {onRemove && <button type="button" className="photo-x" aria-label="Remove this photo" onClick={onRemove}>×</button>}
    </li>
  );
}

// A photo still on this phone, waiting to be sent.
export function NewPhoto({ url, onRemove }: { url: string; onRemove(): void }) {
  return (
    <li className="photo">
      <img src={url} alt="Robot, not sent yet" />
      <button type="button" className="photo-x" aria-label="Remove this photo" onClick={onRemove}>×</button>
    </li>
  );
}

// One saved photo at the full width of its card, the whole picture showing; it opens full size in a new tab.
function BigPhoto({ api, id, alt }: { api: Pick<Api, "pitPhoto">; id: string; alt: string }) {
  const [shown, setShown] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false });
  useEffect(() => {
    let live = true;
    let url: string | null = null;
    api.pitPhoto(id).then(
      (blob) => { url = URL.createObjectURL(blob); if (live) setShown({ url, failed: false }); else URL.revokeObjectURL(url); },
      () => live && setShown({ url: null, failed: true }),
    );
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [api, id]);
  return (
    <li>
      {shown.url
        ? <a href={shown.url} target="_blank" rel="noreferrer" aria-label="Open the photo full size"><img src={shown.url} alt={alt} /></a>
        : <span className="photo-wait">{shown.failed ? "Photo unavailable" : "Loading…"}</span>}
    </li>
  );
}

// A team's robot photos, big: one at a time across the card, the rest a swipe (or Previous and Next) away.
export function RobotPhotoStrip({ api, ids, team }: { api: Pick<Api, "pitPhoto">; ids: string[]; team: number }) {
  const strip = useRef<HTMLUListElement>(null);
  const step = (by: number) => strip.current?.scrollBy({ left: by * strip.current.clientWidth, behavior: "smooth" });
  return (
    <>
      <ul className="robot-strip" ref={strip} aria-label={`Photos of team ${team}'s robot`}>
        {ids.map((id, i) => <BigPhoto key={id} api={api} id={id} alt={`Team ${team}'s robot, photo ${i + 1} of ${ids.length}`} />)}
      </ul>
      {ids.length > 1 && (
        <div className="robot-steps">
          <button type="button" onClick={() => step(-1)}>Previous</button>
          <span>{ids.length} photos</span>
          <button type="button" onClick={() => step(1)}>Next</button>
        </div>
      )}
    </>
  );
}
