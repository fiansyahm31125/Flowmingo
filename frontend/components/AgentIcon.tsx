import {
  Blocks,
  Code2,
  MoreHorizontal,
  MousePointer2,
  Network,
  Rocket,
  Sparkles,
  Terminal,
  Wind,
} from 'lucide-react';
import type { AgentOption } from '../types/flowmingo';

export function AgentIcon({
  iconKey,
  className = 'w-5 h-5',
}: {
  iconKey: AgentOption['iconKey'];
  className?: string;
}) {
  switch (iconKey) {
    case 'rocket':
      return <Rocket className={className} aria-hidden="true" />;
    case 'terminal':
      return <Terminal className={className} aria-hidden="true" />;
    case 'cursor':
      return <MousePointer2 className={className} aria-hidden="true" />;
    case 'blocks':
      return <Blocks className={className} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={className} aria-hidden="true" />;
    case 'wind':
      return <Wind className={className} aria-hidden="true" />;
    case 'hub':
      return <Network className={className} aria-hidden="true" />;
    case 'integration':
      return <Code2 className={className} aria-hidden="true" />;
    case 'more':
    default:
      return <MoreHorizontal className={className} aria-hidden="true" />;
  }
}
