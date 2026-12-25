import { useEffect } from 'react';
import { sound } from '../audio/sound';
import type { ChallengeResult } from '../game/challenges';
import { JUDGES, judgeDef } from '../game/judges';
import { IconStar } from './icons';

export function Stars({ n, size }: { n: number; size?: number }) {
  return (
    <span className="stars" aria-label={`${n} of 3 stars`}>
      {[1, 2, 3].map((i) => (
        <IconStar key={i} className={i <= n ? '' : 'off'} style={size ? { width: size, height: size } : undefined} />
      ))}
    </span>
  );
}

/** A judge's name seal. */
function JudgeSeal({ id, seal }: { id: string; seal: string }) {
  return (
    <span className={`judge-seal ${id}`} aria-hidden>
      {seal}
    </span>
  );
}

/** Who will be looking at your tree, and what each of them loves. */
export function JudgeCards() {
  return (
    <ul className="judges" aria-label="The judges">
      {JUDGES.map((j) => (
        <li key={j.id} className="judge">
          <JudgeSeal id={j.id} seal={j.seal} />
          <span>
            <strong>{j.name}</strong> <em>{j.school}</em>
            <small>{j.taste}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Seconds between one judge's mark and the next. */
const BEAT = 0.8;

/** The judges give their marks one after another, then the total. */
export function Verdicts({ result }: { result: ChallengeResult }) {
  const { verdicts, score, stars } = result;
  useEffect(() => {
    const quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const at = (beat: number, play: () => void) => window.setTimeout(play, quick ? 0 : (0.5 + beat * BEAT) * 1000);
    const timers = quick ? [] : verdicts.map((_, i) => at(i, () => sound.confirm()));
    timers.push(
      at(verdicts.length, () => {
        if (stars > 0) {
          sound.reward(stars);
          sound.haptic([12, 40, 12]);
        } else sound.confirm();
      }),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [verdicts, stars]);
  const turn = (i: number) => ({ animationDelay: `${0.4 + i * BEAT}s` });
  return (
    <>
      <ul className="judges verdicts">
        {verdicts.map((v, i) => {
          const j = judgeDef(v.judge);
          return (
            <li key={v.judge} className="judge reveal" style={turn(i)}>
              <JudgeSeal id={j.id} seal={j.seal} />
              <span>
                <strong>{j.name}</strong> <em>{j.school}</em>
                <small className="said">{v.comment}</small>
              </span>
              <b className="mark" data-testid={`mark-${v.judge}`}>
                {v.score}
              </b>
            </li>
          );
        })}
      </ul>
      <div className="result-score reveal" style={turn(verdicts.length)}>
        <span className="big" data-testid="result-score">
          {score}
        </span>
        <Stars n={stars} />
      </div>
    </>
  );
}
