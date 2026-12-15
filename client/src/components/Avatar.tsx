import type { ReactNode } from "react";

/** 12 duotone avatar gradients; RoomPlayer.avatar indexes into this. */
export const AVATARS: [string, string][] = [
  ["#c9953f", "#6b4a1d"],
  ["#b0577a", "#4f1f35"],
  ["#4f7fb8", "#1f3554"],
  ["#5f9e86", "#1f4136"],
  ["#7d6bc4", "#2d2552"],
  ["#c2704a", "#55291a"],
  ["#8a9a4b", "#363d19"],
  ["#4aa3b5", "#16414a"],
  ["#b65a52", "#4a1d1a"],
  ["#9a7fb0", "#3a2b47"],
  ["#5c8f5a", "#203a1f"],
  ["#a88a5a", "#3f3220"],
];

export const initials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2);
  return parts[0][0] + parts[1][0];
};

export function Avatar({ name, avatar, size, children, className = "" }: { name: string; avatar: number; size?: "sm" | "lg"; children?: ReactNode; className?: string }) {
  const [a1, a2] = AVATARS[((avatar % AVATARS.length) + AVATARS.length) % AVATARS.length];
  return (
    <div className={`avatar ${size ?? ""} ${className}`} style={{ ["--a1" as string]: a1, ["--a2" as string]: a2 }} aria-hidden="true">
      {initials(name)}
      {children}
    </div>
  );
}
