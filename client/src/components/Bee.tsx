import { Bot } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { cn } from "./ui";

/** Number of bee poses in the BEESNESS set (client/public/brand/beesness/bees/01.svg ... 30.svg). */
const POSES = 30;
const bee = (n: number | string) => `/brand/beesness/bees/${String(n).padStart(2, "0")}.svg`;

/** An agent's own pose: the one it was given, or a stable pick from its id. */
export function poseOf(agent: { id: string; avatar?: string }) {
  if (agent.avatar && /^\d{2}$/.test(agent.avatar)) return agent.avatar;
  let h = 0;
  for (const c of agent.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return String((h % POSES) + 1).padStart(2, "0");
}

/** Wings beating: the two flight poses shown in turn. */
export function FlappingBee({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-block", className)} aria-hidden>
      <img src={bee(2)} alt="" className="bee-flap-a absolute inset-0 size-full" />
      <img src={bee(3)} alt="" className="bee-flap-b size-full" />
    </span>
  );
}

/**
 * The agent as a bee (BEESNESS) or an assistant icon (other brands). Working: it takes off and beats its
 * wings; otherwise it sits in its own pose.
 */
export function AgentBee({ agent, working, className }: { agent: { id: string; avatar?: string }; working?: boolean; className?: string }) {
  const { brand } = useI18n();
  if (brand.key !== "beesness") return <Bot className={cn("text-brand-600", working && "bee-bob", className)} />;
  return working ? (
    <FlappingBee className={cn("bee-bob", className)} />
  ) : (
    <img src={bee(poseOf(agent))} alt="" aria-hidden className={className} />
  );
}
