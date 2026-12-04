"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { HERO_PHOTO } from "@/lib/destinations/photos";
import { ArrowRightIcon, SparkleIcon } from "@/components/ui/icons";
import { ROUTES, searchPath } from "@/lib/routes";

const SUGGESTIONS = [
  { label: "Prodloužený víkend v Itálii", wish: "Prodloužený víkend v Itálii, 3 noci, odlet z Prahy nebo Vídně." },
  { label: "Teplo v lednu", wish: "V lednu někam za teplem na 4–6 dní, odlet Praha nebo Vídeň." },
  { label: "Cokoli do 2 000 Kč", wish: "Kamkoli na 3–5 dní, letenka do 2 000 Kč, odlet Praha nebo Vídeň." },
];

export function searchHref(wish: string) {
  return searchPath({ q: wish });
}

export function DiscoveryHero({ eyebrow }: { eyebrow: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");

  return (
    <section className="mx-auto max-w-site px-4 pt-2 sm:px-6">
      <div className="relative flex min-h-[520px] flex-col justify-end overflow-hidden rounded-[28px] bg-night sm:min-h-[580px]">
        <Image src={HERO_PHOTO.src} alt={HERO_PHOTO.alt} fill priority sizes="(max-width: 1328px) 100vw, 1328px" className="object-cover" />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(12,20,16,0.10) 0%, rgba(12,20,16,0.18) 40%, rgba(12,20,16,0.62) 100%)" }} />
        <div className="relative flex flex-col gap-6 p-[clamp(20px,5vw,64px)] text-white">
          <p className="m-0 flex items-center gap-2 text-[15px] font-semibold tracking-[0.02em]">
            <span className="h-2 w-2 flex-none rounded-full bg-forest-glow" />
            {eyebrow}
          </p>
          <h1 className="m-0 max-w-[820px] font-display text-[clamp(44px,6.4vw,84px)] font-bold leading-[0.98] tracking-[-0.03em]">
            Objevuj výlety,
            <br />
            ne jen letenky.
          </h1>
          <p className="m-0 max-w-[560px] text-[19px] leading-normal text-[#F1EFEA]">
            Hlídáme levné lety z Prahy, Vídně, Bratislavy, Brna, Ostravy, Pardubic i Katovic a skládáme z nich hotové výlety — s počasím, rozpočtem a ubytováním.
          </p>
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              const wish = query.trim();
              router.push(wish ? searchHref(wish) : ROUTES.search);
            }}
            className="flex max-w-[780px] flex-wrap items-center gap-2 rounded-[20px] bg-white py-2 pl-5 pr-2 shadow-hero"
          >
            <SparkleIcon size={22} className="flex-none text-forest" />
            <label htmlFor="hero-q" className="sr-only">
              Popiš svůj výlet
            </label>
            <input
              id="hero-q"
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Např. „5 dní k moři v červnu do 5 000 Kč z Prahy“"
              className="min-w-0 flex-[1_1_220px] border-0 bg-transparent px-1 py-3.5 text-[17px] font-medium text-ink outline-none placeholder:text-muted"
            />
            <button type="submit" className="tw-btn inline-flex w-full items-center justify-center gap-2.5 rounded-[14px] bg-forest px-[22px] py-[15px] text-base font-semibold text-white sm:w-auto">
              Najít výlet
              <ArrowRightIcon />
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-[#F1EFEA]">Zkus:</span>
            {SUGGESTIONS.map((suggestion) => (
              <Link
                key={suggestion.label}
                href={searchHref(suggestion.wish)}
                className="rounded-full border border-white/35 bg-white/15 px-3.5 py-2 text-sm font-medium text-white no-underline backdrop-blur-sm hover:bg-white/25 hover:text-white"
              >
                {suggestion.label}
              </Link>
            ))}
          </div>
        </div>
        <span className="absolute bottom-4 right-5 hidden text-xs text-[#F1EFEA] sm:block">Vernazza, Cinque Terre · ilustrační foto</span>
      </div>
    </section>
  );
}
