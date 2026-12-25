import { useEffect, useRef, useState } from 'react';
import {
  challengeRecords,
  closeSheet,
  deleteTree,
  exportCollection,
  hasUnlock,
  importCollection,
  navigate,
  newTree,
  openPortrait,
  openSheet,
  openFilm,
  openTree,
  plantHeirloom,
  renameTree,
  requestPersistentStorage,
  setStyleOverride,
  storageIsPersistent,
  startChallenge,
  unlockNames,
  updateSettings,
} from '../app/actions';
import { type Sheet, useStore } from '../app/store';
import { sound } from '../audio/sound';
import { STAR_THRESHOLDS, challengeDef, variantDef } from '../game/challenges';
import { guessSouthern, treeDayOf } from '../game/almanac';
import { STYLE_LABELS, type TreeStyle, styleOf } from '../game/model';
import { unlockDef } from '../game/unlocks';
import { PRESET_LABELS, type SaplingPreset } from '../tree/generate';
import { SPECIES, SPECIES_IDS, seasonOf } from '../tree/species';
import type { SpeciesId } from '../tree/types';
import { downloadBlob } from './Gallery';
import { IconCamera, IconFilm, IconDownload, IconLock, IconPencil, IconPlus, IconSettings, IconTrash, TreeMark } from './icons';
import { ShowTreeSheet } from './Weekly';
import { LessonDone, LessonIntro } from './Lessons';
import { JudgeCards, Verdicts } from './Judges';
import { MetricBar } from './Panels';

export function Sheets() {
  const sheet = useStore((s) => s.sheet);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sheet) return;
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('input, button');
    first?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSheet();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.({ preventScroll: true });
    };
  }, [sheet]);
  if (!sheet) return null;
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && closeSheet()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={SHEET_NAMES[sheet.kind]} ref={ref} data-testid={`sheet-${sheet.kind}`}>
        <div className="grabber" />
        <SheetBody sheet={sheet} />
      </div>
    </div>
  );
}

/** What a screen reader announces when each sheet opens. */
const SHEET_NAMES: Record<NonNullable<Sheet>['kind'], string> = {
  newTree: 'Start a tree',
  heirloom: 'Plant an heirloom',
  showTree: 'Show your tree',
  treeOptions: 'Tree options',
  rename: 'Rename tree',
  confirmDelete: 'Delete tree',
  challengeIntro: 'Challenge',
  challengeResult: 'Challenge result',
  lessonIntro: 'Lesson',
  lessonDone: 'Lesson finished',
  settings: 'Sound and settings',
};

function SheetBody({ sheet }: { sheet: NonNullable<Sheet> }) {
  switch (sheet.kind) {
    case 'newTree':
      return <NewTree />;
    case 'heirloom':
      return <PlantHeirloom />;
    case 'showTree':
      return <ShowTreeSheet id={sheet.treeId} />;
    case 'treeOptions':
      return <TreeOptions id={sheet.treeId} />;
    case 'rename':
      return <Rename id={sheet.treeId} />;
    case 'confirmDelete':
      return <ConfirmDelete id={sheet.treeId} />;
    case 'lessonIntro':
      return <LessonIntro id={sheet.lessonId} />;
    case 'lessonDone':
      return <LessonDone id={sheet.lessonId} />;
    case 'challengeIntro':
      return <ChallengeIntro challengeId={sheet.challengeId} variantId={sheet.variantId} />;
    case 'challengeResult':
      return <ChallengeResultView sheet={sheet} />;
    case 'settings':
      return <SettingsSheet />;
  }
}

const SPECIES_TINT: Record<SpeciesId, string> = { juniper: '#e5ead6', maple: '#f7ddd5', pine: '#dfe5dc', elm: '#f3ead0', plum: '#fae3e6', azalea: '#f9dbe6' };
const SPECIES_INK: Record<SpeciesId, string> = { juniper: '#5d7838', maple: '#cf472d', pine: '#3c5124', elm: '#9a7a22', plum: '#b5405a', azalea: '#cf4a7e' };

function SpeciesPicker({ species, onPick }: { species: SpeciesId; onPick: (id: SpeciesId) => void }) {
  return (
    <>
      {SPECIES_IDS.map((id) => {
        const sp = SPECIES[id];
        return (
          <button key={id} className="option" aria-pressed={species === id} onClick={() => onPick(id)} data-testid={`species-${id}`}>
            <span className="o-swatch" style={{ background: SPECIES_TINT[id], color: SPECIES_INK[id] }}>
              <TreeMark style={{ width: 30, height: 30 }} />
            </span>
            <span>
              <span className="o-name">{sp.name}</span> <span className="o-latin">{sp.latin}</span>
              <span className="o-desc" style={{ display: 'block' }}>
                {sp.blurb}
              </span>
              <span className="traits">
                {sp.traits.map((t) => (
                  <span key={t} className="trait">
                    {t}
                  </span>
                ))}
              </span>
            </span>
          </button>
        );
      })}
    </>
  );
}

function NewTree() {
  const [species, setSpecies] = useState<SpeciesId>('juniper');
  const [preset, setPreset] = useState<SaplingPreset>('nursery');
  const presets: { id: SaplingPreset; unlock?: string }[] = [
    { id: 'nursery' },
    { id: 'forest' },
    { id: 'rock' },
    { id: 'literati', unlock: 'sapling:literati' },
    { id: 'collected', unlock: 'sapling:collected' },
  ];
  return (
    <>
      <h2>Start a tree</h2>
      <p className="lead">Each species grows, bends and heals differently.</p>
      <SpeciesPicker species={species} onPick={setSpecies} />
      <div className="row" style={{ margin: '6px 0 16px' }} role="group" aria-label="Starting material">
        {presets.map((p) => {
          const locked = !hasUnlock(p.unlock);
          return (
            <button key={p.id} className="chip" aria-pressed={preset === p.id} disabled={locked} onClick={() => setPreset(p.id)} title={locked ? unlockDef(p.unlock!)?.description : undefined}>
              {locked && <IconLock />}
              {PRESET_LABELS[p.id]}
            </button>
          );
        })}
      </div>
      <button className="btn primary wide" onClick={() => newTree(species, preset)} data-testid="plant">
        <IconPlus /> Put it on the bench
      </button>
    </>
  );
}

function PlantHeirloom() {
  const [species, setSpecies] = useState<SpeciesId>('maple');
  const [name, setName] = useState('');
  const [southern, setSouthern] = useState(() => guessSouthern());
  const season = seasonOf(treeDayOf(new Date(), southern));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        plantHeirloom(species, name, southern);
      }}
    >
      <h2>Plant an heirloom</h2>
      <p className="lead">
        One tree, on the real calendar. A day here is a day there. It can’t be hurried and it can’t die, and it will never ask you to come back.
      </p>
      <SpeciesPicker species={species} onPick={setSpecies} />
      <input className="field" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Name" placeholder="Name it, or let it be named" />
      <div className="row" style={{ margin: '12px 0 16px' }} role="group" aria-label="Where you are">
        <button type="button" className="chip" aria-pressed={!southern} onClick={() => setSouthern(false)}>
          Northern half
        </button>
        <button type="button" className="chip" aria-pressed={southern} onClick={() => setSouthern(true)}>
          Southern half
        </button>
        <span className="hint" style={{ alignSelf: 'center' }}>
          It’s {season} outside
        </span>
      </div>
      <button type="submit" className="btn primary wide" data-testid="plant">
        <IconPlus /> Plant it today
      </button>
    </form>
  );
}

function TreeOptions({ id }: { id: string }) {
  const r = useStore((s) => s.trees[id]);
  const activeId = useStore((s) => s.activeId);
  const route = useStore((s) => s.route);
  if (!r) return null;
  const style = styleOf(r);
  return (
    <>
      <h2>{r.name}</h2>
      <p className="lead">
        {SPECIES[r.species].name} · {STYLE_LABELS[style]}
        {r.styleOverride ? '' : ' (detected)'}
      </p>
      {(activeId !== id || route !== 'studio') && (
        <button className="menu-item" onClick={() => openTree(id)}>
          <TreeMark style={{ width: 22, height: 22 }} /> Open in Studio
        </button>
      )}
      <button className="menu-item" onClick={() => openSheet({ kind: 'rename', treeId: id })}>
        <IconPencil /> Rename
      </button>
      <button className="menu-item" onClick={() => openPortrait(id)}>
        <IconCamera /> Portrait mode
      </button>
      <button className="menu-item" onClick={() => openFilm(id)}>
        <IconFilm /> Watch its life
      </button>
      <div className="menu-item" style={{ flexWrap: 'wrap', padding: '10px 4px', gap: 6 }}>
        <span style={{ width: '100%', fontSize: 13, color: 'var(--muted)' }}>Style</span>
        <button className="chip" aria-pressed={!r.styleOverride} onClick={() => setStyleOverride(id, null)}>
          Auto
        </button>
        {(Object.keys(STYLE_LABELS) as TreeStyle[]).map((s) => (
          <button key={s} className="chip" aria-pressed={r.styleOverride === s} onClick={() => setStyleOverride(id, s)}>
            {STYLE_LABELS[s]}
          </button>
        ))}
      </div>
      <button className="menu-item" onClick={() => openSheet({ kind: 'settings' })}>
        <IconSettings /> Sound &amp; settings
      </button>
      <button className="menu-item danger" onClick={() => openSheet({ kind: 'confirmDelete', treeId: id })}>
        <IconTrash /> Delete tree
      </button>
    </>
  );
}

function Rename({ id }: { id: string }) {
  const r = useStore((s) => s.trees[id]);
  const [name, setName] = useState(r?.name ?? '');
  if (!r) return null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        renameTree(id, name);
      }}
    >
      <h2>Name this tree</h2>
      <p className="lead">A good name is part of the presentation.</p>
      <input className="field" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Tree name" autoFocus />
      <div className="row" style={{ marginTop: 14 }}>
        <button type="button" className="btn grow" onClick={closeSheet}>
          Cancel
        </button>
        <button type="submit" className="btn primary grow" disabled={!name.trim()}>
          Save name
        </button>
      </div>
    </form>
  );
}

function ConfirmDelete({ id }: { id: string }) {
  const r = useStore((s) => s.trees[id]);
  if (!r) return null;
  return (
    <>
      <h2>Delete “{r.name}”?</h2>
      <p className="lead">This removes the tree and its edit history from this device. Portraits you saved stay in the Gallery.{r.heirloom ? ' A new heirloom would start again from its first day.' : ''}</p>
      <div className="row">
        <button className="btn grow" onClick={closeSheet}>
          Keep it
        </button>
        <button className="btn cut grow" onClick={() => deleteTree(id)} data-testid="confirm-delete">
          <IconTrash /> Delete
        </button>
      </div>
    </>
  );
}

function ChallengeIntro({ challengeId, variantId }: { challengeId: string; variantId: string }) {
  const def = challengeDef(challengeId);
  const v = variantDef(challengeId, variantId);
  if (!def || !v) return null;
  const existing = challengeRecords(challengeId, variantId);
  return (
    <>
      <div className="eyebrow">Challenge</div>
      <h2>
        {def.title} · {v.name}
      </h2>
      <p className="lead">{def.brief}</p>
      <ul style={{ paddingLeft: 18, margin: '0 0 14px', color: 'var(--ink-2)', fontSize: 14 }}>
        {def.tips.map((t) => (
          <li key={t} style={{ marginBottom: 4 }}>
            {t}
          </li>
        ))}
        {v.budget !== undefined && <li>Budget: {v.budget} moves.</li>}
        {v.maxPrimaries !== undefined && <li>Keep at most {v.maxPrimaries} primary branches.</li>}
        {v.maxCrossings !== undefined && <li>At most {v.maxCrossings} crossing branch visible from the front.</li>}
      </ul>
      <JudgeCards />
      {existing.length > 0 && (
        <button className="btn wide" style={{ marginBottom: 8 }} onClick={() => openTree(existing[0]!.id)}>
          Continue your attempt
        </button>
      )}
      <button className="btn primary wide" onClick={() => startChallenge(challengeId, variantId)} data-testid="begin-challenge">
        {existing.length ? 'Start a fresh attempt' : 'Begin'}
      </button>
    </>
  );
}

const HEADLINES = ['A promising start', 'A worthy tree', 'Beautifully done', 'A masterpiece'] as const;

function ChallengeResultView({ sheet }: { sheet: Extract<NonNullable<Sheet>, { kind: 'challengeResult' }> }) {
  const { result, unlocked } = sheet;
  const r = useStore((s) => s.trees[sheet.treeId]);
  const def = r?.challenge ? challengeDef(r.challenge.challengeId) : undefined;
  const next = STAR_THRESHOLDS.find((t) => t > result.score);
  return (
    <>
      <div className="eyebrow">{def?.title ?? 'Challenge'} · the judges</div>
      <Verdicts result={result} />
      <div className="reveal" style={{ animationDelay: '3.1s' }}>
        <h2>{HEADLINES[result.stars]}</h2>
        <p className="hint">{next ? `The next star is at ${next}.` : 'Three stars. There is nothing left to add, or take away.'} The panel will look again after a season.</p>
        {unlocked.length > 0 && (
          <div className="unlock-banner" role="status">
            <strong>Unlocked</strong>
            {unlockNames(unlocked).join(' · ')}
          </div>
        )}
        <details className="score-sheet">
          <summary>What they saw</summary>
          {result.metrics.map((m) => (
            <MetricBar key={m.id} m={m} />
          ))}
        </details>
        <div className="row">
          <button className="btn grow" onClick={closeSheet}>
            Back to the tree
          </button>
          <button className="btn primary grow" onClick={() => navigate('challenges')}>
            All challenges
          </button>
        </div>
      </div>
    </>
  );
}

function SettingsSheet() {
  const st = useStore((s) => s.profile.settings);
  const fileRef = useRef<HTMLInputElement>(null);
  const [persistent, setPersistent] = useState<boolean | null>(null);
  useEffect(() => {
    void storageIsPersistent().then(setPersistent);
  }, []);
  return (
    <>
      <h2>Sound &amp; settings</h2>
      <p className="lead">Sound respects your device’s silent switch where supported.</p>
      <div className="stack">
        <button className="chip" aria-pressed={!st.muted} onClick={() => updateSettings({ muted: !st.muted })}>
          Sound effects {st.muted ? 'off' : 'on'}
        </button>
        <div className="slider">
          <label htmlFor="vol">Volume</label>
          <input id="vol" type="range" min={0} max={1} step={0.05} value={st.volume} onChange={(e) => updateSettings({ volume: Number(e.target.value) })} />
          <output>{Math.round(st.volume * 100)}%</output>
        </div>
        <button className="chip" aria-pressed={st.ambient} onClick={() => updateSettings({ ambient: !st.ambient })}>
          Garden ambience {st.ambient ? 'on' : 'off'}
        </button>
        <button className="chip" aria-pressed={st.motion} onClick={() => updateSettings({ motion: !st.motion })}>
          Living motion {st.motion ? 'on' : 'off'} <span style={{ opacity: 0.6, fontWeight: 400 }}>(wind &amp; seasons)</span>
        </button>
        {sound.canVibrate && (
          <button className="chip" aria-pressed={st.haptics} onClick={() => updateSettings({ haptics: !st.haptics })}>
            Vibration {st.haptics ? 'on' : 'off'}
          </button>
        )}
      </div>

      <h3 className="section-title" style={{ fontSize: 18, margin: '22px 0 6px' }}>Your trees</h3>
      <p className="hint" style={{ margin: '0 0 10px' }}>
        Trees are saved on this device only.{' '}
        {persistent === true
          ? 'This browser has agreed to keep them.'
          : 'Browsers can clear website data – especially Safari when the site isn’t on your Home Screen – so keep a backup.'}
      </p>
      <div className="row">
        <button
          className="btn small"
          onClick={() => {
            const { filename, text } = exportCollection();
            downloadBlob(new Blob([text], { type: 'application/json' }), filename);
          }}
        >
          <IconDownload /> Back up collection
        </button>
        <button className="btn small" onClick={() => fileRef.current?.click()}>
          <IconPlus /> Restore backup
        </button>
        {persistent === false && (
          <button className="btn small ghost" onClick={() => void requestPersistentStorage().then(setPersistent)}>
            Ask to keep data
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) importCollection(await f.text());
          }}
        />
      </div>

      <details style={{ marginTop: 18 }}>
        <summary className="hint" style={{ cursor: 'pointer', fontWeight: 600 }}>
          Keyboard shortcuts
        </summary>
        <dl className="kv" style={{ marginTop: 8 }}>
          <dt>← → ↑ ↓</dt>
          <dd>Turn and tilt the tree</dd>
          <dt>+ / −, 0</dt>
          <dd>Zoom, reset view</dd>
          <dt>[ ] / P</dt>
          <dd>Previous / next branch, parent</dd>
          <dt>Delete</dt>
          <dd>Cut the selected branch (Shears)</dd>
          <dt>Esc</dt>
          <dd>Deselect / close</dd>
          <dt>1–7</dt>
          <dd>Choose a tool</dd>
          <dt>⌘Z / ⇧⌘Z</dt>
          <dd>Undo / redo</dd>
        </dl>
      </details>
      <button className="btn wide" style={{ marginTop: 16 }} onClick={closeSheet}>
        Done
      </button>
    </>
  );
}
