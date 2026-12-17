import type { AssistantLayout } from '../lib/types.ts';
import { ASSISTANT_LAYOUT_OPTIONS } from '../lib/assistantLayout.ts';
import { cn } from '../lib/utils.ts';

interface Props {
  value: AssistantLayout;
  onChange: (layout: AssistantLayout) => void;
  disabled?: boolean;
}

const GRADIENTS = [
  'linear-gradient(145deg,#f2a55f,#c7572b)',
  'linear-gradient(145deg,#f4c56f,#c9882b)',
  'linear-gradient(145deg,#eb9a7d,#bd5838)',
  'linear-gradient(145deg,#e8a48e,#c26653)',
];

function Dot({ index = 0, className = '' }: { index?: number; className?: string }) {
  return (
    <span
      className={cn('block rounded-[4px]', className)}
      style={{ background: GRADIENTS[index % GRADIENTS.length] }}
    />
  );
}

function Lines({ count = 2, className = '' }: { count?: number; className?: string }) {
  return (
    <span className={cn('flex flex-col gap-1', className)}>
      {Array.from({ length: count }).map((_, i) => (
        <span
          key={i}
          className="block h-[3px] rounded-full bg-[#e3d1bd]"
          style={{ width: i === count - 1 ? '58%' : '82%' }}
        />
      ))}
    </span>
  );
}

function Preview({ layout }: { layout: AssistantLayout }) {
  const frame =
    'relative h-[74px] w-full overflow-hidden rounded-[10px] border border-[#ecd9c5] bg-[#fff8ef] text-[6px]';

  if (layout === 'sidebar') {
    return (
      <div className={cn(frame, 'flex')}>
        <div className="flex w-[34%] flex-col gap-1 border-r border-[#ecd9c5] bg-[#f7efe4] p-1.5">
          <span className="h-[5px] w-[70%] rounded-full bg-[#d8c2aa]" />
          <div className="mt-0.5 grid grid-cols-2 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={cn(
                  'flex h-[19px] items-center justify-center rounded-[5px] border bg-[#fffaf3]',
                  i === 0 ? 'border-[#cf7b52]' : 'border-[#ecd9c5]',
                )}
              >
                <Dot index={i} className="h-[8px] w-[8px]" />
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-1 flex-col justify-center gap-1.5 p-2">
          <Lines count={2} />
          <span className="mt-1 h-[11px] w-[75%] rounded-[4px] border border-[#ecd9c5] bg-white" />
        </div>
      </div>
    );
  }

  if (layout === 'rail') {
    return (
      <div className={cn(frame, 'flex')}>
        <div className="flex w-[20%] flex-col items-center gap-1 border-r border-[#ecd9c5] bg-[#f2e6d6] py-1.5">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={cn(
                'grid h-[13px] w-[13px] place-items-center rounded-[5px] bg-[#fffaf3]',
                i === 0 && 'ring-1 ring-[#cf7b52]',
              )}
            >
              <Dot index={i} className="h-[8px] w-[8px]" />
            </span>
          ))}
        </div>
        <div className="flex flex-1 items-center justify-center p-2">
          <Lines count={3} className="w-full" />
        </div>
      </div>
    );
  }

  if (layout === 'welcome') {
    return (
      <div className={cn(frame, 'flex flex-col items-center justify-center gap-1 p-1.5')}>
        <span className="h-[4px] w-[34%] rounded-full bg-[#d8c2aa]" />
        <span className="h-[3px] w-[48%] rounded-full bg-[#ead8c5]" />
        <div className="mt-0.5 grid w-[82%] grid-cols-2 gap-1">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={cn(
                'flex items-center gap-1 rounded-[5px] border bg-[#fffdf9] p-1',
                i === 0 ? 'border-[#cf7b52]' : 'border-[#ecd9c5]',
              )}
            >
              <Dot index={i} className="h-[8px] w-[8px] shrink-0" />
              <span className="h-[3px] flex-1 rounded-full bg-[#ddc9b5]" />
            </span>
          ))}
        </div>
      </div>
    );
  }

  if (layout === 'dock') {
    return (
      <div className={cn(frame, 'flex flex-col')}>
        <div className="flex flex-1 flex-col justify-center gap-1.5 bg-[#fbf5ed] px-2">
          <Lines count={2} />
        </div>
        <div className="flex flex-col items-center pb-1.5">
          <span className="flex items-center gap-1 rounded-full border border-[#ecd5bf] bg-[#fffaf3] p-1 shadow-sm">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={cn(
                  'grid h-[12px] w-[12px] place-items-center rounded-[4px]',
                  i === 0 && 'bg-[#fff1e1] ring-1 ring-[#e5c6ab]',
                )}
              >
                <Dot index={i} className="h-[8px] w-[8px]" />
              </span>
            ))}
          </span>
        </div>
      </div>
    );
  }

  if (layout === 'command') {
    return (
      <div className={cn(frame, 'flex flex-col')}>
        <div className="flex h-[14px] items-center gap-1 border-b border-[#ecd9c5] bg-[#fffaf3] px-1.5">
          <span className="flex items-center gap-0.5 rounded-[3px] border border-[#e8d4be] bg-[#fffdf9] p-0.5">
            <Dot className="h-[6px] w-[6px]" />
            <span className="h-[3px] w-[14px] rounded-full bg-[#d8c2aa]" />
          </span>
        </div>
        <div className="flex flex-1 items-start justify-center bg-[#f1e7db] pt-1.5">
          <span className="flex w-[62%] flex-col gap-1 rounded-[6px] border border-[#ecd4bd] bg-[#fffbf5] p-1 shadow-sm">
            <span className="h-[6px] rounded-[3px] border border-[#ecd9c4] bg-white" />
            <span className="grid grid-cols-2 gap-1">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className="flex items-center gap-1 rounded-[3px] border border-[#f0e0cf] bg-white p-0.5"
                >
                  <Dot index={i} className="h-[6px] w-[6px]" />
                  <span className="h-[3px] flex-1 rounded-full bg-[#e3d1bd]" />
                </span>
              ))}
            </span>
          </span>
        </div>
      </div>
    );
  }

  if (layout === 'panel') {
    return (
      <div className={cn(frame, 'flex')}>
        <div className="flex flex-1 items-center justify-center p-2">
          <Lines count={3} className="w-full" />
        </div>
        <div className="flex w-[34%] flex-col gap-1 border-l border-[#ecd9c5] bg-[#fff6ea] p-1.5">
          <span className="h-[4px] w-[60%] rounded-full bg-[#d8c2aa]" />
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={cn(
                'flex items-center gap-1 rounded-[4px] border bg-white p-0.5',
                i === 0 ? 'border-[#cf7b52]' : 'border-[#ecd9c5]',
              )}
            >
              <Dot index={i} className="h-[7px] w-[7px] shrink-0" />
              <span className="h-[3px] flex-1 rounded-full bg-[#ddc9b5]" />
            </span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={cn(frame, 'flex flex-col')}>
      <div className="flex flex-1 items-center justify-center p-2">
        <Lines count={3} className="w-full" />
      </div>
      <div className="flex flex-col items-center gap-1 px-2 pb-1.5">
        <span className="flex items-center gap-1 rounded-[5px] border border-[#f0d4b8] bg-[#fbe6d1] p-[3px]">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={cn(
                'flex items-center gap-0.5 rounded-[3px] px-0.5 py-[1px]',
                i === 1 && 'bg-[#fffdf9] ring-1 ring-[#dca17c]',
              )}
            >
              <Dot index={i} className="h-[6px] w-[6px]" />
              <span className="h-[3px] w-[10px] rounded-full bg-[#d8c2aa]" />
            </span>
          ))}
        </span>
        <span className="h-[10px] w-[78%] rounded-[4px] border border-[#e9d4c0] bg-white" />
      </div>
    </div>
  );
}

/** Selector visual para que el administrador elija el estilo global de asistentes. */
export default function AssistantLayoutPicker({ value, onChange, disabled }: Props) {
  return (
    <div
      className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4"
      role="radiogroup"
      aria-label="Estilo de los asistentes"
    >
      {ASSISTANT_LAYOUT_OPTIONS.map((option) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(option.id)}
            title={option.description}
            className={cn(
              'flex flex-col gap-1.5 rounded-xl border p-2 text-left transition',
              selected
                ? 'border-[var(--as-accent)] bg-[var(--as-surface-2)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--as-accent)_20%,transparent)]'
                : 'border-line bg-surface hover:border-[var(--as-line-strong)] hover:bg-surface-2',
              disabled && 'cursor-not-allowed opacity-55',
            )}
          >
            <Preview layout={option.id} />
            <span className="flex items-center gap-1.5">
              <span
                className={cn(
                  'grid h-4 w-4 shrink-0 place-items-center rounded-full border text-[8px] font-bold',
                  selected
                    ? 'border-[var(--as-accent)] bg-[var(--as-accent)] text-white'
                    : 'border-line-strong text-faint',
                )}
              >
                {selected ? '✓' : option.number}
              </span>
              <span className="text-[11.5px] font-semibold leading-tight text-ink">
                {option.name}
              </span>
            </span>
            <span className="line-clamp-2 text-[10.5px] leading-snug text-muted">
              {option.description}
            </span>
          </button>
        );
      })}
    </div>
  );
}
