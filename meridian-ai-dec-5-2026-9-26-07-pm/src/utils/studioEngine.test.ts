import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addClipToTrack,
  addTrack,
  commitTimelineChange,
  computeTimelineTotalDuration,
  createInitialStudioHistory,
  deleteClip,
  duplicateClip,
  redoTimeline,
  splitClipAtTime,
  undoTimeline,
  updateClip,
} from './studioEngine';

test('studioEngine manages tracks, clips, splits, duplicates, deletes, and undo/redo', () => {
  let history = createInitialStudioHistory();
  assert.equal(history.present.tracks.length, 2);

  // Add track
  history = commitTimelineChange(history, addTrack(history.present, 'FX Bus'));
  assert.equal(history.present.tracks.length, 3);
  const trackId = history.present.tracks[0].id;

  // Add clip
  history = commitTimelineChange(
    history,
    addClipToTrack(history.present, trackId, {
      id: 'clip-1',
      name: 'Intro Take',
      url: '/api/files/1/download?token=x',
      startSec: 1,
      durationSec: 6,
      trimStartSec: 0,
      trimEndSec: 0,
      volume: 1,
      fadeInSec: 0,
      fadeOutSec: 0,
    })
  );
  assert.equal(history.present.tracks[0].clips.length, 1);
  assert.equal(computeTimelineTotalDuration(history.present), 10);

  // Split clip at 4s (3s left, 3s right)
  history = commitTimelineChange(history, splitClipAtTime(history.present, trackId, 'clip-1', 4));
  assert.equal(history.present.tracks[0].clips.length, 2);
  const [left, right] = history.present.tracks[0].clips;
  assert.equal(left.trimEndSec, 3);
  assert.equal(right.startSec, 4);
  assert.equal(right.trimStartSec, 3);

  // Update clip clamping
  history = commitTimelineChange(
    history,
    updateClip(history.present, trackId, left.id, { volume: 3.0, startSec: -5 })
  );
  assert.equal(history.present.tracks[0].clips[0].volume, 1.5);
  assert.equal(history.present.tracks[0].clips[0].startSec, 0);

  // Duplicate & Delete
  history = commitTimelineChange(history, duplicateClip(history.present, trackId, right.id));
  assert.equal(history.present.tracks[0].clips.length, 3);
  history = commitTimelineChange(history, deleteClip(history.present, trackId, right.id));
  assert.equal(history.present.tracks[0].clips.length, 2);

  // Undo & Redo
  history = undoTimeline(history);
  assert.equal(history.present.tracks[0].clips.length, 3);
  history = redoTimeline(history);
  assert.equal(history.present.tracks[0].clips.length, 2);
});
