'use client';
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, RectangleHorizontal, Square } from 'lucide-react';
import { LIMITS } from '@/lib/room/types';
import { TEMPLATES } from '@/lib/room/templates';
import { Squiggle } from '../brand';
import { Picture } from '../picture';

export interface Choice {
  template: string;
  w: number;
  d: number;
  h: number;
}
const FOOT = 0.3048;
const round = (v: number) => Math.round(v * 20) / 20;

/** A labelled slider with a box to type into, in metres or feet. */
export function Length({
  label,
  value,
  min,
  max,
  feet,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  feet: boolean;
  onChange: (m: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const k = feet ? FOOT : 1;
  const shown = (value / k).toFixed(feet ? 1 : 2);
  const commit = () => {
    const v = Number(typed);
    if (typed && Number.isFinite(v))
      onChange(Math.min(max, Math.max(min, Math.round(v * k * 100) / 100)));
    setTyped(null);
  };
  return (
    <div className="length-row">
      <label>
        <span>{label}</span>
        <input
          type="range"
          min={min}
          max={max}
          step={0.05}
          value={value}
          onChange={(e) => onChange(round(Number(e.target.value)))}
          aria-valuetext={`${shown} ${feet ? 'feet' : 'metres'}`}
        />
      </label>
      <span className="length-box">
        <input
          inputMode="decimal"
          aria-label={`${label} in ${feet ? 'feet' : 'metres'}`}
          value={typed ?? shown}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        {feet ? 'ft' : 'm'}
      </span>
    </div>
  );
}

/** The room from above, to scale, with a double bed for comparison. */
function FloorPlan({ w, d, feet }: { w: number; d: number; feet: boolean }) {
  const s = 210 / Math.max(w, d);
  const [pw, pd] = [w * s, d * s];
  const [x, y] = [150 - pw / 2, 140 - pd / 2];
  const t = (m: number) => (feet ? `${(m / FOOT).toFixed(1)} ft` : `${m.toFixed(2)} m`);
  const bedFits = w >= 1.7 && d >= 2.1;
  return (
    <svg
      className="floor-plan"
      viewBox="0 0 300 290"
      role="img"
      aria-label={`Floor plan, ${t(w)} by ${t(d)}, ${(w * d).toFixed(1)} square metres`}
    >
      <defs>
        <pattern
          id="half-metre"
          width={s / 2}
          height={s / 2}
          patternUnits="userSpaceOnUse"
          x={x}
          y={y}
        >
          <path
            d={`M${s / 2} 0H0V${s / 2}`}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.14"
          />
        </pattern>
      </defs>
      <rect x={x} y={y} width={pw} height={pd} rx="3" className="plan-floor" />
      <rect x={x} y={y} width={pw} height={pd} rx="3" fill="url(#half-metre)" />
      {bedFits && (
        <g className="plan-bed" transform={`translate(${x + pw / 2 - 0.7 * s} ${y + 0.06 * s})`}>
          <rect width={1.4 * s} height={2 * s} rx={0.08 * s} />
          <rect x={0.12 * s} y={0.1 * s} width={0.52 * s} height={0.34 * s} rx={0.07 * s} />
          <rect x={0.76 * s} y={0.1 * s} width={0.52 * s} height={0.34 * s} rx={0.07 * s} />
          <path d={`M0 ${0.62 * s}H${1.4 * s}`} />
          {s > 34 && (
            <text x={0.7 * s} y={1.35 * s}>
              double bed
            </text>
          )}
        </g>
      )}
      <rect x={x} y={y} width={pw} height={pd} rx="3" className="plan-walls" />
      <text x="150" y={y + pd + 22}>
        {t(w)}
      </text>
      <text x={x - 12} y="140" transform={`rotate(-90 ${x - 12} 140)`}>
        {t(d)}
      </text>
    </svg>
  );
}

const PRESETS = [
  { name: 'Snug', w: 2.7, d: 3.3 },
  { name: 'Comfy', w: 3.6, d: 4.2 },
  { name: 'Roomy', w: 4.5, d: 5.4 },
];

/** First visit: shape, rough size, then a room to start from. */
export function RoomSetup({
  start,
  onDone,
  onCancel,
}: {
  start?: string;
  onDone: (c: Choice) => void;
  onCancel?: () => void;
}) {
  const [step, setStep] = useState(0);
  const [square, setSquare] = useState(true);
  const [w, setW] = useState(3.6);
  const [d, setD] = useState(3.6);
  const [h, setH] = useState(2.6);
  const [feet, setFeet] = useState(false);
  const [template, setTemplate] = useState(
    TEMPLATES.some((t) => t.id === start) ? start! : 'autumn',
  );
  // Fetch and warm up the 3D parts while they choose, so the door opens quickly.
  useEffect(() => {
    const id = setTimeout(
      () => void import('@/lib/room/engine/engine').then((m) => m.warmPatterns()).catch(() => {}),
      600,
    );
    return () => clearTimeout(id);
  }, []);
  const pick = (sq: boolean) => {
    setSquare(sq);
    if (sq) setD(w);
    else if (Math.abs(w - d) < 0.05) setD(round(Math.min(LIMITS.side.max, w + 0.8)));
    setStep(1);
  };
  const steps = ['Shape', 'Size', 'Look'];
  return (
    <section className="room-setup" id="page-content">
      <header>
        <span className="eyebrow">YOUR OWN ROOM</span>
        <h1>
          {step === 0 && (
            <>
              What shape is <span className="hl">your place?</span>
            </>
          )}
          {step === 1 && (
            <>
              Roughly <span className="hl">how big?</span>
            </>
          )}
          {step === 2 && (
            <>
              Pick a room to <span className="hl">start from.</span>
            </>
          )}
        </h1>
        <p>
          {step === 0 &&
            'We’ll build it in 3D, then you can try things from the shops in it at their real size.'}
          {step === 1 &&
            'A rough guess is fine. Pace it out if you don’t have a tape measure. You can change it later.'}
          {step === 2 &&
            'Every room is furnished to fit your size, with a few finds from Nook shops already in it.'}
        </p>
        <ol className="setup-steps">
          {steps.map((s, i) => (
            <li
              key={s}
              className={i === step ? 'now' : i < step ? 'done' : ''}
              aria-current={i === step ? 'step' : undefined}
            >
              <button type="button" disabled={i > step} onClick={() => setStep(i)}>
                {i < step ? <Check size={13} strokeWidth={3.4} /> : i + 1} <span>{s}</span>
              </button>
            </li>
          ))}
        </ol>
      </header>

      {step === 0 && (
        <div className="shape-tiles">
          <button
            type="button"
            className={square ? 'active' : ''}
            aria-pressed={square}
            onClick={() => pick(true)}
          >
            <Square size={86} strokeWidth={1.1} />
            <strong>Square</strong>
            <span>All four walls about the same.</span>
          </button>
          <button
            type="button"
            className={square ? '' : 'active'}
            aria-pressed={!square}
            onClick={() => pick(false)}
          >
            <RectangleHorizontal size={98} strokeWidth={1} />
            <strong>Rectangle</strong>
            <span>Longer one way than the other.</span>
          </button>
        </div>
      )}

      {step === 1 && (
        <div className="size-step">
          <FloorPlan w={w} d={d} feet={feet} />
          <div className="size-fields">
            <div className="chip-row" role="group" aria-label="Units">
              {['Metres', 'Feet'].map((u, i) => (
                <button
                  key={u}
                  type="button"
                  className={`chip ${feet === !!i ? 'active' : ''}`}
                  aria-pressed={feet === !!i}
                  onClick={() => setFeet(!!i)}
                >
                  {u}
                </button>
              ))}
            </div>
            {square ? (
              <Length
                label="Each wall"
                value={w}
                {...LIMITS.side}
                feet={feet}
                onChange={(v) => {
                  setW(v);
                  setD(v);
                }}
              />
            ) : (
              <>
                <Length label="Width" value={w} {...LIMITS.side} feet={feet} onChange={setW} />
                <Length label="Length" value={d} {...LIMITS.side} feet={feet} onChange={setD} />
              </>
            )}
            <Length label="Ceiling" value={h} {...LIMITS.height} feet={feet} onChange={setH} />
            <div className="preset-row">
              <span>Not sure?</span>
              {PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setW(square ? round((p.w + p.d) / 2) : p.w);
                    setD(square ? round((p.w + p.d) / 2) : p.d);
                  }}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="template-grid" role="radiogroup" aria-label="Starting room">
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={template === t.id}
              className={`template-tile ${template === t.id ? 'active' : ''}`}
              onClick={() => setTemplate(t.id)}
            >
              <Picture
                sizes="(max-width: 860px) 45vw, 300px"
                src={`/images/rooms/${t.id}.webp`}
                alt=""
                width={640}
                height={560}
                loading="lazy"
              />
              <strong>{t.name}</strong>
              <span>{t.blurb}</span>
            </button>
          ))}
        </div>
      )}

      <footer>
        {step > 0 ? (
          <button type="button" className="button outline" onClick={() => setStep(step - 1)}>
            <ArrowLeft size={16} /> Back
          </button>
        ) : onCancel ? (
          <button type="button" className="button outline" onClick={onCancel}>
            Keep my room
          </button>
        ) : (
          <Squiggle className="setup-squiggle" />
        )}
        {step < 2 ? (
          <button type="button" className="button primary big" onClick={() => setStep(step + 1)}>
            Next <ArrowRight size={17} />
          </button>
        ) : (
          <button
            type="button"
            className="button primary big"
            onClick={() => onDone({ template, w, d, h })}
          >
            Open the door <ArrowRight size={17} />
          </button>
        )}
      </footer>
    </section>
  );
}
