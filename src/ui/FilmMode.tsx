import { useCallback, useEffect, useRef, useState } from 'react';
import { announce, closeFilm, toast } from '../app/actions';
import { readFilm } from '../app/recorder';
import { useStore } from '../app/store';
import { sound } from '../audio/sound';
import { ENDING, type Film, editFilm } from '../game/film';
import { type TreeRecord, STYLE_LABELS, ageYears, styleOf, whenLabel } from '../game/model';
import { FilmReel, type FilmTitles, canSaveFilm, saveFilm } from '../render/reel';
import { SPECIES } from '../tree/species';
import { downloadBlob, shareBlob, slug } from './Gallery';
import { IconClose, IconDownload, IconReplay, IconShare } from './icons';

export function FilmMode() {
  const r = useStore((s) => (s.filmId ? s.trees[s.filmId] : undefined));
  return r ? <Projector key={r.id} record={r} /> : null;
}

type Status = 'loading' | 'empty' | 'failed' | 'playing' | 'ended' | 'saving';

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** Full HD where the device keeps up; smaller where that would mean a long wait. */
const videoWidth = (msPerFrame: number) => (msPerFrame < 30 ? 1080 : msPerFrame < 80 ? 720 : 540);

function titlesFor(r: TreeRecord, film: Film): FilmTitles {
  const { cuts } = film.last;
  return {
    name: r.name,
    species: `${SPECIES[r.species].name} · ${STYLE_LABELS[styleOf(r)]}`,
    life: `${ageYears(r)} years old${cuts ? ` · ${plural(cuts, 'cut')}` : ''}`,
    when: (day) => whenLabel(r, day),
  };
}

function Projector({ record }: { record: TreeRecord }) {
  // The film shows the tree as it was when the film was opened.
  const [r] = useState(record);
  const screen = useRef<HTMLDivElement>(null);
  const reel = useRef<FilmReel | null>(null);
  const raf = useRef(0);
  /** Milliseconds this device takes to draw a frame, smoothed. */
  const cost = useRef(0);
  const saving = useRef<AbortController | null>(null);
  const [film, setFilm] = useState<Film | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [progress, setProgress] = useState(0);
  const [saved, setSaved] = useState<Blob | null>(null);
  const [canSave, setCanSave] = useState(false);

  const mount = useCallback((next: FilmReel) => {
    reel.current?.dispose();
    reel.current = next;
    screen.current?.replaceChildren(next.canvas);
  }, []);

  const play = useCallback((f: Film) => {
    cancelAnimationFrame(raf.current);
    reel.current?.rewind();
    setStatus('playing');
    sound.passage(f.seconds - ENDING, f.first.day, f.last.day);
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const at = reel.current;
      if (!at) return;
      // A slow device plays the film a little slower rather than skipping what happened.
      at.step(Math.min(0.12, (now - last) / 1000), () => sound.snip(0.15));
      cost.current += (performance.now() - now - cost.current) * 0.1;
      last = now;
      if (at.done) {
        setStatus('ended');
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const f = editFilm(await readFilm(r));
      if (!alive) return;
      if (!f) return setStatus('empty');
      const width = (screen.current?.clientWidth ?? 360) * Math.min(2, window.devicePixelRatio || 1);
      const next = await FilmReel.load(f, titlesFor(r, f), Math.min(1080, Math.round(width / 2) * 2));
      if (!alive) return next?.dispose();
      if (!next) return setStatus('failed');
      mount(next);
      setFilm(f);
      announce(`Playing the life of ${r.name}.`);
      play(f);
    })().catch(() => alive && setStatus('failed'));
    void canSaveFilm().then((ok) => alive && setCanSave(ok));
    return () => {
      alive = false;
      cancelAnimationFrame(raf.current);
      saving.current?.abort();
      sound.endPassage();
      reel.current?.dispose();
      reel.current = null;
    };
  }, [r, mount, play]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && closeFilm();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const save = async () => {
    if (!film) return;
    cancelAnimationFrame(raf.current);
    sound.endPassage();
    setStatus('saving');
    setProgress(0);
    const job = new AbortController();
    saving.current = job;
    try {
      const full = await FilmReel.load(film, titlesFor(r, film), videoWidth(cost.current));
      if (!full) throw new Error('No canvas');
      if (job.signal.aborted) return full.dispose();
      mount(full);
      setSaved(await saveFilm(full, film, setProgress, job.signal));
      announce('The film is ready.');
    } catch {
      if (!job.signal.aborted) toast('This film couldn’t be saved here. You can still watch it.', 'error');
    }
    if (!job.signal.aborted) setStatus('ended');
  };

  const file = `${slug(r.name)}-film.mp4`;
  const percent = Math.round(progress * 100);
  return (
    <div className="film" role="dialog" aria-modal="true" aria-label={`The life of ${r.name}`} data-testid="film" data-status={status}>
      <button className="icon-btn film-close" onClick={closeFilm} aria-label="Close film" autoFocus>
        <IconClose />
      </button>
      <div className="film-screen" ref={screen} role="img" aria-label={`${r.name}, from sapling to today`} />
      {status === 'empty' && (
        <div className="film-note">
          <h2>Its story starts with you</h2>
          <p>Make a cut or let a season pass, and it will be on film here.</p>
        </div>
      )}
      {status === 'failed' && (
        <div className="film-note">
          <h2>The film can’t play</h2>
          <p>This browser couldn’t draw it. Close other tabs and try again.</p>
        </div>
      )}
      <div className="film-controls">
        {status === 'saving' ? (
          <div className="film-progress" role="progressbar" aria-label="Making the film" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <span>Making your film</span>
            <span className="meter">
              <i style={{ width: `${percent}%` }} />
            </span>
          </div>
        ) : (
          film && (
            <>
              <button className="btn" onClick={() => play(film)}>
                <IconReplay /> Again
              </button>
              {saved ? (
                <>
                  <button className="btn" onClick={() => downloadBlob(saved, file)} data-testid="film-download">
                    <IconDownload /> Save
                  </button>
                  <button
                    className="btn primary"
                    onClick={async () => {
                      if (!(await shareBlob(saved, file, r.name))) downloadBlob(saved, file);
                    }}
                  >
                    <IconShare /> Share
                  </button>
                </>
              ) : (
                canSave && (
                  <button className="btn primary" onClick={() => void save()} data-testid="make-film">
                    <IconDownload /> Make a video
                  </button>
                )
              )}
            </>
          )
        )}
      </div>
    </div>
  );
}
