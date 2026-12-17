import type { Assistant } from '../lib/types.ts';
import { assistantTone } from '../lib/assistantLayout.ts';
import { cn } from '../lib/utils.ts';
import { AssistantIcon } from './AssistantIcon.tsx';

export type AssistantTileSize = 'xs' | 'sm' | 'md' | 'lg';

const ICON_SIZE: Record<AssistantTileSize, number> = { xs: 12, sm: 14, md: 19, lg: 22 };

/**
 * Cuadrado de puntas redondeadas con el color del asistente. El chat
 * general se representa con `assistant = null` y un tono crema con mensaje.
 */
export function AssistantTile({
  assistant,
  size = 'md',
  className,
}: {
  assistant?: Pick<Assistant, 'id' | 'name' | 'icon'> | null;
  size?: AssistantTileSize;
  className?: string;
}) {
  const tone = assistantTone(assistant);
  return (
    <span
      className={cn('as-tile', `as-tile-${size}`, `as-tone-${tone}`, className)}
      aria-hidden="true"
    >
      <AssistantIcon icon={assistant?.icon ?? 'message'} size={ICON_SIZE[size]} />
    </span>
  );
}
