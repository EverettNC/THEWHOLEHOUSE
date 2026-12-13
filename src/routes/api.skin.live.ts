import { createFileRoute } from "@tanstack/react-router";
import { getSkin, setSkin } from "@/lib/house/live-rack";
import type { SkinFrame } from "@/lib/skin/types";

// Skin's rack (2026-12-12, Everett: "we can't forget" /api/skin/live). The touch page
// posts its whole measured frame here; the 3C's house road reads it. A closed or stale
// page is quiet: no frame, never an invented touch.
export const Route = createFileRoute("/api/skin/live")({
  server: {
    handlers: {
      GET: async () => {
        const live = getSkin();
        if (!live) {
          return Response.json({ ok: true, organ: "skin", measured: false, live: false, frame: null });
        }
        return Response.json({
          ok: true,
          organ: "skin",
          measured: true,
          t: live.t,
          age_ms: live.age_ms,
          live: live.live,
          frame: live.live ? live.frame : null,
        });
      },
      POST: async ({ request }) => {
        let body: { frame?: SkinFrame };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return Response.json({ ok: false, error: "Skin could not read that body." }, { status: 400 });
        }
        if (!body || typeof body.frame !== "object" || body.frame === null) {
          return Response.json({ ok: false, error: "Skin needs a frame." }, { status: 400 });
        }
        const live = setSkin(body.frame);
        return Response.json({ ok: true, organ: "skin", measured: true, t: live.t, live: live.frame.live });
      },
    },
  },
});
