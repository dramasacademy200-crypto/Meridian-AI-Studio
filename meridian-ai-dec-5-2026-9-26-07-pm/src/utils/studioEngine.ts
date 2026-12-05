export interface StudioClip {
  id: string;
  name: string;
  url: string;
  startSec: number;
  durationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  speaker?: string;
}

export interface StudioTrack {
  id: string;
  name: string;
  muted: boolean;
  solo: boolean;
  volume: number;
  clips: StudioClip[];
}

export interface StudioTimeline {
  tracks: StudioTrack[];
}

export interface StudioHistoryState {
  past: StudioTimeline[];
  present: StudioTimeline;
  future: StudioTimeline[];
}

export function createInitialStudioHistory(initial?: StudioTimeline): StudioHistoryState {
  const present: StudioTimeline = initial && Array.isArray(initial.tracks) && initial.tracks.length > 0
    ? initial
    : {
        tracks: [
          { id: 'trk-1', name: 'Primary Voice', muted: false, solo: false, volume: 0.95, clips: [] },
          { id: 'trk-2', name: 'Dialogue / FX', muted: false, solo: false, volume: 0.85, clips: [] },
        ],
      };
  return { past: [], present, future: [] };
}

export function commitTimelineChange(state: StudioHistoryState, next: StudioTimeline): StudioHistoryState {
  return {
    past: [...state.past.slice(-29), state.present],
    present: next,
    future: [],
  };
}

export function undoTimeline(state: StudioHistoryState): StudioHistoryState {
  if (state.past.length === 0) return state;
  const prev = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: prev,
    future: [state.present, ...state.future],
  };
}

export function redoTimeline(state: StudioHistoryState): StudioHistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, state.present],
    present: next,
    future: state.future.slice(1),
  };
}

export function addTrack(timeline: StudioTimeline, name?: string): StudioTimeline {
  const idx = timeline.tracks.length + 1;
  return {
    tracks: [
      ...timeline.tracks,
      {
        id: `trk-${Date.now()}-${idx}`,
        name: name?.trim() || `Track ${idx}`,
        muted: false,
        solo: false,
        volume: 0.9,
        clips: [],
      },
    ],
  };
}

export function addClipToTrack(timeline: StudioTimeline, trackId: string, clip: StudioClip): StudioTimeline {
  return {
    tracks: timeline.tracks.map((t) =>
      t.id === trackId ? { ...t, clips: [...t.clips, clip] } : t
    ),
  };
}

export function splitClipAtTime(timeline: StudioTimeline, trackId: string, clipId: string, splitSec: number): StudioTimeline {
  return {
    tracks: timeline.tracks.map((t) => {
      if (t.id !== trackId) return t;
      const nextClips: StudioClip[] = [];
      for (const c of t.clips) {
        const effectiveLen = Math.max(0.1, c.durationSec - c.trimStartSec - c.trimEndSec);
        const clipEnd = c.startSec + effectiveLen;
        if (c.id === clipId && splitSec > c.startSec + 0.1 && splitSec < clipEnd - 0.1) {
          const leftLen = splitSec - c.startSec;
          const rightLen = clipEnd - splitSec;
          nextClips.push({
            ...c,
            id: `${c.id}-L-${Date.now()}`,
            trimEndSec: c.durationSec - (c.trimStartSec + leftLen),
            fadeOutSec: 0.05,
          });
          nextClips.push({
            ...c,
            id: `${c.id}-R-${Date.now()}`,
            name: `${c.name} (Part 2)`,
            startSec: splitSec,
            trimStartSec: c.trimStartSec + leftLen,
            fadeInSec: 0.05,
          });
          void rightLen;
        } else {
          nextClips.push(c);
        }
      }
      return { ...t, clips: nextClips };
    }),
  };
}

export function updateClip(
  timeline: StudioTimeline,
  trackId: string,
  clipId: string,
  patch: Partial<StudioClip>
): StudioTimeline {
  return {
    tracks: timeline.tracks.map((t) =>
      t.id === trackId
        ? {
            ...t,
            clips: t.clips.map((c) => {
              if (c.id !== clipId) return c;
              const next = { ...c, ...patch };
              next.startSec = Math.max(0, next.startSec);
              next.trimStartSec = Math.max(0, Math.min(next.durationSec - 0.1, next.trimStartSec));
              next.trimEndSec = Math.max(0, Math.min(next.durationSec - next.trimStartSec - 0.1, next.trimEndSec));
              next.volume = Math.max(0, Math.min(1.5, next.volume));
              next.fadeInSec = Math.max(0, next.fadeInSec);
              next.fadeOutSec = Math.max(0, next.fadeOutSec);
              return next;
            }),
          }
        : t
    ),
  };
}

export function deleteClip(timeline: StudioTimeline, trackId: string, clipId: string): StudioTimeline {
  return {
    tracks: timeline.tracks.map((t) =>
      t.id === trackId ? { ...t, clips: t.clips.filter((c) => c.id !== clipId) } : t
    ),
  };
}

export function duplicateClip(timeline: StudioTimeline, trackId: string, clipId: string): StudioTimeline {
  return {
    tracks: timeline.tracks.map((t) => {
      if (t.id !== trackId) return t;
      const src = t.clips.find((c) => c.id === clipId);
      if (!src) return t;
      const effectiveLen = Math.max(0.2, src.durationSec - src.trimStartSec - src.trimEndSec);
      const copy: StudioClip = {
        ...src,
        id: `clip-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: `${src.name} (Copy)`,
        startSec: Number((src.startSec + effectiveLen + 0.25).toFixed(2)),
      };
      return { ...t, clips: [...t.clips, copy] };
    }),
  };
}

export function computeTimelineTotalDuration(timeline: StudioTimeline): number {
  let maxEnd = 10;
  for (const t of timeline.tracks) {
    for (const c of t.clips) {
      const len = Math.max(0.1, c.durationSec - c.trimStartSec - c.trimEndSec);
      maxEnd = Math.max(maxEnd, c.startSec + len);
    }
  }
  return Number(maxEnd.toFixed(2));
}
