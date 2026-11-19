import type { Router } from 'express';
import type { Analysis, Direction, DirectionContent, Draft, Generation, Resource, Series, Shot, Storyboard, StoryboardVersion, Video } from '../../shared/types.ts';
import { providerName } from '../config.ts';
import {
  addDirection, currentAnalysis, directionsOf, generateDirections, generateStoryboard, normaliseShots, projectOf, saveVersion, startAnalysis, storyboardCsv, suggestTopics,
} from '../creative.ts';
import { HttpError, must, newId, now, q, touchProject } from '../db.ts';
import { addLink, candidateOf, capabilities, discoveryRuns, startAcquire, startDiscovery } from '../discovery.ts';
import { getResource, purgeItem, resourceCols } from '../library.ts';
import { tools } from '../media.ts';
import { eligibleAssets, higgsfieldConfig, startDraft, startGeneration } from '../production.ts';

const videoOf = (id: string) => must(q.byId<Video>('videos', id), 'Video');
const text = (v: unknown, max = 4000) => String(v ?? '').trim().slice(0, max);

function cleanDirection(raw: Partial<DirectionContent>): DirectionContent {
  return {
    title: text(raw.title, 120) || 'Untitled direction',
    premise: text(raw.premise),
    opening: text(raw.opening),
    execution: text(raw.execution),
    borrowedMechanism: text(raw.borrowedMechanism),
    constraints: text(raw.constraints),
    assumptions: Array.isArray(raw.assumptions) ? raw.assumptions.map((a) => text(a, 300)).filter(Boolean).slice(0, 8) : [],
  };
}

const cleanShot = (s: Partial<Shot>): Shot => ({
  id: text(s.id, 12) || 'S00',
  startS: Number(s.startS) || 0,
  endS: Number(s.endS) || 0,
  framing: text(s.framing),
  visual: text(s.visual),
  dialogue: text(s.dialogue),
  onScreenText: text(s.onScreenText),
  audio: text(s.audio),
  notes: text(s.notes),
  edited: Boolean(s.edited),
});

function videoState(id: string) {
  const video = videoOf(id);
  const project = projectOf(video.projectId);
  const versions = q.all<StoryboardVersion>('SELECT * FROM storyboard_versions WHERE video_id = ? ORDER BY version DESC', id);
  const briefChangedAt = (project.brief as { changedAt?: string }).changedAt ?? null;
  return {
    video,
    directions: directionsOf(id),
    versions,
    exports: q.all('SELECT * FROM exports WHERE video_id = ? ORDER BY created_at DESC LIMIT 10', id),
    // Adopted inputs changed after this work was made → flag for review, keep everything.
    review: {
      briefChangedAt,
      directionStale: Boolean(briefChangedAt && video.approvedDirectionId && (q.byId<Direction>('directions', video.approvedDirectionId)?.approvedAt ?? '') < briefChangedAt),
      storyboardStale: Boolean(briefChangedAt && video.storyboard && video.storyboard.updatedAt < briefChangedAt),
    },
  };
}

function productionState(videoId: string) {
  const video = videoOf(videoId);
  const versions = q.all<StoryboardVersion>('SELECT * FROM storyboard_versions WHERE video_id = ? ORDER BY version DESC', videoId);
  const t = tools();
  return {
    video,
    versions,
    assets: eligibleAssets(video.projectId),
    generations: q.all<Generation>('SELECT * FROM generations WHERE video_id = ? ORDER BY created_at DESC', videoId),
    drafts: q.all<Draft>('SELECT * FROM drafts WHERE video_id = ? ORDER BY version DESC', videoId),
    capabilities: {
      render: Boolean(t.ffmpeg && t.ffprobe),
      burnText: t.drawtext && Boolean(t.font),
      generation: providerName() === 'mock' ? 'demo' : higgsfieldConfig().ready ? 'higgsfield' : 'not_connected',
      generationModel: higgsfieldConfig().model,
      planner: providerName() === 'none' ? 'rules' : providerName(),
    },
  };
}

export function workRoutes(r: Router) {
  // ---------- Analysis ----------
  r.get('/projects/:id/analyses', (req, res) => {
    projectOf(req.params.id);
    const all = q.all<Analysis>('SELECT * FROM analyses WHERE project_id = ? ORDER BY created_at DESC LIMIT 20', req.params.id);
    // Citations to permanently removed sources are flagged, never re-pointed at another file.
    const alive = new Map(q.all<Resource>(`SELECT ${resourceCols} FROM resources WHERE project_id = ?`, req.params.id).map((x) => [x.id, x]));
    res.json({
      current: currentAnalysis(req.params.id) ?? null,
      history: all.map(({ id, status, error, createdAt, resourceIds, instruction }) => ({ id, status, error, createdAt, resourceIds, instruction })),
      sources: Object.fromEntries([...alive.values()].map((x) => [x.id, { name: x.name, trashed: Boolean(x.trashedAt) }])),
    });
  });

  r.get('/analyses/:id', (req, res) => res.json(must(q.byId<Analysis>('analyses', req.params.id), 'Analysis')));

  r.post('/projects/:id/analyses', (req, res) => {
    const { resourceIds, instruction } = req.body as { resourceIds?: string[]; instruction?: string };
    const ids = resourceIds?.length ? resourceIds : q.all<Resource>(`SELECT ${resourceCols} FROM resources WHERE project_id = ? AND selected = 1 AND trashed_at IS NULL`, req.params.id).map((x) => x.id);
    res.status(202).json(startAnalysis(req.params.id, ids, text(instruction, 600)));
  });

  // ---------- Plan: series & videos ----------
  const planState = (projectId: string) => ({
    series: q.all<Series>('SELECT * FROM series WHERE project_id = ? AND trashed_at IS NULL ORDER BY created_at', projectId),
    videos: q.all<Video>('SELECT * FROM videos WHERE project_id = ? AND trashed_at IS NULL ORDER BY created_at', projectId).map((v) => ({
      ...v,
      storyboard: undefined,
      hasStoryboard: Boolean(v.storyboard),
      directionCount: q.get<{ n: number }>('SELECT COUNT(*) n FROM directions WHERE video_id = ? AND archived = 0', v.id)!.n,
      savedVersions: q.get<{ n: number }>('SELECT COUNT(*) n FROM storyboard_versions WHERE video_id = ?', v.id)!.n,
    })),
  });

  r.get('/projects/:id/plan', (req, res) => {
    projectOf(req.params.id);
    res.json(planState(req.params.id));
  });

  r.post('/projects/:id/topics/suggest', (req, res) => {
    const { instruction, count, seriesId } = req.body as { instruction?: string; count?: number; seriesId?: string };
    res.status(202).json({ job: suggestTopics(req.params.id, { instruction: text(instruction, 600), count: Number(count) || 3, seriesId }) });
  });

  r.post('/projects/:id/videos', (req, res) => {
    const project = projectOf(req.params.id);
    const items = (Array.isArray((req.body as { items?: unknown }).items) ? (req.body as { items: { title?: string; topic?: string }[] }).items : [req.body]) as { title?: string; topic?: string }[];
    const seriesId = (req.body as { seriesId?: string | null }).seriesId ?? null;
    if (seriesId) must(q.byId<Series>('series', seriesId), 'Series');
    const created = items.map((item) => {
      const video = { id: newId('vid'), projectId: project.id, seriesId, title: text(item.title, 160) || 'Untitled video', topic: text(item.topic, 800), approvedDirectionId: null, storyboard: null, storyboardDirty: false, createdAt: now(), updatedAt: now(), trashedAt: null };
      q.insert('videos', video);
      return video;
    });
    touchProject(project.id);
    res.status(201).json({ created, ...planState(project.id) });
  });

  r.patch('/videos/:id', (req, res) => {
    const video = videoOf(req.params.id);
    const { title, topic, seriesId } = req.body as { title?: string; topic?: string; seriesId?: string | null };
    if (title !== undefined && !title.trim()) throw new HttpError(400, 'A video needs a title.');
    if (seriesId) must(q.byId<Series>('series', seriesId), 'Series');
    q.update('videos', video.id, { title: title?.trim(), topic, ...(seriesId !== undefined ? { seriesId } : {}), updatedAt: now() });
    res.json(planState(video.projectId));
  });

  r.post('/projects/:id/series', (req, res) => {
    const project = projectOf(req.params.id);
    const { name, premise } = req.body as { name?: string; premise?: string };
    if (!name?.trim()) throw new HttpError(400, 'A series needs a name.');
    q.insert('series', { id: newId('ser'), projectId: project.id, name: name.trim(), premise: text(premise, 800), createdAt: now(), trashedAt: null });
    res.status(201).json(planState(project.id));
  });

  r.patch('/series/:id', (req, res) => {
    const series = must(q.byId<Series>('series', req.params.id), 'Series');
    const { name, premise } = req.body as { name?: string; premise?: string };
    if (name !== undefined && !name.trim()) throw new HttpError(400, 'A series needs a name.');
    q.update('series', series.id, { name: name?.trim(), premise });
    res.json(planState(series.projectId));
  });

  // ---------- Plan: one video ----------
  r.get('/videos/:id', (req, res) => res.json(videoState(req.params.id)));

  r.post('/videos/:id/directions/generate', (req, res) => {
    res.status(202).json({ job: generateDirections(req.params.id, text((req.body as { instruction?: string }).instruction, 800)) });
  });

  // A user's own direction — no AI needed.
  r.post('/videos/:id/directions', (req, res) => {
    addDirection(videoOf(req.params.id), cleanDirection(req.body as Partial<DirectionContent>), 'user');
    res.status(201).json(videoState(req.params.id));
  });

  // Editing creates a new version; an earlier approval stays attached to the version it was given to.
  r.patch('/directions/:id', (req, res) => {
    const d = must(q.byId<Direction>('directions', req.params.id), 'Direction');
    addDirection(videoOf(d.videoId), cleanDirection(req.body as Partial<DirectionContent>), 'user', d.lineageId);
    res.json(videoState(d.videoId));
  });

  r.post('/directions/:id/refine', (req, res) => {
    const d = must(q.byId<Direction>('directions', req.params.id), 'Direction');
    const instruction = text((req.body as { instruction?: string }).instruction, 800);
    if (!instruction) throw new HttpError(400, 'Say what should change.');
    res.status(202).json({ job: generateDirections(d.videoId, instruction, d.id) });
  });

  r.post('/directions/:id/approve', (req, res) => {
    const d = must(q.byId<Direction>('directions', req.params.id), 'Direction');
    q.update('directions', d.id, { approvedAt: now() });
    q.update('videos', d.videoId, { approvedDirectionId: d.id, updatedAt: now() });
    res.json(videoState(d.videoId));
  });

  r.post('/videos/:id/unapprove', (req, res) => {
    q.update('videos', videoOf(req.params.id).id, { approvedDirectionId: null, updatedAt: now() });
    res.json(videoState(req.params.id));
  });

  r.delete('/directions/:id', (req, res) => {
    const d = must(q.byId<Direction>('directions', req.params.id), 'Direction');
    const video = videoOf(d.videoId);
    if (video.approvedDirectionId === d.id) throw new HttpError(409, 'This is the approved direction.', 'Approve another version, or remove the approval first.');
    q.update('directions', d.id, { archived: true });
    res.json(videoState(d.videoId));
  });

  r.post('/videos/:id/storyboard/generate', (req, res) => {
    const b = req.body as { targetDurationS?: number; aspect?: Storyboard['aspect']; language?: string; instruction?: string; keepEdited?: boolean };
    const aspect = b.aspect && ['9:16', '16:9', '1:1'].includes(b.aspect) ? b.aspect : '9:16';
    res.status(202).json({
      job: generateStoryboard(req.params.id, { targetDurationS: Math.max(5, Math.min(600, Number(b.targetDurationS) || 30)), aspect, language: text(b.language, 40) || 'English', instruction: text(b.instruction, 800), keepEdited: b.keepEdited !== false }),
    });
  });

  // Start a storyboard by hand — AI generation is never mandatory.
  r.post('/videos/:id/storyboard/blank', (req, res) => {
    const video = videoOf(req.params.id);
    if (video.storyboard) throw new HttpError(409, 'This video already has a storyboard.');
    const storyboard: Storyboard = {
      brief: { intent: '', audience: '', format: '', constraints: '', assumptions: [] },
      shots: [{ id: 'S01', startS: 0, endS: 3, framing: '', visual: '', dialogue: '', onScreenText: '', audio: '', notes: '', edited: true }],
      mode: 'generic', aspect: '9:16', directionId: video.approvedDirectionId, updatedAt: now(),
    };
    q.update('videos', video.id, { storyboard, storyboardDirty: true, updatedAt: now() });
    res.status(201).json(videoState(video.id));
  });

  // Autosave of the working copy. `base` guards against overwriting a newer copy from another tab.
  r.put('/videos/:id/storyboard', (req, res) => {
    const video = videoOf(req.params.id);
    if (!video.storyboard) throw new HttpError(409, 'There is no storyboard yet.');
    const b = req.body as { brief?: Storyboard['brief']; shots?: Partial<Shot>[]; aspect?: Storyboard['aspect']; base?: string; renumber?: boolean };
    if (b.base && b.base !== video.storyboard.updatedAt)
      throw new HttpError(409, 'This storyboard was changed elsewhere since you opened it.', 'Reload to see the latest copy. Your unsaved change was not applied.');
    const shots = (b.shots ?? video.storyboard.shots).map(cleanShot);
    const storyboard: Storyboard = {
      ...video.storyboard,
      brief: b.brief
        ? { intent: text(b.brief.intent), audience: text(b.brief.audience), format: text(b.brief.format), constraints: text(b.brief.constraints), assumptions: (b.brief.assumptions ?? []).map((a) => text(a, 300)).filter(Boolean) }
        : video.storyboard.brief,
      shots: b.renumber ? normaliseShots(shots) : shots,
      aspect: b.aspect ?? video.storyboard.aspect,
      updatedAt: now(),
    };
    q.update('videos', video.id, { storyboard, storyboardDirty: true, updatedAt: now() });
    res.json(videoState(video.id));
  });

  r.post('/videos/:id/storyboard/versions', (req, res) => {
    saveVersion(videoOf(req.params.id), text((req.body as { label?: string }).label, 80));
    res.status(201).json(videoState(req.params.id));
  });

  r.post('/storyboard-versions/:id/restore', (req, res) => {
    const version = must(q.byId<StoryboardVersion>('storyboard_versions', req.params.id), 'Saved version');
    const video = videoOf(version.videoId);
    if (video.storyboard && video.storyboardDirty) saveVersion(video, 'Auto-saved before restoring an earlier version');
    q.update('videos', video.id, { storyboard: { ...version.storyboard, updatedAt: now() }, storyboardDirty: false, updatedAt: now() });
    res.json(videoState(video.id));
  });

  // CSV always comes from one immutable saved version, so the file matches what was saved.
  r.get('/storyboard-versions/:id/csv', (req, res) => {
    const version = must(q.byId<StoryboardVersion & { projectId: string }>('storyboard_versions', req.params.id), 'Saved version');
    const video = videoOf(version.videoId);
    const filename = `${video.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-') || 'storyboard'}-v${version.version}.csv`;
    q.insert('exports', { id: newId('exp'), projectId: version.projectId, videoId: video.id, storyboardVersionId: version.id, kind: 'csv', filename, createdAt: now() });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(storyboardCsv(version.storyboard));
  });

  // ---------- AI production ----------
  r.get('/videos/:id/production', (req, res) => res.json(productionState(req.params.id)));

  r.post('/videos/:id/generations', (req, res) => {
    const b = req.body as { storyboardVersionId: string; shotId: string; prompt: string; durationS?: number };
    res.status(202).json(startGeneration(req.params.id, { storyboardVersionId: b.storyboardVersionId, shotId: b.shotId, prompt: text(b.prompt, 1500), durationS: Number(b.durationS) || undefined }));
  });

  // Editing never triggers generation: it uses the eligible assets that already exist.
  r.post('/videos/:id/drafts', (req, res) => {
    const b = req.body as { storyboardVersionId: string; assetIds?: string[] };
    res.status(202).json(startDraft(req.params.id, { storyboardVersionId: b.storyboardVersionId, assetIds: b.assetIds }));
  });

  r.post('/drafts/:id/revise', (req, res) => {
    const draft = must(q.byId<Draft>('drafts', req.params.id), 'Draft');
    const instruction = text((req.body as { instruction?: string }).instruction, 600);
    if (!instruction) throw new HttpError(400, 'Describe the change you want.');
    if (!draft.edl) throw new HttpError(409, 'This draft has no edit plan to revise.', 'Assemble a new draft instead.');
    res.status(202).json(startDraft(draft.videoId, { storyboardVersionId: draft.storyboardVersionId, instruction, parentId: draft.id }));
  });

  // Deleting a draft removes the draft and its rendered file only — never the storyboard or source assets.
  r.delete('/drafts/:id', (req, res) => {
    const draft = must(q.byId<Draft>('drafts', req.params.id), 'Draft');
    if (draft.resourceId && q.byId('resources', draft.resourceId)) {
      const x = getResource(draft.resourceId);
      if (!x.trashedAt) q.run('UPDATE resources SET trashed_at = ? WHERE id = ?', now(), x.id);
      purgeItem('resource', x.id);
    }
    q.run('DELETE FROM drafts WHERE id = ?', draft.id);
    res.json(productionState(draft.videoId));
  });

  // ---------- Discovery ----------
  r.get('/discovery/capabilities', (_req, res) => res.json(capabilities()));
  r.get('/projects/:id/discovery', (req, res) => res.json({ runs: discoveryRuns(req.params.id), capabilities: capabilities() }));
  r.post('/projects/:id/discovery', (req, res) => {
    const b = req.body as { instruction?: string; region?: string; days?: number };
    res.status(202).json(startDiscovery(req.params.id, { instruction: text(b.instruction, 400), region: text(b.region, 2), days: Number(b.days) || 90 }));
  });
  r.post('/projects/:id/acquire', (req, res) => {
    const b = req.body as { url?: string; candidateId?: string };
    const url = b.candidateId ? candidateOf(b.candidateId).url : text(b.url, 600);
    res.status(202).json({ job: startAcquire(req.params.id, url, b.candidateId) });
  });
  r.post('/projects/:id/links', (req, res) => res.status(201).json(addLink(req.params.id, text((req.body as { url?: string }).url, 600))));
}
