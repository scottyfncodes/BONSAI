import { useEffect, useMemo, useState } from 'react';
import { closeSheet, finishLesson, navigate, openSheet, openTree, startLesson } from '../app/actions';
import { view } from '../app/bus';
import { type StudioState, useStore } from '../app/store';
import { LESSONS, MASTERY_REWARD, checkLesson, lessonDef, lessonKey, nextLesson } from '../game/lessons';
import type { TreeRecord } from '../game/model';
import { unlockDef } from '../game/unlocks';
import { SPECIES } from '../tree/species';
import { Seal, StyleArt } from './art';
import { IconChevron, IconCircleCheck } from './icons';

/** The nine styles on the Challenges page: a wall of ink drawings, sealed one by one. */
export function Apprenticeship() {
  const claimed = useStore((s) => s.profile.claimed);
  const trees = useStore((s) => s.trees);
  const sealed = LESSONS.filter((l) => claimed.includes(lessonKey(l.id))).length;
  const next = nextLesson(claimed);
  return (
    <section className="weekly" aria-labelledby="lessons-title" data-testid="lessons">
      <div className="lessons-head">
        <div>
          <h2 id="lessons-title">The apprenticeship</h2>
          <p>Nine classical styles, one tree for each. No marks and no clock.</p>
        </div>
        {sealed > 0 && (
          <span className="lessons-count" aria-label={`${sealed} of ${LESSONS.length} sealed`}>
            {sealed}/{LESSONS.length}
          </span>
        )}
      </div>
      <div className="lessons">
        {LESSONS.map((l) => {
          const done = claimed.includes(lessonKey(l.id));
          const going = !done && Object.values(trees).some((r) => r.lesson?.id === l.id && !r.lesson.done);
          return (
            <button
              key={l.id}
              className={`lesson${done ? ' done' : ''}${l === next ? ' next' : ''}`}
              onClick={() => openSheet({ kind: 'lessonIntro', lessonId: l.id })}
              aria-label={`${l.title}${done ? ', sealed' : going ? ', in progress' : ''}`}
              data-testid={`lesson-${l.id}`}
            >
              <StyleArt id={l.id} />
              <span>{l.title}</span>
              {done && <Seal size={24} className="lesson-seal" aria-hidden />}
              {going && <small>In progress</small>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function LessonIntro({ id }: { id: string }) {
  const l = lessonDef(id);
  const going = useStore((s) => s.order.map((x) => s.trees[x]!).find((r) => r.lesson?.id === id && !r.lesson.done));
  if (!l) return null;
  return (
    <>
      <div className="lesson-top">
        <StyleArt id={l.id} />
        <div>
          <div className="eyebrow">
            {l.kanji} · {l.romaji}
          </div>
          <h2>{l.title}</h2>
          <p className="hint">{SPECIES[l.species].name}</p>
        </div>
      </div>
      <p className="lead">{l.about}</p>
      <ol className="lesson-steps">
        {l.steps.map((s) => (
          <li key={s.label}>{s.label}</li>
        ))}
      </ol>
      {going && (
        <button className="btn primary wide" style={{ marginBottom: 8 }} onClick={() => openTree(going.id)} data-testid="continue-lesson">
          Continue
        </button>
      )}
      <button className={`btn wide${going ? '' : ' primary'}`} onClick={() => startLesson(l.id)} data-testid="begin-lesson">
        {going ? 'Start again with a fresh tree' : 'Begin'}
      </button>
    </>
  );
}

/** The bar above a lesson's tree: what is left to do, checked as you work. */
export function LessonHud({ record, st }: { record: TreeRecord; st: StudioState }) {
  const l = lessonDef(record.lesson!.id);
  const [yaw, setYaw] = useState(view.yaw);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let t = 0;
    const off = view.onChange(() => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setYaw(view.yaw), 250);
    });
    return () => {
      window.clearTimeout(t);
      off();
    };
  }, []);
  const steps = useMemo(() => (l ? checkLesson(l, record.work, yaw) : []), [l, record.work, yaw]);
  if (!l) return null;
  const left = steps.filter((s) => !s.met);
  return (
    <>
      <div className="hud" data-testid="lesson-hud">
        <button className="hud-main" onClick={() => setOpen(!open)} aria-expanded={open}>
          <div className="hud-title">
            {l.title} · {steps.length - left.length} of {steps.length}
          </div>
          <div className="hud-goal" role="status">
            {left.length ? left[0]!.step.label : 'That is the style. Put your seal to it'}
          </div>
        </button>
        <button className={`btn small${left.length ? '' : ' primary'}`} onClick={() => (left.length ? setOpen(!open) : finishLesson())} disabled={st.dragging} data-testid="lesson-button">
          {left.length ? (open ? 'Close' : 'How') : 'Seal it'}
        </button>
      </div>
      {open && (
        <div className="panel hud-detail" data-testid="lesson-detail">
          {steps.map(({ step, met }) => (
            <div key={step.label} className={`req ${met ? 'met' : 'todo'}`}>
              {met ? <IconCircleCheck /> : <span className="req-open" aria-hidden />}
              <span>
                {step.label}
                <span className="sr-only">{met ? ', done' : ', still to do'}</span>
                {!met && <small>{step.how}</small>}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function LessonDone({ id }: { id: string }) {
  const l = lessonDef(id);
  const claimed = useStore((s) => s.profile.claimed);
  if (!l) return null;
  const next = nextLesson(claimed, id);
  return (
    <div className="lesson-done" data-testid="lesson-done">
      <div className="lesson-plate">
        <StyleArt id={l.id} />
        <Seal size={54} className="stamp" />
      </div>
      <h2>{next ? `${l.title}, sealed` : 'The apprenticeship is complete'}</h2>
      <p className="lead">
        {next ? 'The tree is yours to keep. Take it further, or leave it as it is.' : `Nine styles, nine seals. The ${unlockDef(MASTERY_REWARD)!.name.toLowerCase()} is yours, and so is every tree you made on the way.`}
      </p>
      {next ? (
        <button className="btn primary wide" style={{ marginBottom: 8 }} onClick={() => openSheet({ kind: 'lessonIntro', lessonId: next.id })} data-testid="next-lesson">
          Next: {next.title} <IconChevron />
        </button>
      ) : (
        <button
          className="btn primary wide"
          style={{ marginBottom: 8 }}
          onClick={() => {
            closeSheet();
            navigate('challenges');
          }}
        >
          See all nine
        </button>
      )}
      <button className="btn wide" onClick={closeSheet}>
        Stay with this tree
      </button>
    </div>
  );
}
