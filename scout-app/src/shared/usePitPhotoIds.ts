import { useEffect, useState } from "react";
import type { Api } from "./api";

// The ids of a team's saved pit photos, across its pit reports. Empty while loading, when there are none, or when they
// can't be read.
export function usePitPhotoIds(api: Pick<Api, "pitPhotoIds">, pitReportIds: string[]): string[] {
  const key = pitReportIds.join(",");
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    api.pitPhotoIds(key ? key.split(",") : []).then((got) => live && setIds(got), () => live && setIds([]));
    return () => { live = false; };
  }, [api, key]);
  return ids;
}
