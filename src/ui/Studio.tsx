import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  cutSelected,
  emitResetCamera,
  openSheet,
  redo,
  selectBranch,
  selectNext,
  selectParent,
  setTool,
  skipOnboarding,
  storeThumbnail,
  submitChallenge,
  tendHeirloom,
  undo,
  updateSettings,
} from '../app/actions';
import { clock, emitFx, view } from '../app/bus';
import { type StudioState, activeRecord, getState, useStore } from '../app/store';
import { sound } from '../audio/sound';
import { challengeDef, evaluateChallenge, movesUsed, restLeft, variantDef } from '../game/challenges';
import { weekOf } from '../game/weekly';
import { LessonHud } from './Lessons';
import { WeeklyHud } from './Weekly';
import { type TreeRecord, ageYears, whenLabel } from '../game/model';
import type { Stage } from '../render/stage';
import { SEASON_SCENERY } from '../render/scenery';
import { SEASON_KANJI, SPECIES, seasonOf } from '../tree/species';
import { JudgeCards } from './Judges';
import { IconChevronDown, IconCircleCheck, IconCircleX, IconMuted, IconRecenter, IconRedo, IconSound, IconUndo } from './icons';
import { GrowPanel, HeirloomPanel, PotPanel, PrunePanel, ShapePanel, SurfacePanel, ToolDock, ViewPanel, WirePanel } from './Panels';
import { TreeViewport } from './TreeViewport';

export function Studio() {
  const st = useStore((s) => s.studio);
  const record = useStore(activeRecord);
  const visible = useStore((s) => s.route === 'studio' && !s.portraitId && !s.filmId && s.exhibition === null);
  const stageRef = useRef<Stage | null>(null);
  const onStage = useCallback((s: Stage | null) => {
    stageRef.current = s;
  }, []);

  const rootRef = useRef<HTMLDivElement>(null);
  // Seasons passing get the whole screen; a week or a month plays above the open panel.
  const cinema = useSyncExternalStore(clock.onChange, () => clock.day !== null && clock.to - clock.from >= 90);

  useStudioKeys();
  useThumbnails(stageRef, record?.id ?? null, st);
  useOpenWindow(rootRef, stageRef, st?.tool ?? null, cinema);

  // The Heirloom catches up with the calendar whenever someone looks at it.
  const heirloom = !!record?.heirloom;
  const treeId = record?.id;
  useEffect(() => {
    if (!heirloom || !visible) return;
    const look = () => {
      if (!document.hidden) void tendHeirloom();
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [heirloom, treeId, visible]);

  if (!st || !record) {
    return (
      <div className="studio">
        <div className="empty" style={{ paddingTop: 120 }}>
          <h2>Your bench is empty</h2>
          <p>Start a sapling from the Collection to begin.</p>
        </div>
      </div>
    );
  }
  const work = st.history.present;
  return (
    <div className={`studio${cinema ? ' cinema' : ''}`} ref={rootRef}>
      <TreeViewport
        work={work}
        interactive
        selected={st.selected}
        tool={st.tool}
        cutT={st.cutT}
        silhouette={st.silhouette}
        turntable={st.turntable}
        dragging={st.dragging}
        active={visible}
        onStage={onStage}
      />
      <StudioHeader record={record} st={st} />
      {record.challenge ? <ChallengeHud record={record} st={st} /> : record.lesson && !record.lesson.done ? <LessonHud record={record} st={st} /> : record.weekly?.week === weekOf() ? <WeeklyHud record={record} day={work.tree.day} /> : !cinema && <Coach st={st} />}
      {cinema && <Passing record={record} />}
      <div className="studio-bottom" inert={cinema}>
        <div className="edit-row">
          <span className="spacer" />
          <button className="icon-btn" onClick={emitResetCamera} aria-label="Reset camera">
            <IconRecenter />
          </button>
        </div>
        {st.tool === 'prune' && <PrunePanel st={st} />}
        {st.tool === 'shape' && <ShapePanel st={st} />}
        {st.tool === 'wire' && <WirePanel st={st} />}
        {st.tool === 'grow' && (record.heirloom ? <HeirloomPanel st={st} record={record} link={record.heirloom} /> : <GrowPanel st={st} />)}
        {st.tool === 'pot' && <PotPanel st={st} />}
        {st.tool === 'surface' && <SurfacePanel st={st} />}
        {st.tool === 'view' && <ViewPanel st={st} record={record} />}
        <ToolDock tool={st.tool} />
      </div>
    </div>
  );
}

function StudioHeader({ record, st }: { record: TreeRecord; st: StudioState }) {
  const saveStatus = useStore((s) => s.saveStatus);
  const muted = useStore((s) => s.profile.settings.muted);
  const sp = SPECIES[record.species];
  return (
    <header className="studio-top">
      <button className="tree-title" onClick={() => openSheet({ kind: 'treeOptions', treeId: record.id })} aria-label={`${record.name} – tree options`}>
        <h1 className={record.name.length > 22 ? 'long' : undefined}>
          {record.name} <IconChevronDown style={{ width: 16, height: 16, verticalAlign: 'middle', opacity: 0.5 }} />
        </h1>
        <span className="meta">
          {sp.name.split(' ').pop()} · {record.heirloom ? '' : `${ageYears(record)} yrs · `}
          <Calendar record={record} day={st.history.present.tree.day} />
        </span>
      </button>
      <SaveBadge status={saveStatus} />
      <div className="top-actions">
        <button className="icon-btn" onClick={undo} disabled={!st.history.past.length || st.dragging} aria-label="Undo" data-testid="undo">
          <IconUndo />
        </button>
        <button className="icon-btn" onClick={redo} disabled={!st.history.future.length || st.dragging} aria-label="Redo" data-testid="redo">
          <IconRedo />
        </button>
        <button
          className="icon-btn"
          onClick={() => {
            sound.unlock();
            updateSettings({ muted: !muted });
          }}
          aria-label={muted ? 'Turn sound on' : 'Mute sound'}
          aria-pressed={!muted}
        >
          {muted ? <IconMuted /> : <IconSound />}
        </button>
      </div>
    </header>
  );
}

/** The tree's date, turning over live while time passes. */
function Calendar({ record, day }: { record: TreeRecord; day: number }) {
  return <>{useSyncExternalStore(clock.onChange, () => whenLabel(record, clock.day ?? day, true))}</>;
}


/** Season title over the time-lapse, with a hairline showing how far along it is. */
function Passing({ record }: { record: TreeRecord }) {
  const label = useSyncExternalStore(clock.onChange, () => whenLabel(record, clock.day ?? clock.to));
  const season = useSyncExternalStore(clock.onChange, () => seasonOf(clock.day ?? clock.to));
  const lineRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const draw = () => {
      if (lineRef.current && clock.day !== null) lineRef.current.style.transform = `scaleX(${(clock.day - clock.from) / Math.max(1, clock.to - clock.from)})`;
    };
    draw();
    return clock.onChange(draw);
  }, []);
  const [name, year] = label.split(' · ');
  return (
    <div className={`passing ${season}`} data-testid="passing">
      <div className="passing-season" key={season}>
        <span className="passing-kanji" aria-hidden>
          {SEASON_KANJI[season]}
        </span>
        <span>
          <strong>{name}</strong>
          <small>{year}</small>
        </span>
      </div>
      <button className="btn small" onClick={() => emitFx({ type: 'skipGrowth' })}>
        Skip
      </button>
      <span className="passing-line">
        <i ref={lineRef} />
      </span>
    </div>
  );
}

function SaveBadge({ status }: { status: string }) {
  const error = useStore((s) => s.saveError);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    setVisible(true);
    if (status === 'saved') {
      const t = window.setTimeout(() => setVisible(false), 2200);
      return () => window.clearTimeout(t);
    }
  }, [status]);
  if (status === 'idle') return null;
  const label = status === 'saving' ? 'Saving' : status === 'error' ? 'Not saved' : 'Saved';
  return (
    <span className={`save-badge ${status}${visible || status !== 'saved' ? '' : ' at-rest'}`} role="status" title={error ?? undefined} data-testid="save-badge">
      <span className="dot" />
      {label}
    </span>
  );
}

// ------------------------------------------------------------- challenge HUD

function useLiveResult(record: TreeRecord) {
  const [yaw, setYaw] = useState(view.yaw);
  useEffect(() => {
    let t = 0;
    return view.onChange(() => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setYaw(view.yaw), 250);
    });
  }, []);
  return useMemo(() => {
    const def = record.challenge ? challengeDef(record.challenge.challengeId) : undefined;
    const v = record.challenge ? variantDef(record.challenge.challengeId, record.challenge.variantId) : undefined;
    if (!def || !v) return null;
    return { def, v, result: evaluateChallenge(record, def, v, yaw) };
  }, [record, yaw]);
}

function ChallengeHud({ record, st }: { record: TreeRecord; st: StudioState }) {
  const live = useLiveResult(record);
  const [open, setOpen] = useState(false);
  if (!live) return null;
  const { def, v, result } = live;
  const used = movesUsed(record);
  const missing = result.requirements.filter((q) => !q.met);
  const rest = restLeft(record);
  const submitted = record.challenge?.submitted;
  const goal = missing.length
    ? `To do: ${missing[0]!.label.toLowerCase()}`
    : rest > 0
      ? `Judged ${submitted!.score} · the panel returns in ${rest} days`
      : 'Meets the brief. Ready when you are';
  return (
    <>
      <div className="hud" data-testid="challenge-hud">
        <button className="hud-main" onClick={() => setOpen(!open)} aria-expanded={open}>
          <div className="hud-title">
            {def.title}
            {v.budget !== undefined ? ` · ${used}/${v.budget} moves` : ''}
          </div>
          <div className="hud-goal">{goal}</div>
        </button>
        <button
          className={`btn small${missing.length || rest > 0 ? '' : ' primary'}`}
          onClick={() => (missing.length || rest > 0 ? setOpen(!open) : submitChallenge())}
          disabled={st.dragging}
          data-testid="submit-challenge"
        >
          {missing.length || rest > 0 ? 'Brief' : 'Present'}
        </button>
      </div>
      {open && (
        <div className="panel hud-detail" data-testid="hud-detail">
          <p className="hint" style={{ margin: '0 0 8px' }}>
            {def.brief}
          </p>
          {result.requirements.map((q) => (
            <div key={q.label} className={`req ${q.met ? 'met' : 'unmet'}`}>
              {q.met ? <IconCircleCheck /> : <IconCircleX />}
              <span>
                {q.label}
                <small>{q.detail}</small>
              </span>
            </div>
          ))}
          <JudgeCards />
          <p className="hint" style={{ fontSize: 12.5, margin: '8px 0' }}>
            They look from the side you’re facing, and keep their marks to themselves until you present.
          </p>
          <button className="btn small" onClick={() => openSheet({ kind: 'challengeIntro', challengeId: def.id, variantId: v.id })}>
            Start again with a fresh tree
          </button>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------- onboarding coach

function Coach({ st }: { st: StudioState }) {
  const step = useStore((s) => s.profile.onboarding);
  if (step >= 99) return null;
  let text: string;
  if (step <= 1 && st.selected) text = 'Tap Cut. You can always undo.';
  else if (step === 0) text = 'Drag to turn. Tap a branch.';
  else if (step === 1) text = 'Tap a branch, then Cut.';
  else text = 'Now turn it. See the new outline.';
  if (st.tool !== 'prune') return null;
  return (
    <div className="coach" role="status" data-testid="coach">
      <span>{text}</span>
      <button onClick={skipOnboarding} aria-label="Skip tips">
        Skip
      </button>
    </div>
  );
}

// ------------------------------------------------------------- framing

/**
 * Tell the stage which part of the view is free of interface, so the tree is
 * framed between the header (or challenge bar) and the open tool panel.
 *
 * A tool's panel grows when a branch is chosen. The tallest height seen for
 * each tool is kept, so choosing a branch never moves the tree under a finger.
 */
/** Room a tool's panel takes once a branch is chosen (panel + dock), so the first tap doesn't move the tree either. */
const SELECTED_PANEL_FLOOR: Record<string, number> = { prune: 148, shape: 198, wire: 164 };

function useOpenWindow(rootRef: React.RefObject<HTMLDivElement | null>, stageRef: React.RefObject<Stage | null>, tool: string | null, cinema: boolean) {
  const tallest = useRef<{ size: string; byTool: Record<string, number> }>({ size: '', byTool: {} });
  const measure = useCallback(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    const bottom = root?.querySelector<HTMLElement>('.studio-bottom');
    const top = root?.querySelector<HTMLElement>('.studio-top');
    if (!root || !stage || !bottom || !top || !tool) return;
    // The challenge bar and the coach tip sit under the header.
    const banner = root.querySelector<HTMLElement>('.hud, .coach');
    const head = banner ? banner.offsetTop + banner.offsetHeight : top.offsetHeight;
    // On short landscape screens the panel, dock and season title sit beside the tree, not under it.
    if (matchMedia('(orientation: landscape) and (max-height: 500px)').matches) {
      stage.setOpenWindow(head + 8, root.clientHeight - (cinema ? 18 : 10));
      return;
    }
    if (cinema) {
      stage.setOpenWindow(head + 4, root.clientHeight - 108);
      return;
    }
    const size = `${root.clientWidth}x${root.clientHeight}`;
    if (tallest.current.size !== size) tallest.current = { size, byTool: {} };
    // Everything below the reset button: the panel and the tool dock.
    const row = bottom.querySelector<HTMLElement>('.edit-row');
    const covered = bottom.offsetHeight - (row ? row.offsetTop + row.offsetHeight : 0);
    document.documentElement.style.setProperty('--panel-top', `${Math.round(window.innerHeight - root.getBoundingClientRect().bottom + covered)}px`);
    const reserve = Math.max(covered, tallest.current.byTool[tool] ?? 0, SELECTED_PANEL_FLOOR[tool] ?? 0);
    tallest.current.byTool[tool] = reserve;
    // The reset button sits in the corner; the stand may slip beside it.
    stage.setOpenWindow(head + 8, root.clientHeight - reserve - 6);
  }, [rootRef, stageRef, tool, cinema]);

  // After every render: a branch was chosen, the coach tip left, a challenge began.
  useLayoutEffect(measure);

  // Between renders: the window was resized or rotated, or text wrapped differently.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    const bottom = root.querySelector('.studio-bottom');
    if (bottom) ro.observe(bottom);
    return () => ro.disconnect();
  }, [rootRef, measure]);
}

// ------------------------------------------------------------- keyboard

function useStudioKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = getState();
      if (s.route !== 'studio' || s.sheet || s.portraitId || s.filmId || s.exhibition !== null || !s.studio) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (mod) return;
      switch (e.key) {
        case 'ArrowLeft':
          emitFx({ type: 'orbit', yaw: -0.18, pitch: 0 });
          break;
        case 'ArrowRight':
          emitFx({ type: 'orbit', yaw: 0.18, pitch: 0 });
          break;
        case 'ArrowUp':
          emitFx({ type: 'orbit', yaw: 0, pitch: 0.08 });
          break;
        case 'ArrowDown':
          emitFx({ type: 'orbit', yaw: 0, pitch: -0.08 });
          break;
        case '+':
        case '=':
          emitFx({ type: 'zoom', factor: 0.88 });
          break;
        case '-':
          emitFx({ type: 'zoom', factor: 1.14 });
          break;
        case '0':
          emitResetCamera();
          break;
        case 'Escape':
          selectBranch(null);
          break;
        case ']':
          selectNext(1);
          break;
        case '[':
          selectNext(-1);
          break;
        case 'p':
          selectParent();
          break;
        case 'Delete':
        case 'Backspace':
          if (s.studio.tool === 'prune' && s.studio.selected) cutSelected();
          break;
        default: {
          const tools = ['prune', 'shape', 'wire', 'grow', 'pot', 'surface', 'view'] as const;
          const n = Number(e.key);
          if (n >= 1 && n <= tools.length) setTool(tools[n - 1]!);
          else return;
        }
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

// ------------------------------------------------------------- thumbnails

function useThumbnails(stageRef: React.RefObject<Stage | null>, id: string | null, st: StudioState | null) {
  const work = st?.history.present;
  const silhouette = st?.silhouette;
  const dragging = st?.dragging;
  useEffect(() => {
    if (!id || !work || silhouette || dragging) return;
    let live = true;
    const shoot = () => {
      const stage = stageRef.current;
      if (!live || !stage || getState().activeId !== id || getState().studio?.dragging) return;
      const tree = getState().studio?.history.present.tree;
      if (!tree) return;
      if (stage.lapsing) {
        // Photograph the tree it grew into, not a moment on the way.
        void stage.settled().then(shoot);
        return;
      }
      stage
        .thumbnail(SEASON_SCENERY[seasonOf(tree.day)])
        .then((url) => storeThumbnail(id, url))
        .catch(() => {
          /* thumbnails are best-effort */
        });
    };
    const t = window.setTimeout(shoot, 1800);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [stageRef, id, work, silhouette, dragging]);
}
