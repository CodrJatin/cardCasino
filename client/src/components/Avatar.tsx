import type { ReactNode } from "react";
import "../styles/avatars.css";
import { AvatarArt } from "./avatars";

/** 20 avatar ring/backdrop accent pairs; RoomPlayer.avatar indexes into this. */
export const AVATARS: [string, string][] = [
  ["#d46a3e", "#163834"],
  ["#e0b062", "#242c44"],
  ["#e0b062", "#4c2330"],
  ["#d8b384", "#2c382c"],
  ["#d48278", "#2d3f4a"],
  ["#e0b062", "#5e4425"],
  ["#e0b062", "#1d2433"],
  ["#df8838", "#1b3533"],
  ["#f3ecdf", "#522e2b"],
  ["#e0b062", "#1c2e38"],
  ["#d05c49", "#23203d"],
  ["#e0983e", "#274156"],
  ["#e0b062", "#3b2a3e"],
  ["#e0b062", "#173a36"],
  ["#3d9978", "#452820"],
  ["#f6d699", "#1f2c3d"],
  ["#e0b062", "#161b30"],
  ["#e2a148", "#1e3633"],
  ["#599b72", "#232c3d"],
  ["#a3abb7", "#47323b"],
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
    <div className={`avatar ${size ?? ""} ${className}`} style={{ ["--a1" as string]: a1, ["--a2" as string]: a2 }} title={name} aria-hidden="true">
      <span className="avatar-art">
        <AvatarArt index={avatar} />
      </span>
      {children}
    </div>
  );
}
