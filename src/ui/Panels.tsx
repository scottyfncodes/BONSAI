import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  addStone,
  applyWireToSelected,
  beginDrag,
  carveSelected,
  commit,
  commitFrom,
  cutSelected,
  type DragToken,
  getCopperPreferred,
  grow,
  hasUnlock,
  nudgeSelected,
  openFilm,
  openPortrait,
  plantBeside,
  previewWork,
  rearrangeStones,
  rearrangeTrees,
  removeStone,
  removeWireFromSelected,
  repotTree,
  rockTree,
  selectBranch,
  selectNext,
  selectParent,
  setCare,
  setCopperPreferred,
  setPot,
  setTool,
  stripSelected,
  toggleSilhouette,
  toggleTurntable,
  unrockTree,
} from '../app/actions';
import { emitFx, view } from '../app/bus';
import { type StudioState, activeRecord, getState, useStore } from '../app/store';
import { microSeason, nextSeason } from '../game/almanac';
import { type HeirloomLink, branchLabel, type TreeRecord, type Workpiece } from '../game/model';
import { companions, goodForRoots, gripped, refit } from '../game/planting';
import { POT_COLORS, POT_SHAPES, STONE_KINDS } from '../game/pots';
import { type Metric, analyze } from '../game/scoring';
import { unlockDef } from '../game/unlocks';
import { rootBound } from '../tree/growth';
import { computeLayout } from '../tree/layout';
import { canStrip, canWire, holdFraction, normaliseCutT, previewPrune } from '../tree/ops';
import { SPECIES } from '../tree/species';
import type { Branch } from '../tree/types';
import {
  IconArrow,
  IconCamera,
  IconFilm,
  IconChevronDown,
  IconClose,
  IconGrow,
  IconLock,
  IconPlus,
  IconRotateLeft,
  IconRotateRight,
  IconShape,
  IconShears,
  IconSilhouette,
  IconTurntable,
  IconUp,
  IconView,
  IconWire,
  IconPot,
  IconSurface,
} from './icons';

const cm = (r: number) => `${(r * 2 * 10).toFixed(1)} cm`;

// ------------------------------------------------------------- prune

export function PrunePanel({ st }: { st: StudioState }) {
  const tree = st.history.present.tree;
  const b = st.selected ? tree.branches[st.selected] : undefined;
  if (!b) return <IdlePanel id="prune">Tap a branch to choose it. What the shears would take turns red first.</IdlePanel>;
  const t = normaliseCutT(tree, b.id, st.cutT);
  const preview = previewPrune(tree, b.id, st.cutT);
  const isBase = b.parentId === null && t === 0;
  const pct = Math.round(preview.foliageFraction * 100);
  const others = preview.removed.length - (t === 0 ? 1 : 0);
  return (
    <div className="panel" data-testid="panel-prune">
      <div className="panel-line">
        <div className="panel-main">
          <div className="panel-title">{t > 0 && !isBase ? `Shorten to ${Math.round(t * 100)}%` : branchLabel(tree, b)}</div>
          <div className="panel-sub">
            {isBase ? (
              'Drag the blades up to chop the top.'
            ) : (
              <>
                <strong className={pct > 35 ? 'warn-text' : undefined}>{pct}% of the foliage</strong>
                <br />
                {cm(b.radius)}
                {others > 0 ? ` · ${others} offshoot${others > 1 ? 's' : ''}` : ''}
              </>
            )}
          </div>
        </div>
        <button className="icon-btn plain" onClick={selectParent} disabled={!b.parentId} aria-label="Select parent branch">
          <IconUp />
        </button>
        <button className="icon-btn plain" onClick={() => selectBranch(null)} aria-label="Deselect branch">
          <IconClose />
        </button>
        <button className="btn cut" onClick={cutSelected} disabled={isBase} data-testid="cut-button">
          <IconShears /> Cut
        </button>
      </div>
      {SPECIES[tree.species].deadwood && !b.dead && <Deadwood st={st} b={b} />}
    </div>
  );
}

/** Bared wood: a branch becomes a jin, the trunk is carved with shari on the side you see. */
function Deadwood({ st, b }: { st: StudioState; b: Branch }) {
  const can = canStrip(st.history.present.tree, b.id);
  const trunk = b.kind === 'trunk';
  return (
    <div className="deadwood">
      <p className="hint">{!can.ok ? can.reason : trunk ? (b.shari ? 'Carve the bare wood wider.' : 'Carve silver deadwood into the side facing you.') : 'Or strip it to silver deadwood. It never grows back.'}</p>
      {can.ok && (
        <button className="btn small" onClick={trunk ? carveSelected : stripSelected} data-testid="strip-button">
          {trunk ? 'Carve shari' : 'Make jin'}
        </button>
      )}
    </div>
  );
}

/** One quiet line while no branch is chosen: the tree has the stage. */
function IdlePanel({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="panel idle" data-testid={`panel-${id}`}>
      <div className="panel-line">
        <p className="hint panel-main">{children}</p>
        <BranchStepper />
      </div>
    </div>
  );
}

function BranchStepper() {
  return (
    <div className="stepper">
      <button className="icon-btn plain" onClick={() => selectNext(-1)} aria-label="Select previous branch">
        <IconArrow dir="left" />
      </button>
      <button className="icon-btn plain" onClick={() => selectNext(1)} aria-label="Select next branch">
        <IconArrow dir="right" />
      </button>
    </div>
  );
}

// ------------------------------------------------------------- shape

export function ShapePanel({ st }: { st: StudioState }) {
  const tree = st.history.present.tree;
  const b = st.selected ? tree.branches[st.selected] : undefined;
  if (!b)
    return (
      <IdlePanel id="shape">
        Tap a branch, then drag the <strong>round handle</strong> to aim it and the <strong>diamond</strong> to curve it.
      </IdlePanel>
    );
  const hold = Math.round(holdFraction(tree, b) * 100);
  const wireCheck = canWire(b);
  return (
    <div className="panel" data-testid="panel-shape">
      <div className="panel-line">
        <div className="panel-main">
          <div className="panel-title">{branchLabel(tree, b)}</div>
          <div className="panel-sub">
            {b.dead ? (
              'Deadwood. It keeps this shape for good.'
            ) : st.resisting ? (
              <span className="warn-text">The wood resists. Wire it to go further.</span>
            ) : b.wire ? (
              `Wired: holds the full bend (${Math.round(b.wire.set * 100)}% set)`
            ) : (
              `${cm(b.radius)} · holds ${hold}% of a bend`
            )}
          </div>
        </div>
        {!b.wire && !b.dead && (
          <button className="btn small" onClick={applyWireToSelected} disabled={!wireCheck.ok} title={wireCheck.ok ? undefined : wireCheck.reason}>
            <IconWire /> Wire
          </button>
        )}
        <button className="icon-btn plain" onClick={() => selectBranch(null)} aria-label="Deselect branch">
          <IconClose />
        </button>
      </div>
      {!b.dead && <div className="nudges" role="group" aria-label="Nudge branch">
        <button className="chip" onClick={() => nudgeSelected('up')} aria-label="Raise branch">
          <IconArrow dir="up" />
        </button>
        <button className="chip" onClick={() => nudgeSelected('down')} aria-label="Lower branch">
          <IconArrow dir="down" />
        </button>
        <button className="chip" onClick={() => nudgeSelected('left')} aria-label="Swing branch left">
          <IconArrow dir="left" />
        </button>
        <button className="chip" onClick={() => nudgeSelected('right')} aria-label="Swing branch right">
          <IconArrow dir="right" />
        </button>
        <button className="chip" onClick={() => nudgeSelected('curve+')} aria-label="More curve">
          ⌒+
        </button>
        <button className="chip" onClick={() => nudgeSelected('curve-')} aria-label="Less curve">
          ⌒−
        </button>
      </div>}
    </div>
  );
}

// ------------------------------------------------------------- wire

export function WirePanel({ st }: { st: StudioState }) {
  const tree = st.history.present.tree;
  const b = st.selected ? tree.branches[st.selected] : undefined;
  const wired = Object.values(tree.branches).filter((x) => x.wire);
  const copperOk = hasUnlock('tool:copper');
  const [copper, setCopper] = useState(getCopperPreferred());
  const sp = SPECIES[tree.species];
  if (!b)
    return wired.length ? (
      <div className="panel idle" data-testid="panel-wire">
        <div className="panel-line">
          <p className="hint panel-main">
            {wired.length} branch{wired.length > 1 ? 'es' : ''} wired. Tap another to wire it.
          </p>
          <button className="btn small" onClick={() => selectBranch(wired[0]!.id)}>
            Show wired
          </button>
        </div>
      </div>
    ) : (
      <IdlePanel id="wire">Tap a branch to wire it. Wire holds a bend until the wood sets; left too long, it bites.</IdlePanel>
    );
  const check = canWire(b);
  const remaining = b.wire ? Math.max(0, Math.round(((1 - b.wire.set) * sp.growth.wireSetDays) / (b.wire.copper ? 1.5 : 1))) : 0;
  return (
    <div className="panel" data-testid="panel-wire">
      <div className="panel-line">
        <div className="panel-main">
          <div className="panel-title">{b.wire ? `${b.wire.copper ? 'Copper' : 'Aluminium'} wire` : branchLabel(tree, b)}</div>
          <div className="panel-sub">
            {b.wire ? (
              b.wire.bite > 0.05 ? (
                <span className="warn-text">Biting into the bark. Remove it now.</span>
              ) : b.wire.set < 1 ? (
                `${Math.round(b.wire.set * 100)}% set · about ${remaining} days to go`
              ) : (
                'Fully set · ready to remove'
              )
            ) : check.ok ? (
              `${cm(b.radius)} · will hold any bend`
            ) : (
              check.reason
            )}
          </div>
        </div>
        {!b.wire && copperOk && (
          <button
            className="chip"
            aria-pressed={copper}
            onClick={() => {
              setCopper(!copper);
              setCopperPreferred(!copper);
            }}
          >
            Copper
          </button>
        )}
        <button className="icon-btn plain" onClick={() => selectBranch(null)} aria-label="Deselect branch">
          <IconClose />
        </button>
        {b.wire ? (
          <button className="btn" onClick={removeWireFromSelected}>
            Remove
          </button>
        ) : (
          <button className="btn primary" onClick={applyWireToSelected} disabled={!check.ok} data-testid="apply-wire">
            <IconWire /> Wire
          </button>
        )}
      </div>
      {b.wire && (
        <div className="meter" style={{ marginTop: 8 }} aria-hidden>
          <i style={{ width: `${b.wire.set * 100}%`, background: b.wire.bite > 0.05 ? 'var(--vermilion)' : undefined }} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------- grow

const SPANS = [
  { days: 7, label: '1 week', id: 'grow-week' },
  { days: 30, label: '1 month', id: 'grow-month' },
  { days: 90, label: '1 season', id: 'grow-season' },
  { days: 360, label: '1 year', id: 'grow-year' },
];

function CareHead({ title, record, health }: { title: string; record: TreeRecord; health: number }) {
  const vig = Math.round(health * 100);
  const sunny = record.care.placement === 'sun';
  return (
    <div className="panel-line">
      <div className="panel-main">
        <div className="panel-title">{title}</div>
        <div className="vigour" role="meter" aria-label={`Vigour ${vig}%`} aria-valuenow={vig} aria-valuemin={0} aria-valuemax={100}>
          <span className="panel-sub">Vigour {vig}%</span>
          <span className="meter">
            <i style={{ width: `${vig}%`, background: vig < 50 ? 'var(--gold)' : undefined }} />
          </span>
        </div>
      </div>
      <button className="chip" aria-pressed={record.care.feed} onClick={() => setCare({ feed: !record.care.feed })}>
        Feed
      </button>
      <button className="chip" onClick={() => setCare({ placement: sunny ? 'partial' : 'sun' })} aria-label={sunny ? 'In full sun. Move to part shade' : 'In part shade. Move to full sun'}>
        {sunny ? 'Full sun' : 'Part shade'}
      </button>
    </div>
  );
}

export function GrowPanel({ st }: { st: StudioState }) {
  const record = useStore(activeRecord);
  if (!record) return null;
  return (
    <div className="panel" data-testid="panel-grow">
      <CareHead title="Let time pass" record={record} health={st.history.present.tree.health} />
      <div className="spans" role="group" aria-label="Grow for">
        {SPANS.map((x) => (
          <button key={x.days} className="btn small" onClick={() => void grow(x.days)} disabled={st.growing} data-testid={x.id}>
            {x.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The Heirloom has no buttons for time: only what day it is, by the old almanac. */
export function HeirloomPanel({ st, record, link }: { st: StudioState; record: TreeRecord; link: HeirloomLink }) {
  const now = new Date();
  const next = nextSeason(now, link.southern);
  return (
    <div className="panel" data-testid="panel-grow">
      <CareHead title="In its own time" record={record} health={st.history.present.tree.health} />
      <p className="almanac" data-testid="almanac">
        <q>{microSeason(now, link.southern)}</q>
        <span>
          {next.days === 1 ? `${next.season} begins tomorrow` : `${next.season} begins in ${next.days} days`}
        </span>
      </p>
    </div>
  );
}

// ------------------------------------------------------------- pot

/**
 * Range slider that previews live and records exactly one undo step,
 * measured from the state before the drag began.
 */
function LiveSlider(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format: (v: number) => string;
  /** Build the edited work from a starting point and a slider value. */
  build: (from: Workpiece, v: number) => Workpiece;
}) {
  const [v, setV] = useState(props.value);
  const drag = useRef<{ base: Workpiece; token: DragToken | null } | null>(null);
  useEffect(() => {
    if (!drag.current) setV(props.value);
  }, [props.value]);
  const finish = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const final = props.build(d.base, v);
    if (d.token) commitFrom(d.base, final, d.token);
  };
  return (
    <div className="slider">
      <label>{props.label}</label>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={v}
        aria-label={props.label}
        onChange={(e) => {
          const nv = Number(e.target.value);
          setV(nv);
          const d = drag.current;
          if (d) previewWork(props.build(d.base, nv), d.token ?? undefined);
          // Keyboard / click without a drag: one committed step per change.
          else commit(props.build(getState().studio!.history.present, nv));
        }}
        onPointerDown={() => {
          const base = getState().studio!.history.present;
          drag.current = { base, token: beginDrag() };
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onBlur={finish}
      />
      <output>{props.format(v)}</output>
    </div>
  );
}

const lockNote = (key?: string) => (key ? `Locked – ${unlockDef(key)?.description ?? 'earn it in Challenges'}` : undefined);

export function PotPanel({ st }: { st: StudioState }) {
  const work = st.history.present;
  const pot = work.pot;
  return (
    <div className="panel" data-testid="panel-pot">
      <div className="scroll-x" role="group" aria-label="Pot shape">
        {POT_SHAPES.map((s) => {
          const locked = !hasUnlock(s.unlock);
          return (
            <button key={s.id} className="chip" aria-pressed={pot.shape === s.id} disabled={locked} title={lockNote(locked ? s.unlock : undefined)} onClick={() => setPot({ shape: s.id })}>
              {locked && <IconLock />}
              {s.name}
            </button>
          );
        })}
      </div>
      <div className="scroll-x" style={{ margin: '6px -14px 2px', padding: '4px 14px' }} role="group" aria-label="Pot colour">
        {POT_COLORS.map((c) => {
          const locked = !hasUnlock(c.unlock);
          return (
            <button
              key={c.id}
              className="swatch"
              style={{ background: c.hex }}
              aria-pressed={pot.colorId === c.id}
              aria-label={`${c.name}${c.material === 'glazed' ? ' (glazed)' : ' (unglazed)'}${locked ? ' – locked' : ''}`}
              title={locked ? lockNote(c.unlock) : c.name}
              disabled={locked}
              onClick={() => setPot({ colorId: c.id })}
            >
              {locked && <IconLock />}
            </button>
          );
        })}
      </div>
      <LiveSlider
        label="Size"
        min={0.75}
        max={1.3}
        step={0.05}
        value={pot.size}
        format={(v) => `${Math.round(v * 100)}%`}
        build={(from, v) => {
          const pot = { ...from.pot, size: v };
          return { ...from, pot, tree: refit(from.tree, pot) };
        }}
      />
      <Planting st={st} />
    </div>
  );
}

/** Work at the roots. Challenge and weekly trees stand alone, so they can only be repotted. */
function Planting({ st }: { st: StudioState }) {
  const record = useStore(activeRecord);
  const { tree } = st.history.present;
  const alone = !record?.challenge && !record?.weekly;
  const others = companions(tree).length;
  const bound = rootBound(tree);
  const now = goodForRoots(tree.day);
  return (
      <div className="scroll-x planting" role="group" aria-label="Planting">
        <button className="chip" onClick={repotTree} data-testid="repot">
          Repot
          <small>{bound > 0 ? 'pot is full of roots' : now ? 'good season for it' : 'best in early spring'}</small>
        </button>
        {alone && !others && (
          <button className="chip" onClick={rockTree} data-testid="rock" disabled={gripped(tree)}>
            {!tree.rock ? 'Set on a rock' : gripped(tree) ? 'Grown onto its rock' : 'Another rock'}
          </button>
        )}
        {tree.rock && !gripped(tree) && (
          <button className="chip" onClick={unrockTree}>
            Lift off the rock
          </button>
        )}
        {alone && !tree.rock && (
          <button className="chip" onClick={plantBeside} data-testid="companion">
            <IconPlus /> Plant another beside it
          </button>
        )}
        {others > 0 && (
          <button className="chip" onClick={rearrangeTrees}>
            Rearrange
          </button>
        )}
      </div>
  );
}

// ------------------------------------------------------------- surface

export function SurfacePanel({ st }: { st: StudioState }) {
  const work = st.history.present;
  const s = work.surface;
  return (
    <div className="panel" data-testid="panel-surface">
      <LiveSlider
        label="Moss"
        min={0}
        max={1}
        step={0.05}
        value={s.moss}
        format={(v) => `${Math.round(v * 100)}%`}
        build={(from, v) => ({ ...from, surface: { ...from.surface, moss: v } })}
      />
      <div className="scroll-x" style={{ marginTop: 6 }} role="group" aria-label={`Stones, ${s.stones.length} of 5 placed`}>
        {STONE_KINDS.map((k) => {
          const locked = !hasUnlock(k.unlock);
          return (
            <button key={k.id} className="chip" disabled={locked || s.stones.length >= 5} onClick={() => addStone(k.id)} title={lockNote(locked ? k.unlock : undefined)}>
              {locked ? <IconLock /> : <IconPlus />} {k.name}
            </button>
          );
        })}
        {s.stones.length > 0 && (
          <button className="chip" onClick={rearrangeStones}>
            Rearrange
          </button>
        )}
        {s.stones.map((stone, i) => (
          <button key={stone.id} className="chip on" onClick={() => removeStone(stone.id)} aria-label={`Remove stone ${i + 1}`}>
            {STONE_KINDS.find((k) => k.id === stone.kind)?.name} <IconClose />
          </button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------- view / compose

function useYaw(): number {
  const [yaw, setYaw] = useState(view.yaw);
  useEffect(() => {
    let t = 0;
    return view.onChange(() => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setYaw(view.yaw), 220);
    });
  }, []);
  return yaw;
}

export function MetricBar({ m }: { m: Metric }) {
  const cls = m.score < 45 ? 'low' : m.score < 70 ? 'mid' : '';
  return (
    <div className="metric">
      <span className="metric-name">{m.label}</span>
      <span className="metric-score">{Math.round(m.score)}</span>
      <div className={`bar ${cls}`}>
        <i style={{ width: `${Math.max(3, m.score)}%` }} />
      </div>
      <span className="metric-note">{m.note}</span>
    </div>
  );
}

export function ViewPanel({ st, record }: { st: StudioState; record: TreeRecord }) {
  const work = st.history.present;
  const yaw = useYaw();
  const analysis = useMemo(() => analyze(work, yaw, computeLayout(work.tree)), [work, yaw]);
  const [open, setOpen] = useState(false);
  const shown = (['silhouette', 'space', 'structure', 'balance', 'fullness', 'ramification'] as const).map((k) => analysis.metrics[k]);
  const weakest = [...shown].sort((a, b) => a.score - b.score)[0]!;
  return (
    <div className="panel" data-testid="panel-view">
      <div className="panel-line looks">
        <button className="chip" aria-pressed={st.silhouette} onClick={toggleSilhouette}>
          <IconSilhouette /> Outline
        </button>
        <button className="chip" aria-pressed={st.turntable} onClick={toggleTurntable}>
          <IconTurntable /> Turn
        </button>
        <button className="icon-btn plain" onClick={() => emitFx({ type: 'orbit', yaw: -Math.PI / 4, pitch: 0 })} aria-label="Rotate left 45 degrees">
          <IconRotateLeft />
        </button>
        <button className="icon-btn plain" onClick={() => emitFx({ type: 'orbit', yaw: Math.PI / 4, pitch: 0 })} aria-label="Rotate right 45 degrees">
          <IconRotateRight />
        </button>
      </div>
      <div className="spans keepsakes">
        <button className="btn small" onClick={() => openPortrait(record.id)}>
          <IconCamera /> Portrait
        </button>
        <button className="btn small" onClick={() => openFilm(record.id)} data-testid="open-film">
          <IconFilm /> Life film
        </button>
      </div>
      {record.challenge ? (
        <p className="hint" style={{ margin: '8px 0 0' }}>
          The judges look from here. Turn the tree to choose its front.
        </p>
      ) : (
      <button className="critique" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{weakest.score < 70 ? weakest.note : 'Looking good from this side. Try another angle.'}</span>
        <IconChevronDown style={{ transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      )}
      {open && !record.challenge && (
        <div style={{ marginTop: 6 }}>
          {shown.map((m) => (
            <MetricBar key={m.id} m={m} />
          ))}
          <p className="hint" style={{ fontSize: 12, margin: '6px 0 0' }}>
            Judged from the side you’re looking at: the tree’s front.
          </p>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------- dock

const TOOLS = [
  { id: 'prune', label: 'Shears', Icon: IconShears },
  { id: 'shape', label: 'Shape', Icon: IconShape },
  { id: 'wire', label: 'Wire', Icon: IconWire },
  { id: 'grow', label: 'Grow', Icon: IconGrow },
  { id: 'pot', label: 'Pot', Icon: IconPot },
  { id: 'surface', label: 'Surface', Icon: IconSurface },
  { id: 'view', label: 'Look', Icon: IconView },
] as const;

export function ToolDock({ tool }: { tool: string }) {
  return (
    <nav className="dock" aria-label="Tools">
      {TOOLS.map(({ id, label, Icon }) => (
        <button key={id} className={`tool ${id}`} aria-pressed={tool === id} onClick={() => setTool(id)} data-testid={`tool-${id}`}>
          <Icon />
          {label}
        </button>
      ))}
    </nav>
  );
}
