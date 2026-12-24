import { Bot } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { cn } from "./ui";

/** The brand's 30 bee poses (client/public/brand/beesness/bees/01.svg ... 30.svg), for our own animations only. */
const pose = (n: number) => `/brand/beesness/bees/${String(n).padStart(2, "0")}.svg`;

/** Wings beating: the two flight poses shown in turn. Marketing animation, not an agent's character. */
export function FlappingBee({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-block", className)} aria-hidden>
      <img src={pose(2)} alt="" className="bee-flap-a absolute inset-0 size-full" />
      <img src={pose(3)} alt="" className="bee-flap-b size-full" />
    </span>
  );
}

/**
 * An agent's picture: its own character when it has one, otherwise the brand bee (BEESNESS) or an
 * assistant icon (other brands). A working agent moves.
 */
export function AgentBee({ agent, working, className }: { agent: { id: string; avatar?: string }; working?: boolean; className?: string }) {
  const { brand } = useI18n();
  if (brand.key !== "beesness") return <Bot className={cn("text-brand-600", working && "bee-bob", className)} />;
  const src = agent.avatar && /^[a-z0-9-]+$/.test(agent.avatar) ? `/brand/beesness/agents/${agent.avatar}.svg` : "/brand/beesness/bee.svg";
  return <img src={src} alt="" aria-hidden className={cn("object-contain", working && "bee-bob", className)} />;
}
