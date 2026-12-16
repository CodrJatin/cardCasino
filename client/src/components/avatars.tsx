import type { ReactNode } from "react";

export const AVATAR_COUNT = 20;

export const AVATAR_NAMES = [
  "Fox",
  "Owl",
  "Cat",
  "Bear",
  "Rabbit",
  "Raven",
  "Wolf",
  "Tiger",
  "Panda",
  "Deer",
  "Octopus",
  "Penguin",
  "Gentleman",
  "Bob",
  "Croupier",
  "Robot",
  "Moon",
  "Lion",
  "Frog",
  "Koala",
] as const;

const INK = "#131720";
const INK_2 = "#232a38";
const CREAM = "#f3ecdf";
const GOLD = "#e0b062";
const GOLD_HI = "#f6d699";
const GOLD_LO = "#9c7435";
const RED = "#b8382f";

const normIndex = (index: number) => {
  const n = Number.isFinite(index) ? Math.trunc(index) : 0;
  return ((n % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT;
};

const PORTRAITS: readonly { bg: string; render: () => ReactNode }[] = [
  // 0: Fox
  {
    bg: "#163834",
    render: () => (
      <>
        <path d="M14 64C14 49 21 44 32 44C43 44 50 49 50 64Z" fill="#c96136" />
        <path d="M24 64L32 46L40 64Z" fill={CREAM} />
        <path d="M15 28L18 10L29 21Z" fill="#d46a3e" />
        <path d="M49 28L46 10L35 21Z" fill="#d46a3e" />
        <path d="M16.8 18L18 10L23.2 15.5Z" fill={INK} />
        <path d="M47.2 18L46 10L40.8 15.5Z" fill={INK} />
        <path d="M16 30C16 20 23 16 32 16C41 16 48 20 48 30C48 37 39 45 32 46C25 45 16 37 16 30Z" fill="#d46a3e" />
        <path d="M16 31C22 31 27 36 32 46C23 45 16 38 16 31Z" fill={CREAM} />
        <path d="M48 31C42 31 37 36 32 46C41 45 48 38 48 31Z" fill={CREAM} />
        <circle cx="25" cy="29" r="2.3" fill={INK} />
        <circle cx="39" cy="29" r="2.3" fill={INK} />
        <circle cx="25.6" cy="28.3" r="0.8" fill={GOLD_HI} />
        <circle cx="39.6" cy="28.3" r="0.8" fill={GOLD_HI} />
        <path d="M29 38L35 38L32 42Z" fill={INK} />
      </>
    ),
  },
  // 1: Owl
  {
    bg: "#242c44",
    render: () => (
      <>
        <path d="M13 64C14 48 22 44 32 44C42 44 50 48 51 64Z" fill="#8f682f" />
        <path d="M23 64C23 50 27 46 32 46C37 46 41 50 41 64Z" fill={CREAM} />
        <path d="M27 54L32 58L37 54" fill="none" stroke="#c99546" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M14 14L27 20L21 26Z" fill={GOLD} />
        <path d="M50 14L37 20L43 26Z" fill={GOLD} />
        <ellipse cx="32" cy="30" rx="16" ry="15" fill="#b88940" />
        <circle cx="24.5" cy="30" r="7.5" fill={CREAM} />
        <circle cx="39.5" cy="30" r="7.5" fill={CREAM} />
        <circle cx="24.5" cy="30" r="3.4" fill={INK} />
        <circle cx="39.5" cy="30" r="3.4" fill={INK} />
        <circle cx="25.6" cy="28.8" r="1.1" fill={GOLD_HI} />
        <circle cx="40.6" cy="28.8" r="1.1" fill={GOLD_HI} />
        <path d="M32 31.5L35.5 36.5L32 41.5L28.5 36.5Z" fill={GOLD} />
      </>
    ),
  },
  // 2: Cat
  {
    bg: "#4c2330",
    render: () => (
      <>
        <path d="M15 64C16 49 23 45 32 45C41 45 48 49 49 64Z" fill="#171c26" />
        <path d="M27 64L32 47L37 64Z" fill={CREAM} />
        <path d="M16 28L17 10L29 20Z" fill="#171c26" />
        <path d="M48 28L47 10L35 20Z" fill="#171c26" />
        <path d="M18.5 24L19 14L26 20Z" fill="#a65a67" />
        <path d="M45.5 24L45 14L38 20Z" fill="#a65a67" />
        <ellipse cx="32" cy="31" rx="15.5" ry="14" fill="#171c26" />
        <ellipse cx="25" cy="29.5" rx="3.7" ry="2.7" fill={GOLD} />
        <ellipse cx="39" cy="29.5" rx="3.7" ry="2.7" fill={GOLD} />
        <ellipse cx="25" cy="29.5" rx="1.2" ry="2.4" fill={INK} />
        <ellipse cx="39" cy="29.5" rx="1.2" ry="2.4" fill={INK} />
        <circle cx="29" cy="37.5" r="3.5" fill={CREAM} />
        <circle cx="35" cy="37.5" r="3.5" fill={CREAM} />
        <path d="M29.5 34.5L34.5 34.5L32 37.5Z" fill="#d9927b" />
      </>
    ),
  },
  // 3: Bear
  {
    bg: "#2c382c",
    render: () => (
      <>
        <path d="M10 64C11 47 20 43 32 43C44 43 53 47 54 64Z" fill="#6b442b" />
        <circle cx="17.5" cy="19" r="6.2" fill="#7a5136" />
        <circle cx="46.5" cy="19" r="6.2" fill="#7a5136" />
        <circle cx="17.5" cy="19" r="3.1" fill="#d8b384" />
        <circle cx="46.5" cy="19" r="3.1" fill="#d8b384" />
        <circle cx="32" cy="31" r="16" fill="#85593c" />
        <ellipse cx="32" cy="36.5" rx="7.6" ry="6" fill="#d8b384" />
        <path d="M28 33.5Q32 32.5 36 33.5Q36 37 32 38Q28 37 28 33.5Z" fill={INK} />
        <circle cx="24.5" cy="28" r="2.3" fill={INK} />
        <circle cx="39.5" cy="28" r="2.3" fill={INK} />
        <circle cx="25.2" cy="27.3" r="0.7" fill={CREAM} />
        <circle cx="40.2" cy="27.3" r="0.7" fill={CREAM} />
      </>
    ),
  },
  // 4: Rabbit
  {
    bg: "#2d3f4a",
    render: () => (
      <>
        <path d="M17 64C18 50 24 47 32 47C40 47 46 50 47 64Z" fill={INK_2} />
        <path d="M27 64L32 49L37 64Z" fill={CREAM} />
        <path d="M27 49L32 52L27 55ZM37 49L32 52L37 55Z" fill={GOLD} />
        <ellipse cx="24.5" cy="18" rx="4.4" ry="11.5" transform="rotate(-10 24.5 18)" fill={CREAM} />
        <ellipse cx="39.5" cy="18" rx="4.4" ry="11.5" transform="rotate(10 39.5 18)" fill={CREAM} />
        <ellipse cx="24.5" cy="18.5" rx="2.1" ry="7.4" transform="rotate(-10 24.5 18.5)" fill="#d48278" />
        <ellipse cx="39.5" cy="18.5" rx="2.1" ry="7.4" transform="rotate(10 39.5 18.5)" fill="#d48278" />
        <ellipse cx="32" cy="35" rx="13.5" ry="12" fill={CREAM} />
        <circle cx="26.5" cy="33.5" r="2.3" fill={INK} />
        <circle cx="37.5" cy="33.5" r="2.3" fill={INK} />
        <circle cx="27.1" cy="32.8" r="0.7" fill={GOLD_HI} />
        <circle cx="38.1" cy="32.8" r="0.7" fill={GOLD_HI} />
        <path d="M29.5 38L34.5 38L32 40.8Z" fill="#d48278" />
      </>
    ),
  },
  // 5: Raven
  {
    bg: "#5e4425",
    render: () => (
      <>
        <path d="M14 64C15 44 21 36 28 35L42 42C46 49 48 56 49 64Z" fill={INK} />
        <path d="M19 64C20 53 26 48 34 48C39 48 43 54 44 64Z" fill="#2a364a" />
        <path d="M37 21C47 22 53 26 54 30C47 29.5 41 29.5 36 30Z" fill={GOLD} />
        <path d="M36 28.5C43 28.5 49 29.2 52 30.5C46 31.5 40 31.5 35 30.5Z" fill={GOLD_LO} />
        <circle cx="29" cy="26" r="12.5" fill={INK} />
        <circle cx="32" cy="24.5" r="2.9" fill={CREAM} />
        <circle cx="32.4" cy="24.5" r="1.6" fill={INK} />
      </>
    ),
  },
  // 6: Wolf
  {
    bg: "#1d2433",
    render: () => (
      <>
        <path d="M13 64C14 48 22 44 32 44C42 44 50 48 51 64Z" fill="#536176" />
        <path d="M22 46L27 56L32 49L37 56L42 46Z" fill="#d8dfe8" />
        <path d="M16 26L18 10L29 20Z" fill="#6b7a91" />
        <path d="M48 26L46 10L35 20Z" fill="#6b7a91" />
        <path d="M18 22L19 14L25 19Z" fill="#273142" />
        <path d="M46 22L45 14L39 19Z" fill="#273142" />
        <path d="M16 29C16 19 23 16 32 16C41 16 48 19 48 29C48 39 40 46 32 47C24 46 16 39 16 29Z" fill="#77879e" />
        <path d="M17 31C23 32 27 36 28 45C21 43 17 37 17 31Z" fill="#dce2eb" />
        <path d="M47 31C41 32 37 36 36 45C43 43 47 37 47 31Z" fill="#dce2eb" />
        <path d="M27 33L37 33L36 44L32 47L28 44Z" fill="#dce2eb" />
        <circle cx="24.5" cy="28" r="2.5" fill={GOLD} />
        <circle cx="39.5" cy="28" r="2.5" fill={GOLD} />
        <circle cx="24.5" cy="28" r="1.2" fill={INK} />
        <circle cx="39.5" cy="28" r="1.2" fill={INK} />
        <path d="M29 39.5L35 39.5L32 43Z" fill={INK} />
      </>
    ),
  },
  // 7: Tiger
  {
    bg: "#1b3533",
    render: () => (
      <>
        <path d="M13 64C14 48 22 44 32 44C42 44 50 48 51 64Z" fill="#c77028" />
        <path d="M26 64L32 47L38 64Z" fill={CREAM} />
        <circle cx="18.5" cy="18.5" r="5.5" fill="#d98236" />
        <circle cx="45.5" cy="18.5" r="5.5" fill="#d98236" />
        <circle cx="18.5" cy="18.5" r="2.6" fill={INK} />
        <circle cx="45.5" cy="18.5" r="2.6" fill={INK} />
        <ellipse cx="32" cy="31" rx="16.5" ry="14.5" fill="#df8838" />
        <path d="M30 16.5L34 16.5L32 24Z" fill={INK} />
        <path d="M22.5 18L26.5 19L25 24.5L21 22Z" fill={INK} />
        <path d="M41.5 18L37.5 19L39 24.5L43 22Z" fill={INK} />
        <path d="M15.8 29L22.5 30.8L16.2 33.5Z" fill={INK} />
        <path d="M48.2 29L41.5 30.8L47.8 33.5Z" fill={INK} />
        <path d="M17.5 35.5L23.5 36L19 39Z" fill={INK} />
        <path d="M46.5 35.5L40.5 36L45 39Z" fill={INK} />
        <circle cx="28.5" cy="37.5" r="4.2" fill={CREAM} />
        <circle cx="35.5" cy="37.5" r="4.2" fill={CREAM} />
        <circle cx="32" cy="40.5" r="3.8" fill={CREAM} />
        <path d="M29 34.5L35 34.5L32 37.8Z" fill={INK} />
        <circle cx="25" cy="28.5" r="2.2" fill={INK} />
        <circle cx="39" cy="28.5" r="2.2" fill={INK} />
        <circle cx="25.6" cy="27.8" r="0.7" fill={GOLD_HI} />
        <circle cx="39.6" cy="27.8" r="0.7" fill={GOLD_HI} />
      </>
    ),
  },
  // 8: Panda
  {
    bg: "#522e2b",
    render: () => (
      <>
        <path d="M12 64C14 48 22 44 32 44C42 44 50 48 52 64Z" fill="#171b24" />
        <circle cx="18.5" cy="18.5" r="6" fill="#171b24" />
        <circle cx="45.5" cy="18.5" r="6" fill="#171b24" />
        <ellipse cx="32" cy="32" rx="16" ry="14.5" fill={CREAM} />
        <ellipse cx="24.5" cy="30.5" rx="4.4" ry="5.5" transform="rotate(-18 24.5 30.5)" fill="#171b24" />
        <ellipse cx="39.5" cy="30.5" rx="4.4" ry="5.5" transform="rotate(18 39.5 30.5)" fill="#171b24" />
        <circle cx="25" cy="30" r="1.8" fill={CREAM} />
        <circle cx="39" cy="30" r="1.8" fill={CREAM} />
        <circle cx="25" cy="30" r="0.9" fill={INK} />
        <circle cx="39" cy="30" r="0.9" fill={INK} />
        <path d="M28.5 36.5Q32 35.2 35.5 36.5Q35.5 39.5 32 40.5Q28.5 39.5 28.5 36.5Z" fill="#171b24" />
      </>
    ),
  },
  // 9: Deer
  {
    bg: "#1c2e38",
    render: () => (
      <>
        <path d="M16 64C17 49 23 45 32 45C41 45 47 49 48 64Z" fill="#a36a3c" />
        <path d="M28 64L32 47L36 64Z" fill={CREAM} />
        <path d="M26 22C22 18 18 14 19 8M22 17L15 15M20 12.5L24.5 9.5" fill="none" stroke={GOLD} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M38 22C42 18 46 14 45 8M42 17L49 15M44 12.5L39.5 9.5" fill="none" stroke={GOLD} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M22 25L13 22L19 29Z" fill="#b87c4b" />
        <path d="M42 25L51 22L45 29Z" fill="#b87c4b" />
        <path d="M21 28C21 21 26 19 32 19C38 19 43 21 43 28C43 37 37 45 32 46C27 45 21 37 21 28Z" fill="#c48754" />
        <ellipse cx="32" cy="40.5" rx="5.5" ry="4.5" fill={CREAM} />
        <circle cx="26" cy="30" r="2.2" fill={INK} />
        <circle cx="38" cy="30" r="2.2" fill={INK} />
        <circle cx="26.6" cy="29.3" r="0.7" fill={GOLD_HI} />
        <circle cx="38.6" cy="29.3" r="0.7" fill={GOLD_HI} />
        <path d="M29.5 38L34.5 38L32 41Z" fill={INK} />
      </>
    ),
  },
  // 10: Octopus
  {
    bg: "#23203d",
    render: () => (
      <>
        <path
          d="M25 36C21 42 13 44 14 52C14.5 55 18.5 55 19 52C19.5 48 23 45 26 42"
          fill="none"
          stroke="#b34838"
          strokeWidth="4.6"
          strokeLinecap="round"
        />
        <path
          d="M39 36C43 42 51 44 50 52C49.5 55 45.5 55 45 52C44.5 48 41 45 38 42"
          fill="none"
          stroke="#b34838"
          strokeWidth="4.6"
          strokeLinecap="round"
        />
        <path d="M29 37C28 47 23 55 24 62" fill="none" stroke="#d05c49" strokeWidth="5" strokeLinecap="round" />
        <path d="M35 37C36 47 41 55 40 62" fill="none" stroke="#d05c49" strokeWidth="5" strokeLinecap="round" />
        <path d="M32 38L32 62" fill="none" stroke="#b34838" strokeWidth="4.4" strokeLinecap="round" />
        <path d="M19 28C19 15 24 11 32 11C40 11 45 15 45 28C45 35 40 39 32 39C24 39 19 35 19 28Z" fill="#d05c49" />
        <ellipse cx="27" cy="18" rx="3.8" ry="2.2" transform="rotate(-20 27 18)" fill="#e37e6b" />
        <circle cx="26.5" cy="29.5" r="3.1" fill={GOLD_HI} />
        <circle cx="37.5" cy="29.5" r="3.1" fill={GOLD_HI} />
        <ellipse cx="26.5" cy="29.5" rx="1.9" ry="1.2" fill={INK} />
        <ellipse cx="37.5" cy="29.5" rx="1.9" ry="1.2" fill={INK} />
      </>
    ),
  },
  // 11: Penguin
  {
    bg: "#274156",
    render: () => (
      <>
        <path d="M13 64C14 45 21 41 32 41C43 41 50 45 51 64Z" fill="#141923" />
        <path d="M20 64C21 48 26 44 32 44C38 44 43 48 44 64Z" fill={CREAM} />
        <circle cx="32" cy="27" r="14" fill="#141923" />
        <ellipse cx="26.5" cy="29" rx="5.5" ry="7" fill={CREAM} />
        <ellipse cx="37.5" cy="29" rx="5.5" ry="7" fill={CREAM} />
        <path d="M21.5 34C22.5 37 25 38.5 27 38.5L23.5 32.5Z" fill={GOLD} />
        <path d="M42.5 34C41.5 37 39 38.5 37 38.5L40.5 32.5Z" fill={GOLD} />
        <circle cx="26" cy="27" r="2.1" fill={INK} />
        <circle cx="38" cy="27" r="2.1" fill={INK} />
        <path d="M28 30L36 30L32 37Z" fill="#e0983e" />
      </>
    ),
  },
  // 12: Top-hatted Gentleman
  {
    bg: "#3b2a3e",
    render: () => (
      <>
        <path d="M13 64C14 50 22 47 32 47C42 47 50 50 51 64Z" fill="#161b24" />
        <path d="M27 47L32 61L37 47Z" fill={CREAM} />
        <path d="M27.5 48.5L32 51L27.5 53.5ZM36.5 48.5L32 51L36.5 53.5Z" fill={RED} />
        <path d="M22 27H42V39C42 44 37.5 47 32 47C26.5 47 22 44 22 39Z" fill="#ecdcc7" />
        <rect x="16" y="24" width="32" height="4" rx="2" fill={INK} />
        <path d="M22 25L23 8H41L42 25Z" fill={INK} />
        <rect x="22.4" y="20.5" width="19.2" height="3.5" fill={GOLD} />
        <circle cx="27" cy="33" r="2" fill={INK} />
        <circle cx="37" cy="33" r="4.1" fill="#f6d699" fillOpacity="0.22" stroke={GOLD} strokeWidth="1.6" />
        <circle cx="37" cy="33" r="1.8" fill={INK} />
        <path d="M25 40.5Q29 37.5 32 39.5Q35 37.5 39 40.5Q35 42 32 41Q29 42 25 40.5Z" fill={INK_2} />
      </>
    ),
  },
  // 13: Woman with Bob Haircut
  {
    bg: "#173a36",
    render: () => (
      <>
        <path d="M14 64C15 51 22 48 32 48C42 48 49 51 50 64Z" fill="#212836" />
        <path d="M26 48H38L36 56Q32 59 28 56Z" fill="#eedbc6" />
        <circle cx="32" cy="54.5" r="2" fill={GOLD} />
        <path d="M16 32C16 17 22 12 32 12C42 12 48 17 48 32L49 44C45 46 41 46 39 44V36H25V44C23 46 19 46 15 44Z" fill="#141821" />
        <path d="M22 24C22 20 26 18 32 18C38 18 42 20 42 24V36C42 42 37.5 46 32 46C26.5 46 22 42 22 36Z" fill="#eedbc6" />
        <path d="M21 25C23 18 28 15 34 15C39 15 43 19 43 26C38 23 31 22.5 21 25Z" fill="#141821" />
        <circle cx="27" cy="32" r="2" fill={INK} />
        <circle cx="37" cy="32" r="2" fill={INK} />
        <path d="M29 40Q32 38.8 35 40Q32 43 29 40Z" fill={RED} />
        <circle cx="20.5" cy="37.5" r="2" fill={GOLD} />
        <circle cx="43.5" cy="37.5" r="2" fill={GOLD} />
      </>
    ),
  },
  // 14: Croupier with Visor
  {
    bg: "#452820",
    render: () => (
      <>
        <path d="M13 64C14 50 22 47 32 47C42 47 50 50 51 64Z" fill="#161b24" />
        <path d="M27 47L32 61L37 47Z" fill={CREAM} />
        <path d="M27.5 48.5L32 51L27.5 53.5ZM36.5 48.5L32 51L36.5 53.5Z" fill={RED} />
        <path d="M20 25C20 15 25 12 32 12C39 12 44 15 44 25L42 27H22Z" fill="#282e3b" />
        <path d="M22 24H42V38C42 43.5 37.5 47 32 47C26.5 47 22 43.5 22 38Z" fill="#e6c8a8" />
        <rect x="20" y="21.5" width="24" height="3.5" rx="1.5" fill={GOLD} />
        <path d="M15 24.5Q32 21 49 24.5Q47 31.5 32 30.5Q17 31.5 15 24.5Z" fill="#3d9978" />
        <path d="M16.5 25.5Q32 29.5 47.5 25.5" fill="none" stroke="#79cfa8" strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="27" cy="34.5" r="1.9" fill={INK} />
        <circle cx="37" cy="34.5" r="1.9" fill={INK} />
        <path d="M29 41Q32 42.6 35 41" fill="none" stroke="#8c5b43" strokeWidth="1.6" strokeLinecap="round" />
      </>
    ),
  },
  // 15: Robot
  {
    bg: "#1f2c3d",
    render: () => (
      <>
        <path d="M14 64C15 50 22 47 32 47C42 47 49 50 50 64Z" fill="#4d5c73" />
        <rect x="24" y="45" width="16" height="6" rx="2" fill={GOLD_LO} />
        <rect x="30.5" y="9" width="3" height="9" fill={GOLD_LO} />
        <circle cx="32" cy="9" r="3" fill={GOLD} />
        <rect x="14" y="27" width="4" height="10" rx="1.5" fill={GOLD} />
        <rect x="46" y="27" width="4" height="10" rx="1.5" fill={GOLD} />
        <rect x="18" y="17" width="28" height="26" rx="7" fill="#b8c1cf" />
        <path d="M18 32H46V36C46 39.8 42.9 43 39 43H25C21.1 43 18 39.8 18 36Z" fill="#929eae" />
        <rect x="21" y="23.5" width="22" height="8" rx="4" fill={INK} />
        <circle cx="26.5" cy="27.5" r="2.5" fill={GOLD_HI} />
        <circle cx="37.5" cy="27.5" r="2.5" fill={GOLD_HI} />
        <rect x="25" y="36" width="14" height="3.2" rx="1.6" fill="#2c3747" />
      </>
    ),
  },
  // 16: Moon face
  {
    bg: "#161b30",
    render: () => (
      <>
        <path
          d="M37 11C24 11 14 20.5 14 32C14 43.5 24 53 37 53C31 50 28 45.5 29.5 41.5L32.5 40L30 37.5L34.5 34.5L30.5 28C29 22 31.5 15 37 11Z"
          fill={GOLD}
        />
        <path
          d="M37 11C26 12.5 18 21 18 32C18 43 26 51.5 37 53C24 53 14 43.5 14 32C14 20.5 24 11 37 11Z"
          fill={GOLD_HI}
        />
        <path d="M23.5 27.5Q26.5 29.5 29.5 27.5" fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
        <path d="M44 17L45.5 21.5L50 23L45.5 24.5L44 29L42.5 24.5L38 23L42.5 21.5Z" fill={CREAM} />
        <path d="M41 37L42 40L45 41L42 42L41 45L40 42L37 41L40 40Z" fill={GOLD_HI} />
      </>
    ),
  },
  // 17: Lion
  {
    bg: "#1e3633",
    render: () => (
      <>
        <path d="M13 64C15 51 22 48 32 48C42 48 49 51 51 64Z" fill="#9c541d" />
        <path
          d="M32 10L37.5 13.5L44 12.5L46.5 18.5L52 21.5L50.5 27.5L54 33L50 38.5L51 44.5L45 47L42.5 52.5L36.5 51.5L32 55L27.5 51.5L21.5 52.5L19 47L13 44.5L14 38.5L10 33L13.5 27.5L12 21.5L17.5 18.5L20 12.5L26.5 13.5Z"
          fill="#a85b1e"
        />
        <circle cx="20.5" cy="19.5" r="3.8" fill="#d9943c" />
        <circle cx="43.5" cy="19.5" r="3.8" fill="#d9943c" />
        <circle cx="32" cy="32" r="13" fill="#e2a148" />
        <path d="M24 35C24 31.8 28 31 32 31C36 31 40 31.8 40 35C40 40 36 43 32 43C28 43 24 40 24 35Z" fill={CREAM} />
        <path d="M28.5 33L35.5 33L32 37Z" fill={INK} />
        <circle cx="26.5" cy="28" r="2.1" fill={INK} />
        <circle cx="37.5" cy="28" r="2.1" fill={INK} />
        <circle cx="27.1" cy="27.3" r="0.7" fill={GOLD_HI} />
        <circle cx="38.1" cy="27.3" r="0.7" fill={GOLD_HI} />
      </>
    ),
  },
  // 18: Frog
  {
    bg: "#232c3d",
    render: () => (
      <>
        <path d="M13 64C14 50 22 46 32 46C42 46 50 50 51 64Z" fill="#3d7452" />
        <path d="M22 64C23 51 27 48 32 48C37 48 41 51 42 64Z" fill="#e8eedc" />
        <circle cx="22" cy="22" r="6.8" fill="#4d8b65" />
        <circle cx="42" cy="22" r="6.8" fill="#4d8b65" />
        <ellipse cx="32" cy="35" rx="17" ry="12.5" fill="#599b72" />
        <path d="M17 37C21 44 26 46 32 46C38 46 43 44 47 37C42 40 37 41 32 41C27 41 22 40 17 37Z" fill="#e8eedc" />
        <circle cx="22" cy="22" r="4.2" fill={CREAM} />
        <circle cx="42" cy="22" r="4.2" fill={CREAM} />
        <ellipse cx="22" cy="22" rx="2.5" ry="1.6" fill={INK} />
        <ellipse cx="42" cy="22" rx="2.5" ry="1.6" fill={INK} />
        <path d="M22 36.5Q32 40 42 36.5" fill="none" stroke="#234731" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  // 19: Koala
  {
    bg: "#47323b",
    render: () => (
      <>
        <path d="M14 64C15 49 22 45 32 45C42 45 49 49 50 64Z" fill="#78808d" />
        <path d="M26 64L32 48L38 64Z" fill={CREAM} />
        <circle cx="15.5" cy="25" r="8.5" fill="#949ca8" />
        <circle cx="48.5" cy="25" r="8.5" fill="#949ca8" />
        <circle cx="16.5" cy="26" r="4.6" fill={CREAM} />
        <circle cx="47.5" cy="26" r="4.6" fill={CREAM} />
        <ellipse cx="32" cy="32" rx="14.5" ry="13.5" fill="#a3abb7" />
        <circle cx="24.5" cy="30" r="2.1" fill={INK} />
        <circle cx="39.5" cy="30" r="2.1" fill={INK} />
        <circle cx="25.1" cy="29.3" r="0.7" fill={CREAM} />
        <circle cx="40.1" cy="29.3" r="0.7" fill={CREAM} />
        <ellipse cx="32" cy="34" rx="4.2" ry="5.8" fill="#1b202b" />
        <ellipse cx="30.8" cy="32" rx="1.1" ry="1.7" fill="#3d4557" />
      </>
    ),
  },
];

export function AvatarArt({ index }: { index: number }) {
  const portrait = PORTRAITS[normIndex(index)];
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" fill={portrait.bg} />
      {portrait.render()}
    </svg>
  );
}
