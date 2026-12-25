import { useState } from 'react';
import { closeSheet, openExhibition, openSheet, openTree, readThumb, showWeekly, startWeekly, takeDownWeekly } from '../app/actions';
import { useStore, weeklyRecord } from '../app/store';
import type { TreeRecord } from '../game/model';
import { type NamePick, nameOf, suggestNames, timeLeft, weekOf, weeklyDaysLeft, weeklyTree } from '../game/weekly';
import { SPECIES } from '../tree/species';
import { IconChevron } from './icons';

/** This week's tree, wherever it is mentioned. */
export function WeeklyCard() {
  const mine = useStore(weeklyRecord);
  useStore((s) => s.thumbs);
  const week = weekOf();
  const w = weeklyTree(week);
  const thumb = mine && readThumb(mine.id);
  return (
    <section className="weekly" aria-labelledby="weekly-title" data-testid="weekly">
      <div className="weekly-top">
        {thumb ? (
          <img src={thumb} alt="" />
        ) : (
          <span className="heirloom-seal" aria-hidden>
            週
          </span>
        )}
        <div>
          <div className="eyebrow">Tree of the week · {timeLeft(week)}</div>
          <h2 id="weekly-title">{SPECIES[w.species].name}</h2>
          <p>{w.character}. Everyone starts from this same tree.</p>
        </div>
      </div>
      <div className="row">
        <button className="btn grow" onClick={() => openExhibition(week)} data-testid="walk-gallery">
          Walk the gallery
        </button>
        <button className="btn primary grow" onClick={() => (mine ? openTree(mine.id) : startWeekly())} data-testid="weekly-start">
          {mine ? 'Continue' : 'Start'}
        </button>
      </div>
    </section>
  );
}

function growthLeft(days: number): string {
  if (days <= 0) return 'Fully grown. Shape it, then show it';
  const years = Math.floor(days / 360);
  const months = Math.floor((days % 360) / 30);
  const bits = [years && `${years} year${years > 1 ? 's' : ''}`, months && `${months} month${months > 1 ? 's' : ''}`].filter(Boolean);
  return `${bits.join(' ') || `${days} days`} left to grow`;
}

/** The bar above the week's tree on the bench. */
export function WeeklyHud({ record, day }: { record: TreeRecord; day: number }) {
  const { week, shown } = record.weekly!;
  return (
    <div className="hud" data-testid="weekly-hud">
      <button className="hud-main" onClick={() => openExhibition(week)}>
        <div className="hud-title">Tree of the week</div>
        <div className="hud-goal">{shown ? `On show as ${nameOf(shown)}` : growthLeft(weeklyDaysLeft(record.weekly, day))}</div>
      </button>
      <button className={`btn small${shown ? '' : ' primary'}`} onClick={() => openSheet({ kind: 'showTree', treeId: record.id })} data-testid="show-tree">
        {shown ? 'Update' : 'Show it'}
      </button>
    </div>
  );
}

export function ShowTreeSheet({ id }: { id: string }) {
  const r = useStore((s) => s.trees[id]);
  const shown = r?.weekly?.shown ?? null;
  const [options, setOptions] = useState<NamePick[]>(() => [...(shown ? [shown] : []), ...suggestNames(shown ? 3 : 4)]);
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  if (!r) return null;
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    await job();
    setBusy(false);
  };
  return (
    <>
      <h2>{shown ? 'Update your tree' : 'Show it in the gallery'}</h2>
      <p className="lead">Pick the name it goes by. That and the tree are all anyone will see.</p>
      <div className="names" role="radiogroup" aria-label="Name in the gallery">
        {options.map((n, i) => (
          <button key={nameOf(n)} type="button" role="radio" className="name-pick" aria-checked={pick === i} onClick={() => setPick(i)}>
            {nameOf(n)}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="btn small"
        onClick={() => {
          setOptions(suggestNames(4));
          setPick(0);
        }}
      >
        Other names
      </button>
      <div className="row" style={{ marginTop: 18 }}>
        {shown ? (
          <button className="btn grow" disabled={busy} onClick={() => void run(() => takeDownWeekly(id))}>
            Take it down
          </button>
        ) : (
          <button className="btn grow" onClick={closeSheet}>
            Not yet
          </button>
        )}
        <button className="btn primary grow" disabled={busy} onClick={() => void run(() => showWeekly(id, options[pick]!))} data-testid="confirm-show">
          {busy ? 'Hanging it…' : 'Show it'} {!busy && <IconChevron />}
        </button>
      </div>
    </>
  );
}
