import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announce, closeExhibition, toast } from '../app/actions';
import { type Entry, bowTo, marks, report, visitGallery } from '../app/gallery';
import { useStore, weeklyRecordOf } from '../app/store';
import { sound } from '../audio/sound';
import { HOUSE_COUNT, houseTree } from '../game/house';
import type { Workpiece } from '../game/model';
import { daysGrown, nameOf, weekOf } from '../game/weekly';
import type { Stage } from '../render/stage';
import { TreeViewport } from './TreeViewport';
import { IconArrow, IconBow, IconClose, IconFlag } from './icons';

interface Exhibit {
  key: string;
  title: string;
  by: 'you' | 'studio' | 'player';
  work: Workpiece;
  bows: number;
}

/** With fewer trees than this, the studio hangs its own beside them. */
const ENOUGH = 6;

export function Exhibition() {
  const week = useStore((s) => s.exhibition);
  return week === null ? null : <Hall key={week} week={week} />;
}

type Door = 'opening' | 'open' | 'closed' | 'unreachable';

function Hall({ week: first }: { week: number }) {
  const [week, setWeek] = useState(first);
  const [door, setDoor] = useState<Door>('opening');
  const [others, setOthers] = useState<Entry[]>([]);
  const [house, setHouse] = useState<Exhibit[]>([]);
  const [at, setAt] = useState(0);
  const [step, setStep] = useState<'' | 'next' | 'back'>('');
  const [mine, setMine] = useState(() => marks());
  const [asking, setAsking] = useState(false);
  const own = useStore((s) => weeklyRecordOf(s, week));
  const stage = useRef<Stage | null>(null);
  const onStage = useCallback((s: Stage | null) => {
    stage.current = s;
  }, []);

  useEffect(() => {
    let alive = true;
    setDoor('opening');
    setOthers([]);
    setHouse([]);
    setAt(0);
    void visitGallery(week)
      .then((v) => {
        if (!alive) return;
        setOthers(v.open ? v.entries : []);
        setDoor(v.open ? 'open' : 'closed');
        return v.open ? v.entries.length : 0;
      })
      .catch(() => {
        if (alive) setDoor('unreachable');
        return 0;
      })
      .then(async (count) => {
        if ((count ?? 0) >= ENOUGH) return;
        for (let i = 0; i < HOUSE_COUNT; i++) {
          // One at a time, so the hall never freezes while a tree is grown.
          await new Promise((r) => setTimeout(r, 60));
          if (!alive) return;
          const h = houseTree(week, i);
          setHouse((x) => [...x, { key: `studio-${i}`, title: nameOf(h.name), by: 'studio', work: h.work, bows: 0 }]);
        }
      });
    return () => {
      alive = false;
    };
  }, [week]);

  const hall = useMemo<Exhibit[]>(() => {
    const entry = own?.weekly?.entry;
    const ownBows = others.find((e) => e.id === entry)?.bows ?? 0;
    return [
      ...(own?.weekly?.shown ? [{ key: 'you', title: nameOf(own.weekly.shown), by: 'you' as const, work: own.work, bows: ownBows }] : []),
      ...others.filter((e) => e.id !== entry && !mine.reported.includes(e.id)).map((e) => ({ key: e.id, title: nameOf(e.name), by: 'player' as const, work: e.work, bows: e.bows })),
      ...house,
    ];
  }, [own, others, house, mine.reported]);

  const index = Math.min(at, Math.max(0, hall.length - 1));
  const now = hall[index];
  const key = now?.key;

  // Each tree is met from its front, at its own size.
  useEffect(() => {
    if (!key) return;
    const id = requestAnimationFrame(() => stage.current?.frameTree(true));
    return () => cancelAnimationFrame(id);
  }, [key]);

  const walk = useCallback(
    (by: 1 | -1) => {
      if (step || hall.length < 2) return;
      sound.tap();
      setAsking(false);
      setStep(by > 0 ? 'next' : 'back');
      window.setTimeout(() => {
        setAt((index + by + hall.length) % hall.length);
        setStep('');
      }, 190);
    },
    [step, hall.length, index],
  );

  useEffect(() => {
    if (now) announce(`${now.title}. Tree ${index + 1} of ${hall.length}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another tree comes into view
  }, [key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeExhibition();
      else if (e.key === 'ArrowRight') walk(1);
      else if (e.key === 'ArrowLeft') walk(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [walk]);

  const bowed = !!now && mine.bowed.includes(now.key);
  const bow = async () => {
    if (!now) return;
    const on = !bowed;
    const change = (by: number) => setOthers((x) => x.map((e) => (e.id === now.key ? { ...e, bows: Math.max(0, e.bows + by) } : e)));
    const set = (value: boolean) => setMine((m) => ({ ...m, bowed: value ? [...m.bowed, now.key] : m.bowed.filter((x) => x !== now.key) }));
    set(on);
    change(on ? 1 : -1);
    sound.tap();
    try {
      await bowTo(week, now.key, on);
    } catch (e) {
      set(!on);
      change(on ? -1 : 1);
      toast((e as Error).message, 'error');
    }
  };
  const flag = async () => {
    if (!now) return;
    setAsking(false);
    try {
      await report(week, now.key);
      setMine(marks());
      toast('Thank you. You won’t see that tree again.', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const current = weekOf();
  const years = now ? Math.round(daysGrown(now.work.tree.day) / 360) : 0;
  const worked = years === 0 ? 'First year' : `${years} year${years === 1 ? '' : 's'} of work`;
  const by = now?.by === 'you' ? 'Your tree' : now?.by === 'studio' ? 'From the studio' : null;
  const note =
    door === 'closed'
      ? 'The gallery opens to everyone soon. Until then, here is what the studio made of this tree.'
      : door === 'unreachable'
        ? 'The gallery can’t be reached right now. These are the studio’s own trees.'
        : door === 'open' && others.length === 0
          ? 'Nobody has shown this one yet. Yours could be the first.'
          : null;
  return (
    <div className="portrait hall" role="dialog" aria-modal="true" aria-label="Gallery of the week" data-testid="exhibition" data-door={door} data-count={hall.length}>
      {now ? (
        <div className={`hall-view ${step}`}>
          <TreeViewport work={now.work} interactive={false} onStage={onStage} framing={{ center: 0.45, fill: 0.5 }} />
        </div>
      ) : (
        <div className="splash">Opening the gallery</div>
      )}
      <div className="portrait-top">
        <div className="segmented" role="group" aria-label="Week">
          <button aria-pressed={week === current} onClick={() => setWeek(current)}>
            This week
          </button>
          <button aria-pressed={week === current - 1} onClick={() => setWeek(current - 1)}>
            Last week
          </button>
        </div>
        <button className="icon-btn" onClick={closeExhibition} aria-label="Leave the gallery" autoFocus>
          <IconClose />
        </button>
      </div>
      <div className="hall-foot">
        {note && <p className="hall-note">{note}</p>}
        {now && (
          <div className="hall-plate">
            <button className="icon-btn plain" onClick={() => walk(-1)} aria-label="Previous tree" disabled={hall.length < 2}>
              <IconArrow dir="left" />
            </button>
            <div className={`hall-title ${step}`} data-testid="hall-title">
              <h2>{now.title}</h2>
              <p>
                {by && `${by} · `}
                {worked} · {index + 1} of {hall.length}
              </p>
            </div>
            <button className="icon-btn plain" onClick={() => walk(1)} aria-label="Next tree" disabled={hall.length < 2}>
              <IconArrow dir="right" />
            </button>
          </div>
        )}
        {now?.by === 'player' && (
          <div className="row" style={{ justifyContent: 'center' }}>
            {asking ? (
              <>
                <button className="btn" onClick={() => setAsking(false)}>
                  Keep it
                </button>
                <button className="btn danger" onClick={() => void flag()} data-testid="confirm-report">
                  Report this tree
                </button>
              </>
            ) : (
              <>
                <button className="btn bow" aria-pressed={bowed} onClick={() => void bow()} data-testid="bow">
                  <IconBow /> {bowed ? 'Bowed' : 'Bow'}
                  {now.bows > 0 && <span className="count">{now.bows}</span>}
                </button>
                <button className="icon-btn" onClick={() => setAsking(true)} aria-label="Report this tree">
                  <IconFlag />
                </button>
              </>
            )}
          </div>
        )}
        {now?.by === 'you' && <p className="hall-note">{now.bows ? `${now.bows} ${now.bows === 1 ? 'person has' : 'people have'} bowed to your tree` : 'On show for everyone'}</p>}
      </div>
    </div>
  );
}
