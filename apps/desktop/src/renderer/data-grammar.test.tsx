import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  numericRating,
  PlusMinus,
  RatingBadge,
  RatingBar,
  ratingVisual,
  StatValue
} from "./data-grammar.js";

describe("coach data grammar", () => {
  it("distinguishes plus/minus by sign and leaves zero neutral", () => {
    const render = (value: number) =>
      renderToStaticMarkup(<PlusMinus value={value} />);
    expect(render(7)).toBe('<span class="plus-minus-positive">+7</span>');
    expect(render(-3)).toBe('<span class="plus-minus-negative">-3</span>');
    expect(render(0)).toBe("<span>0</span>");
  });

  it("uses one threshold system for exact ratings and scouting ranges", () => {
    expect(ratingVisual(94).tier).toBe("elite");
    expect(ratingVisual(90).tier).toBe("elite");
    expect(ratingVisual(84).tier).toBe("excellent");
    expect(ratingVisual(80).tier).toBe("excellent");
    expect(ratingVisual(74).tier).toBe("good");
    expect(ratingVisual(70).tier).toBe("good");
    expect(ratingVisual(64).tier).toBe("average");
    expect(ratingVisual(60).tier).toBe("average");
    expect(ratingVisual(54).tier).toBe("poor");
    expect(ratingVisual(50).tier).toBe("poor");
    expect(ratingVisual(44).tier).toBe("weak");
    expect(numericRating("62–74")).toBe(68);
    expect(ratingVisual("??").tier).toBe("unknown");
  });

  it("uses the official reference game's red-to-green foreground scale", () => {
    expect(ratingVisual(43).color).toBe("rgb(255 31 31)");
    expect(ratingVisual(54).color).toBe("rgb(255 64 0)");
    expect(ratingVisual(66).color).toBe("rgb(231 147 0)");
    expect(ratingVisual(77).color).toBe("rgb(172 205 0)");
    expect(ratingVisual(85).color).toBe("rgb(108 239 0)");
    expect(ratingVisual(92).color).toBe("rgb(0 255 0)");
    expect(ratingVisual(99).color).toBe("rgb(0 255 0)");
  });

  it("keeps the numeric rating and redundant accessible meaning visible", () => {
    const badge = renderToStaticMarkup(<RatingBadge value={86} />);
    const bar = renderToStaticMarkup(<RatingBar label="Shooting" value={58} />);

    expect(badge).toContain('data-rating-tier="excellent"');
    expect(badge).toContain('aria-label="OVR 86, Excellent"');
    expect(badge).toContain("--rating-color:rgb(94 241 0)");
    expect(badge).not.toContain("--rating-percent");
    expect(bar).toContain('data-rating-tier="poor"');
    expect(bar).toContain('aria-label="Shooting: 58, Below average"');
    expect(bar).toContain(">58</strong>");
    expect(bar).not.toContain("aria-hidden");
  });

  it("keeps statistics neutral and provides label, value, and context", () => {
    const markup = renderToStaticMarkup(
      <StatValue context="12th nationally" label="Points / game" value="81.4" />
    );

    expect(markup).toContain('class="stat-value"');
    expect(markup).toContain("Points / game");
    expect(markup).toContain("81.4");
    expect(markup).toContain("12th nationally");
    expect(markup).not.toContain("rating-");
  });
});
